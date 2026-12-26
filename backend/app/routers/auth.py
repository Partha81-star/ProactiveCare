"""
routers/auth.py
----------------
Sign-in for every portal user.

* Hospital staff come from the environment (STAFF_ADMIN_EMAIL/PASSWORD) or,
  in development only, the built-in demo accounts.
* Doctors and patients have database accounts (models/account.py). Admins
  enable doctor logins; patients self-register through /api/portal/register.

Sessions are random bearer tokens stored as SHA-256 hashes and expire after
twelve hours; logout revokes them.
"""

from datetime import datetime, timedelta
import hashlib
import hmac
import os
import secrets
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.account import Account
from app.models.doctor import Doctor
from app.models.patient import Patient
from app.models.staff_session import StaffSession

router = APIRouter(prefix="/auth", tags=["Auth"])
security = HTTPBearer(auto_error=False)

STAFF_ROLES = {'admin', 'doctor', 'nurse', 'receptionist'}
SESSION_HOURS = 12

# Development-only demo logins. Never accepted when APP_ENV != development.
DEMO_USERS = {
    "admin@mediconnect.ai":   {"password": "admin@123",   "name": "Dr. Admin User",  "role": "admin"},
    "doctor@mediconnect.ai":  {"password": "doctor@123",  "name": "Dr. Emily Chen",  "role": "doctor"},
    "nurse@mediconnect.ai":   {"password": "nurse@123",   "name": "Nurse Sarah Kim", "role": "nurse"},
    "patient@mediconnect.ai": {"password": "patient@123", "name": "Demo Patient",    "role": "patient"},
}
DEMO_PATIENT_PHONE = '+919800000001'


def is_development():
    return os.getenv('APP_ENV', 'development') == 'development'


def staff_users():
    """Logins defined outside the database (demo users or the production admin)."""
    if is_development():
        return dict(DEMO_USERS)
    users = {}
    email, password = os.getenv('STAFF_ADMIN_EMAIL'), os.getenv('STAFF_ADMIN_PASSWORD')
    if email and password:
        users[email.strip().lower()] = {'password': password, 'name': 'Hospital Administrator', 'role': 'admin'}
    return users


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def hash_password(password, *, iterations=310_000):
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac('sha256', password.encode(), salt.encode(), iterations).hex()
    return f'pbkdf2_sha256${iterations}${salt}${digest}'


def verify_password(password, stored):
    try:
        _, iterations, salt, digest = stored.split('$')
        candidate = hashlib.pbkdf2_hmac('sha256', password.encode(), salt.encode(), int(iterations)).hex()
    except (ValueError, AttributeError):
        return False
    return hmac.compare_digest(candidate, digest)


def _demo_links(db, email, user):
    """Attach the development demo doctor/patient to real records so their portals work."""
    if user['role'] == 'doctor':
        doctor = db.query(Doctor).filter(Doctor.name == user['name']).first()
        return {'doctor_id': doctor.id if doctor else None}
    if user['role'] == 'patient':
        patient = db.query(Patient).filter(Patient.email == email).first()
        if not patient:
            patient = Patient(name=user['name'], email=email, phone=DEMO_PATIENT_PHONE)
            db.add(patient)
            db.commit()
            db.refresh(patient)
        return {'patient_id': patient.id}
    return {}


def resolve_user(db: Session, email: str):
    """Current identity for an email, or None if that login no longer exists."""
    configured = staff_users().get(email)
    if configured:
        user = {'email': email, 'name': configured['name'], 'role': configured['role'],
                'doctor_id': None, 'patient_id': None}
        if is_development():
            user.update(_demo_links(db, email, configured))
        return user
    account = db.query(Account).filter(Account.email == email).first()
    if account:
        return {'email': account.email, 'name': account.name, 'role': account.role,
                'doctor_id': account.doctor_id, 'patient_id': account.patient_id}
    return None


def user_for_token(db: Session, token: Optional[str]):
    if not token:
        return None
    session = db.get(StaffSession, token_hash(token))
    if not session or session.expires_at < datetime.utcnow():
        return None
    return resolve_user(db, session.email)


def start_session(db: Session, email: str):
    token = secrets.token_urlsafe(48)
    db.add(StaffSession(token_hash=token_hash(token), email=email,
                        expires_at=datetime.utcnow() + timedelta(hours=SESSION_HOURS)))
    db.commit()
    return token


def public_user(user):
    return {'id': user['email'], 'email': user['email'], 'name': user['name'], 'role': user['role'],
            'doctor_id': user.get('doctor_id'), 'patient_id': user.get('patient_id')}


# ── Request / Response models ────────────────────────────────

class LoginRequest(BaseModel):
    email: str
    password: str


class LoginResponse(BaseModel):
    user: dict
    token: str


class ProfileResponse(BaseModel):
    id: str
    name: str
    email: str
    role: str
    doctor_id: Optional[int] = None
    patient_id: Optional[int] = None


# ── Dependencies ─────────────────────────────────────────────

def _get_current_user(creds: Optional[HTTPAuthorizationCredentials] = Depends(security), db: Session = Depends(get_db)):
    if creds is None:
        raise HTTPException(status_code=401, detail="Missing token")
    user = user_for_token(db, creds.credentials)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    return user


def require_staff(user: dict = Depends(_get_current_user)):
    if user['role'] not in STAFF_ROLES:
        raise HTTPException(status_code=403, detail="This area is for hospital staff.")
    return user


def require_admin(user: dict = Depends(_get_current_user)):
    if user['role'] != 'admin':
        raise HTTPException(status_code=403, detail="Only administrators can do this.")
    return user


# ── Endpoints ────────────────────────────────────────────────

@router.post("/login", response_model=LoginResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)):
    """Authenticate staff, doctors or patients and return a session token."""
    email = body.email.strip().lower()
    configured = staff_users().get(email)
    if configured:
        valid = secrets.compare_digest(configured['password'].encode(), body.password.encode())
    else:
        account = db.query(Account).filter(Account.email == email).first()
        valid = bool(account) and verify_password(body.password, account.password_hash)
    if not valid:
        raise HTTPException(status_code=401, detail="Invalid email or password")
    user = resolve_user(db, email)
    return {"user": public_user(user), "token": start_session(db, email)}


@router.post("/logout")
def logout(creds: Optional[HTTPAuthorizationCredentials] = Depends(security), db: Session = Depends(get_db)):
    """Invalidate the session token."""
    session = db.get(StaffSession, token_hash(creds.credentials)) if creds else None
    if session:
        db.delete(session)
        db.commit()
    return {"message": "Logged out successfully"}


@router.get("/profile", response_model=ProfileResponse)
def get_profile(current_user: dict = Depends(_get_current_user)):
    """Return the currently authenticated user's profile."""
    return public_user(current_user)
