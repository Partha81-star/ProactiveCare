"""Self-service portal for patients and doctors.

Patients register, see live slot availability, book, reschedule and cancel
their own appointments. Doctors see their own schedule, confirm or complete
visits, and set their availability. Every change is pushed to connected
portals in real time.
"""
from datetime import date as date_type, datetime, timedelta
import hashlib
import json
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.booking import available_slots, clean_name, lock_booking, normalize_time, now_local, validate_slot
from app.database import get_db
from app.models.account import Account
from app.models.appointment import Appointment
from app.models.doctor import Doctor
from app.models.patient import Patient
from app.models.voice import BookingReceipt
from app.routers.auth import (_get_current_user, hash_password, public_user, resolve_user,
                              start_session, staff_users)
from app.websocket import appointment_event, manager

router = APIRouter(prefix='/portal', tags=['Patient & Doctor Portal'])
MAX_UPCOMING_PER_PATIENT = 5
BOOKING_WINDOW_DAYS = 180


def require_patient(user: dict = Depends(_get_current_user)):
    if user['role'] != 'patient' or not user.get('patient_id'):
        raise HTTPException(403, 'This action is for signed-in patients.')
    return user


def require_doctor(user: dict = Depends(_get_current_user)):
    if user['role'] != 'doctor' or not user.get('doctor_id'):
        raise HTTPException(403, 'This login is not linked to a doctor profile. Ask an administrator to link it.')
    return user


def serialize(appointment, *, include_patient):
    data = {
        'id': appointment.id,
        'appointment_time': appointment.appointment_time.isoformat(),
        'status': appointment.status,
        'notes': appointment.notes,
        'doctor': {'id': appointment.doctor.id, 'name': appointment.doctor.name,
                   'department': appointment.doctor.department} if appointment.doctor else None,
    }
    if include_patient and appointment.patient:
        p = appointment.patient
        data['patient'] = {'id': p.id, 'name': p.name, 'phone': p.phone, 'email': p.email,
                           'preferred_language': p.preferred_language, 'medical_history': p.medical_history}
    return data


# ── Registration & profile ─────────────────────────────────────────────

class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    phone: str = Field(pattern=r'^\+[1-9]\d{7,14}$')
    password: str = Field(min_length=8, max_length=128)
    preferred_language: Optional[str] = Field(default='English', max_length=40)


