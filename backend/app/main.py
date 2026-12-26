"""
main.py
--------
FastAPI application entry point.

Ports (local development):
  8000 — This backend (patients, doctors, appointments, auth, portal, realtime)
  8001 — AI notification / voice microservice
  5173 — React frontend (Vite dev server)

Set FRONTEND_DIST to a built frontend folder (mediconnect-ai/dist) to serve the
web app from this same origin, which is how the single-service deploy works.
"""

import asyncio
import os
from pathlib import Path

from fastapi import Depends, FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import Base, engine, get_db
from app.routers import appointment, auth, booking, doctor, events, patient, portal
from app.routers import notification as notification_router
from app.websocket import manager

# Models must be imported before create_all() so SQLAlchemy knows about them.
from app.models import account as account_model        # noqa: F401
from app.models import appointment as appt_model        # noqa: F401
from app.models import doctor as doctor_model           # noqa: F401
from app.models import live_event as live_event_model   # noqa: F401
from app.models import notification as notif_model      # noqa: F401
from app.models import patient as patient_model         # noqa: F401
from app.models import staff_session as session_model   # noqa: F401
from app.models import voice as voice_model             # noqa: F401

Base.metadata.create_all(bind=engine)
# create_all does not add indexes to existing tables. This additive migration
# deliberately fails on legacy double bookings instead of deleting patient data.
for index in appt_model.Appointment.__table__.indexes:
    index.create(bind=engine, checkfirst=True)

if os.getenv('SEED_DEMO_DOCTORS') == '1':
    from app.seed import seed_demo_doctors
    seed_demo_doctors()

app = FastAPI(
    title="MediConnect AI – Backend",
    description="Patients, doctors, appointments, staff/doctor/patient portals and real-time updates",
    version="2.0.0",
)


@app.exception_handler(IntegrityError)
async def database_conflict(request, exception):
    return JSONResponse(status_code=409, content={'detail': 'This change conflicts with an existing or related record. Verify the details before retrying.'})


app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv('CORS_ORIGINS', '').split(',') if o.strip()] or [
        "http://localhost:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routes ───────────────────────────────────────────────────────────
app.include_router(auth.router, prefix="/api")
app.include_router(portal.router, prefix="/api")
app.include_router(events.router, prefix="/api")
staff_access = [Depends(auth.require_staff)]
app.include_router(doctor.router,              prefix="/api", dependencies=staff_access)
app.include_router(patient.router,             prefix="/api", dependencies=staff_access)
app.include_router(appointment.router,         prefix="/api", dependencies=staff_access)
app.include_router(notification_router.router, prefix="/api", dependencies=staff_access)
app.include_router(booking.router, prefix="/api")


# ── Real-time events ─────────────────────────────────────────────────
@app.websocket("/ws/events")
async def realtime_events(websocket: WebSocket, db: Session = Depends(get_db)):
    """Authenticate with the first message ({"token": ...}) so tokens never appear in URLs or logs."""
    await websocket.accept()
    try:
        hello = await asyncio.wait_for(websocket.receive_json(), timeout=10)
        user = auth.user_for_token(db, hello.get('token') if isinstance(hello, dict) else None)
    except Exception:
        user = None
    finally:
        db.close()
    if not user:
        await websocket.close(code=1008)
        return
    manager.register(websocket, user)
    try:
        await websocket.send_json({'type': 'ready', 'role': user['role']})
        while True:
            await websocket.receive_text()  # client keep-alive pings
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(websocket)


@app.get('/health/ready')
def readiness():
    with engine.connect() as connection:
        connection.execute(text('SELECT 1'))
    return {'status': 'ready'}


# ── Optional: serve the built web app from this origin ───────────────
FRONTEND_DIST = Path(os.getenv('FRONTEND_DIST', '')).resolve() if os.getenv('FRONTEND_DIST') else None

if FRONTEND_DIST and (FRONTEND_DIST / 'index.html').exists():
    app.mount('/assets', StaticFiles(directory=FRONTEND_DIST / 'assets'), name='assets')

    @app.get('/{path:path}', include_in_schema=False)
    def spa(path: str):
        if path.startswith(('api/', 'ws/', 'health/')):
            return JSONResponse(status_code=404, content={'detail': 'Not Found'})
        candidate = (FRONTEND_DIST / path).resolve()
        if path and candidate.is_file() and FRONTEND_DIST in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / 'index.html')
else:
    @app.get("/")
    def root():
        """Health check — confirms the backend is running."""
        return {"message": "MediConnect AI backend is running", "docs": "/docs", "version": "2.0.0"}
