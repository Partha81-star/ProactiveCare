"""Optional starter roster so a fresh hosted database is usable immediately.

Enabled with SEED_DEMO_DOCTORS=1. Runs only when the doctors table is empty,
so it never touches a roster that staff have already edited.
"""
from app.database import SessionLocal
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
    with SessionLocal() as db:
        if db.query(Doctor).count():
            return 0
        for name, department in DEMO_DOCTORS:
            handle = name.removeprefix('Dr. ').lower().replace(' ', '.')
            db.add(Doctor(name=name, department=department, email=f'{handle}@doctors.example.com',
                          availability='On Duty'))
        db.commit()
        return len(DEMO_DOCTORS)
