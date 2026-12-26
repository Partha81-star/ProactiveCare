from datetime import timedelta
from uuid import uuid4

import pytest
from starlette.websockets import WebSocketDisconnect

from app.booking import now_local


def day(offset=2):
    return (now_local() + timedelta(days=offset)).date().isoformat()


def register(client, email='asha@example.com', name='Asha Shah', phone='+919876543210'):
    response = client.post('/api/portal/register', json={
        'name': name, 'email': email, 'phone': phone, 'password': 'strong-pass-1'})
    assert response.status_code == 200, response.text
    return {'Authorization': f'Bearer {response.json()["token"]}'}, response.json()['user']


def book(client, headers, doctor_id=1, time='10:00', offset=2):
    return client.post('/api/portal/appointments', headers=headers, json={
        'doctor_id': doctor_id, 'appointment_time': f'{day(offset)}T{time}:00', 'idempotency_key': str(uuid4())})


def login_header(client, email, password):
    response = client.post('/api/auth/login', json={'email': email, 'password': password})
    assert response.status_code == 200, response.text
    return {'Authorization': f'Bearer {response.json()["token"]}'}


def test_patient_registers_books_and_sees_live_slots(client, staff):
    patient, user = register(client)
    assert user['role'] == 'patient' and user['patient_id']
    # Patients cannot open staff data.
    assert client.get('/api/patients/', headers=patient).status_code == 403
    doctors = client.get('/api/portal/doctors', headers=patient).json()
    assert {d['name'] for d in doctors} == {'Dr. Patel', 'Dr. Chen'}
    slots = client.get(f'/api/portal/doctors/1/slots?date={day()}', headers=patient).json()['slots']
    assert next(s for s in slots if s['time'] == '10:00')['status'] == 'open'

    created = book(client, patient)
    assert created.status_code == 200, created.text
    slots = client.get(f'/api/portal/doctors/1/slots?date={day()}', headers=patient).json()['slots']
    assert next(s for s in slots if s['time'] == '10:00')['status'] == 'booked'
    mine = client.get('/api/portal/appointments', headers=patient).json()
    assert [a['id'] for a in mine] == [created.json()['id']]
    assert 'patient' not in mine[0]
    # Staff see the same booking immediately.
    assert len(client.get('/api/appointments/', headers=staff).json()) == 1
    # Sign-in works afterwards with the chosen password.
    login_header(client, 'asha@example.com', 'strong-pass-1')


def test_slot_has_one_winner_and_patients_are_isolated(client):
    first, _ = register(client)
    second, _ = register(client, email='ravi@example.com', name='Ravi Kumar', phone='+919811111111')
    assert book(client, first).status_code == 200
    taken = book(client, second)
    assert taken.status_code == 409
    appointment_id = client.get('/api/portal/appointments', headers=first).json()[0]['id']
    assert client.get('/api/portal/appointments', headers=second).json() == []
    assert client.patch(f'/api/portal/appointments/{appointment_id}', headers=second,
                        json={'status': 'Cancelled'}).status_code == 404
    # Owner reschedules, then cancels, which frees the slot.
    moved = client.patch(f'/api/portal/appointments/{appointment_id}', headers=first,
                         json={'appointment_time': f'{day()}T11:30:00'})
    assert moved.status_code == 200 and moved.json()['status'] == 'Rescheduled'
    assert book(client, second).status_code == 200  # 10:00 is free again
    assert client.patch(f'/api/portal/appointments/{appointment_id}', headers=first,
                        json={'status': 'Completed'}).status_code == 403
    cancelled = client.patch(f'/api/portal/appointments/{appointment_id}', headers=first, json={'status': 'Cancelled'})
    assert cancelled.json()['status'] == 'Cancelled'


def test_register_claims_existing_record_only_with_matching_details(client, staff):
    client.post('/api/patients/', headers=staff, json={
        'name': 'Meera Iyer', 'email': 'meera@example.com', 'phone': '+919822222222'})
    mismatch = client.post('/api/portal/register', json={
        'name': 'Someone Else', 'email': 'meera@example.com', 'phone': '+919822222222', 'password': 'strong-pass-1'})
    assert mismatch.status_code == 409
    register(client, email='meera@example.com', name='Meera Iyer', phone='+919822222222')
    again = client.post('/api/portal/register', json={
        'name': 'Meera Iyer', 'email': 'meera@example.com', 'phone': '+919822222222', 'password': 'strong-pass-1'})
    assert again.status_code == 409


