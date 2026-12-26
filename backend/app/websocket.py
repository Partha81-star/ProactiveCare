"""Authenticated real-time event hub for staff, doctor and patient portals.

Every connection carries the signed-in identity. Staff (including doctors)
receive the full event. Patients receive full events only for their own
appointments; for everyone else's bookings they get an anonymous
``slots.changed`` signal so open booking screens refresh without exposing
other patients' details.

``publish`` is safe to call from async endpoints and from sync endpoints that
FastAPI runs in its threadpool.
"""
import asyncio
import logging

from fastapi import WebSocket

logger = logging.getLogger(__name__)
STAFF_ROLES = {'admin', 'doctor', 'nurse', 'receptionist'}


def appointment_event(kind, appointment, message=None):
    when = appointment.appointment_time
    patient = appointment.patient.name if appointment.patient else 'A patient'
    doctor = appointment.doctor.name if appointment.doctor else 'a doctor'
    default = {
        'appointment.created': f'{patient} booked {doctor} for {when:%d %b, %I:%M %p}',
        'appointment.updated': f'{patient} with {doctor} is now {appointment.status}',
        'appointment.deleted': f'Appointment #{appointment.id} was removed',
    }
    return {
        'type': kind,
        'appointment_id': appointment.id,
        'patient_id': appointment.patient_id,
        'doctor_id': appointment.doctor_id,
        'patient_name': patient,
        'doctor_name': doctor,
        'status': appointment.status,
        'time': when.isoformat(),
        'date': when.date().isoformat(),
        'message': message or default.get(kind, kind),
    }


def view_for(identity, event):
    """What one connection may see of an event, or None."""
    if identity.get('role') in STAFF_ROLES:
        return event
    if event.get('patient_id') is not None and event.get('patient_id') == identity.get('patient_id'):
        return event
    if event.get('doctor_id') is not None:
        return {'type': 'slots.changed', 'doctor_id': event['doctor_id'], 'date': event.get('date')}
    return None


class ConnectionManager:
    def __init__(self):
        self.connections: dict[WebSocket, dict] = {}
        self.loop: asyncio.AbstractEventLoop | None = None
        self._tasks: set[asyncio.Task] = set()

    def register(self, websocket: WebSocket, identity: dict):
        self.loop = asyncio.get_running_loop()
        self.connections[websocket] = identity
        logger.info('Realtime client connected (%s). Active: %d', identity.get('role'), len(self.connections))

    def disconnect(self, websocket: WebSocket):
        if self.connections.pop(websocket, None) is not None:
            logger.info('Realtime client disconnected. Active: %d', len(self.connections))

    async def broadcast(self, event: dict):
        for websocket, identity in list(self.connections.items()):
            view = view_for(identity, event)
            if view is None:
                continue
            try:
                await asyncio.wait_for(websocket.send_json(view), timeout=2)
            except Exception:
                self.disconnect(websocket)

    def publish(self, event: dict):
        """Fire-and-forget broadcast from any thread; never fails the caller."""
        loop = self.loop
        if loop is None or loop.is_closed() or not self.connections:
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        try:
            if running is loop:
                task = loop.create_task(self.broadcast(event))
                self._tasks.add(task)
                task.add_done_callback(self._tasks.discard)
            else:
                asyncio.run_coroutine_threadsafe(self.broadcast(event), loop)
        except RuntimeError:
            logger.debug('Realtime loop unavailable; event dropped (clients will poll).')


manager = ConnectionManager()
