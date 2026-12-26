"""Optional starter roster so a fresh hosted database is usable immediately.

Enabled with SEED_DEMO_DOCTORS=1. Runs only when the doctors table is empty,
so it never touches a roster that staff have already edited. When
SEED_DOCTOR_PASSWORD is also set, the first doctor gets a portal login with
that password, so a host whose disk is wiped on restart still has one.
"""
import os

from app.database import SessionLocal
from app.models.account import Account
from app.models.doctor import Doctor

DEMO_DOCTORS = [
    ('Dr. Emily Chen', 'Cardiology'),
    ('Dr. Raj Patel', 'Orthopedics'),
    ('Dr. Lisa Wong', 'Neurology'),
    ('Dr. James Miller', 'General'),
    ('Dr. Sofia Alvarez', 'Pediatrics'),
    ('Dr. Ahmed Hassan', 'Pulmonology'),
    ('Dr. Priya Sharma', 'Dermatology'),
    ('Dr. Kevin Obi', 'Psychiatry'),
    ('Dr. Sara Iyer', 'Endocrinology'),
    ('Dr. Tom Bradley', 'Radiology'),
]


def seed_demo_doctors():
    from app.routers.auth import hash_password

    with SessionLocal() as db:
        if db.query(Doctor).count():
            return 0
        doctors = []
        for name, department in DEMO_DOCTORS:
            handle = name.removeprefix('Dr. ').lower().replace(' ', '.')
            doctor = Doctor(name=name, department=department, email=f'{handle}@doctors.example.com',
                            availability='On Duty')
            db.add(doctor)
            doctors.append(doctor)
        db.flush()
        password = os.getenv('SEED_DOCTOR_PASSWORD')
        if password:
            first = doctors[0]
            db.add(Account(email=first.email, name=first.name, role='doctor',
                           password_hash=hash_password(password), doctor_id=first.id))
        db.commit()
        return len(DEMO_DOCTORS)