def test_admin_enables_doctor_login_and_doctor_runs_schedule(client, staff):
    nurse = login_header(client, 'nurse@mediconnect.ai', 'nurse@123')
    assert client.put('/api/doctors/1/login', headers=nurse, json={'password': 'doctor-pass-1'}).status_code == 403
    enabled = client.put('/api/doctors/1/login', headers=staff, json={'password': 'doctor-pass-1'})
    assert enabled.status_code == 200, enabled.text
    assert client.get('/api/doctors/1', headers=staff).json()['has_login'] is True

    patient, _ = register(client)
    appointment_id = book(client, patient).json()['id']
    doctor = login_header(client, 'patel@example.com', 'doctor-pass-1')
    schedule = client.get('/api/portal/appointments', headers=doctor).json()
    assert schedule[0]['patient']['name'] == 'Asha Shah'
    done = client.patch(f'/api/portal/appointments/{appointment_id}', headers=doctor, json={'status': 'Confirmed'})
    assert done.json()['status'] == 'Confirmed'
    assert client.get('/api/portal/appointments', headers=patient).json()[0]['status'] == 'Confirmed'

    assert client.patch('/api/portal/availability', headers=doctor, json={'availability': 'On Leave'}).status_code == 200
    slots = client.get(f'/api/portal/doctors/1/slots?date={day()}', headers=patient).json()['slots']
    assert {s['status'] for s in slots} <= {'booked', 'unavailable', 'past'}
    assert book(client, patient, time='12:00').status_code == 422
    # Another doctor's appointments are hidden from this doctor.
    assert client.patch('/api/portal/availability', headers=patient, json={'availability': 'On Duty'}).status_code == 403


def test_seed_only_fills_an_empty_roster(monkeypatch, tmp_path):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app import seed
    from app.database import Base
    from app.models.account import Account
    from app.models.doctor import Doctor
    from app.routers.auth import verify_password
    from app.schemas.doctor import DoctorOut

    engine = create_engine(f'sqlite:///{tmp_path / "seed.db"}')
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine)
    monkeypatch.setattr(seed, 'SessionLocal', sessions)
    monkeypatch.setenv('SEED_DOCTOR_PASSWORD', 'emily-pass-123')
    assert seed.seed_demo_doctors() == len(seed.DEMO_DOCTORS)
    assert seed.seed_demo_doctors() == 0
    with sessions() as db:
        for doctor in db.query(Doctor):
            DoctorOut.model_validate(doctor)  # seeded emails pass API validation
        [account] = db.query(Account).all()
        assert account.role == 'doctor' and account.email == 'emily.chen@doctors.example.com'
        assert db.get(Doctor, account.doctor_id).name == 'Dr. Emily Chen'
        assert verify_password('emily-pass-123', account.password_hash)
    engine.dispose()


def test_realtime_events_are_authenticated_and_filtered(client, staff):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect('/ws/events') as ws:
            ws.send_json({'token': 'wrong'})
            ws.receive_json()

    owner, _ = register(client)
    other, _ = register(client, email='ravi@example.com', name='Ravi Kumar', phone='+919811111111')
    with client.websocket_connect('/ws/events') as staff_ws, \
            client.websocket_connect('/ws/events') as owner_ws, \
            client.websocket_connect('/ws/events') as other_ws:
        for ws, headers in [(staff_ws, staff), (owner_ws, owner), (other_ws, other)]:
            ws.send_json({'token': headers['Authorization'].split()[1]})
            assert ws.receive_json()['type'] == 'ready'
        assert book(client, owner).status_code == 200
        staff_event = staff_ws.receive_json()
        assert staff_event['type'] == 'appointment.created' and staff_event['patient_name'] == 'Asha Shah'
        assert owner_ws.receive_json()['type'] == 'appointment.created'
        anonymous = other_ws.receive_json()
        assert anonymous == {'type': 'slots.changed', 'doctor_id': 1, 'date': day()}


def test_polling_feed_matches_the_websocket_view(client, staff):
    assert client.get('/api/events').status_code == 401
    owner, _ = register(client)
    other, _ = register(client, email='ravi@example.com', name='Ravi Kumar', phone='+919811111111')
    cursors = {}
    for name, headers in [('staff', staff), ('owner', owner), ('other', other)]:
        first = client.get('/api/events', headers=headers).json()
        assert first['events'] == []
        cursors[name] = first['cursor']
    assert book(client, owner).status_code == 200

    def since(name, headers):
        data = client.get(f'/api/events?after={cursors[name]}', headers=headers).json()
        return data['events']

    [staff_event] = since('staff', staff)
    assert staff_event['type'] == 'appointment.created' and staff_event['patient_name'] == 'Asha Shah'
    [owner_event] = since('owner', owner)
    assert owner_event['type'] == 'appointment.created'
    assert since('other', other) == [{'type': 'slots.changed', 'doctor_id': 1, 'date': day()}]
    # A cursor from a reset database starts over instead of replaying or failing.
    reset = client.get('/api/events?after=999999', headers=staff).json()
    assert reset['events'] == [] and reset['cursor'] < 999999