@router.post('/register')
def register(body: RegisterRequest, db: Session = Depends(get_db)):
    email = str(body.email).strip().lower()
    if email in staff_users() or db.query(Account).filter(Account.email == email).first():
        raise HTTPException(409, 'An account already exists for this email. Please sign in instead.')
    patient = db.query(Patient).filter(func.lower(Patient.email) == email).first()
    if patient:
        # Existing record created by reception: only claim it with matching details.
        if patient.phone != body.phone or clean_name(patient.name) != clean_name(body.name):
            raise HTTPException(409, 'These details do not match our records for this email. Please contact reception.')
        if db.query(Account).filter(Account.patient_id == patient.id).first():
            raise HTTPException(409, 'An account already exists for this patient. Please sign in instead.')
    else:
        patient = Patient(name=body.name.strip(), email=email, phone=body.phone,
                          preferred_language=body.preferred_language or 'English')
        db.add(patient)
        db.flush()
    db.add(Account(email=email, name=patient.name, role='patient',
                   password_hash=hash_password(body.password), patient_id=patient.id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'An account already exists for this email. Please sign in instead.')
    manager.publish({'type': 'patient.registered', 'patient_id': patient.id,
                     'message': f'{patient.name} created a patient account'})
    return {'user': public_user(resolve_user(db, email)), 'token': start_session(db, email)}


@router.get('/me')
def me(user: dict = Depends(_get_current_user), db: Session = Depends(get_db)):
    profile = public_user(user)
    if user.get('patient_id'):
        p = db.get(Patient, user['patient_id'])
        profile['patient'] = p and {'id': p.id, 'name': p.name, 'email': p.email, 'phone': p.phone,
                                    'preferred_language': p.preferred_language}
    if user.get('doctor_id'):
        d = db.get(Doctor, user['doctor_id'])
        profile['doctor'] = d and {'id': d.id, 'name': d.name, 'department': d.department,
                                   'availability': d.availability or 'On Duty'}
    return profile


# ── Doctors & live availability (any signed-in user) ──────────────────

@router.get('/doctors')
def doctors(_: dict = Depends(_get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Doctor).order_by(Doctor.department, Doctor.name).all()
    return [{'id': d.id, 'name': d.name, 'department': d.department,
             'availability': d.availability or 'On Duty'} for d in rows]


@router.get('/doctors/{doctor_id}/slots')
def slots(doctor_id: int, date: date_type = Query(...), _: dict = Depends(_get_current_user),
          db: Session = Depends(get_db)):
    doctor = db.get(Doctor, doctor_id)
    if not doctor:
        raise HTTPException(404, 'Doctor not found')
    if date > now_local().date() + timedelta(days=BOOKING_WINDOW_DAYS):
        raise HTTPException(422, f'Bookings open up to {BOOKING_WINDOW_DAYS} days ahead.')
    return {'doctor_id': doctor.id, 'date': date.isoformat(), 'availability': doctor.availability or 'On Duty',
            'slots': available_slots(db, doctor, date)}


# ── Appointments ───────────────────────────────────────────────────────

@router.get('/appointments')
def my_appointments(user: dict = Depends(_get_current_user), db: Session = Depends(get_db)):
    query = db.query(Appointment)
    if user['role'] == 'patient' and user.get('patient_id'):
        query = query.filter(Appointment.patient_id == user['patient_id'])
    elif user['role'] == 'doctor' and user.get('doctor_id'):
        query = query.filter(Appointment.doctor_id == user['doctor_id'])
    else:
        raise HTTPException(403, 'No patient or doctor profile is linked to this login.')
    rows = query.order_by(Appointment.appointment_time).all()
    return [serialize(a, include_patient=user['role'] == 'doctor') for a in rows]


class PortalBooking(BaseModel):
    doctor_id: int
    appointment_time: datetime
    notes: Optional[str] = Field(default=None, max_length=1000)
    idempotency_key: str = Field(min_length=8, max_length=200)


@router.post('/appointments')
def book_for_self(body: PortalBooking, user: dict = Depends(require_patient), db: Session = Depends(get_db)):
    key = f"portal:{user['patient_id']}:{body.idempotency_key}"
    fingerprint = hashlib.sha256(json.dumps(
        {'doctor_id': body.doctor_id, 'time': normalize_time(body.appointment_time).isoformat(), 'notes': body.notes},
        sort_keys=True).encode()).hexdigest()
    lock_booking(db, key)
    receipt = db.get(BookingReceipt, key)
    if receipt:
        if receipt.fingerprint != fingerprint:
            raise HTTPException(409, 'This booking request was already used for different details.')
        return serialize(db.get(Appointment, receipt.appointment_id), include_patient=False)
    when = validate_slot(db, body.doctor_id, body.appointment_time)
    upcoming = db.query(Appointment).filter(
        Appointment.patient_id == user['patient_id'],
        Appointment.appointment_time > now_local(),
        Appointment.status.notin_(['Cancelled', 'Completed']),
    ).count()
    if upcoming >= MAX_UPCOMING_PER_PATIENT:
        raise HTTPException(409, f'You already have {upcoming} upcoming appointments. Cancel one before booking another.')
    appointment = Appointment(patient_id=user['patient_id'], doctor_id=body.doctor_id, appointment_time=when,
                              status='Scheduled', notes=body.notes or 'Booked online by patient')
    try:
        db.add(appointment)
        db.flush()
        db.add(BookingReceipt(key=key, fingerprint=fingerprint, appointment_id=appointment.id))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'Someone just booked that slot. Please pick another time.')
    db.refresh(appointment)
    manager.publish(appointment_event('appointment.created', appointment))
    return serialize(appointment, include_patient=False)


class PortalUpdate(BaseModel):
    status: Optional[Literal['Confirmed', 'Completed', 'Cancelled']] = None
    appointment_time: Optional[datetime] = None
    notes: Optional[str] = Field(default=None, max_length=1000)


@router.patch('/appointments/{appointment_id}')
def update_own(appointment_id: int, body: PortalUpdate, user: dict = Depends(_get_current_user),
               db: Session = Depends(get_db)):
    appointment = db.get(Appointment, appointment_id)
    role = user['role']
    owner = (role == 'patient' and appointment and appointment.patient_id == user.get('patient_id')) or \
            (role == 'doctor' and appointment and appointment.doctor_id == user.get('doctor_id'))
    if not owner:
        raise HTTPException(404, 'Appointment not found')
    if appointment.status in ('Cancelled', 'Completed'):
        raise HTTPException(409, f'This appointment is already {appointment.status.lower()}.')
    message = None
    if role == 'patient':
        if body.notes is not None or body.status not in (None, 'Cancelled'):
            raise HTTPException(403, 'Patients can reschedule or cancel their appointments.')
        if appointment.appointment_time <= now_local():
            raise HTTPException(409, 'Past appointments cannot be changed online. Please contact reception.')
        if body.appointment_time:
            appointment.appointment_time = validate_slot(db, appointment.doctor_id, body.appointment_time,
                                                         exclude_id=appointment.id)
            appointment.status = 'Rescheduled'
            message = f'{appointment.patient.name} rescheduled to {appointment.appointment_time:%d %b, %I:%M %p}'
        if body.status == 'Cancelled':
            appointment.status = 'Cancelled'
            message = f'{appointment.patient.name} cancelled their appointment with {appointment.doctor.name}'
    else:
        if body.appointment_time:
            raise HTTPException(403, 'Reschedule from the Appointments page so the patient is informed.')
        if body.status:
            appointment.status = body.status
            message = f'{appointment.doctor.name} marked {appointment.patient.name} as {body.status}'
        if body.notes is not None:
            appointment.notes = body.notes
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'That slot was just taken. Please pick another time.')
    db.refresh(appointment)
    manager.publish(appointment_event('appointment.updated', appointment, message))
    return serialize(appointment, include_patient=role == 'doctor')


class AvailabilityUpdate(BaseModel):
    availability: Literal['On Duty', 'Off Duty', 'On Leave']


@router.patch('/availability')
def set_availability(body: AvailabilityUpdate, user: dict = Depends(require_doctor), db: Session = Depends(get_db)):
    doctor = db.get(Doctor, user['doctor_id'])
    if not doctor:
        raise HTTPException(404, 'Doctor profile not found')
    doctor.availability = body.availability
    db.commit()
    manager.publish({'type': 'doctor.updated', 'doctor_id': doctor.id, 'date': None,
                     'message': f'{doctor.name} is now {body.availability}'})
    return {'id': doctor.id, 'availability': doctor.availability}
