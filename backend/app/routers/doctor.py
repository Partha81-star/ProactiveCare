"""
routers/doctor.py
------------------
Staff endpoints for the doctor roster, plus admin control of doctor portal logins.
"""

from typing import List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.crud import doctor as doctor_crud
from app.database import get_db
from app.models.account import Account
from app.models.staff_session import StaffSession
from app.routers.auth import hash_password, require_admin, staff_users
from app.schemas.doctor import DoctorCreate, DoctorOut, DoctorUpdate
from app.websocket import announce

router = APIRouter(prefix="/doctors", tags=["Doctors"])


def with_login(db, doctors):
    linked = {row[0] for row in db.query(Account.doctor_id).filter(Account.doctor_id.isnot(None))}
    return [DoctorOut.model_validate(d).model_copy(update={'has_login': d.id in linked}) for d in doctors]


def announce_doctor(db, doctor, message):
    announce(db, {'type': 'doctor.updated', 'doctor_id': doctor.id, 'date': None, 'message': message})


@router.post("/", response_model=DoctorOut)
def create_doctor(doctor: DoctorCreate, db: Session = Depends(get_db)):
    created = doctor_crud.create_doctor(db, doctor)
    announce_doctor(db, created, f'{created.name} joined {created.department}')
    return created


@router.get("/", response_model=List[DoctorOut])
def list_doctors(skip: int = 0, limit: int = 500, db: Session = Depends(get_db)):
    return with_login(db, doctor_crud.get_doctors(db, skip, limit))


@router.get("/{doctor_id}", response_model=DoctorOut)
def get_doctor(doctor_id: int, db: Session = Depends(get_db)):
    db_doctor = doctor_crud.get_doctor(db, doctor_id)
    if db_doctor is None:
        raise HTTPException(status_code=404, detail="Doctor not found")
    return with_login(db, [db_doctor])[0]


@router.put("/{doctor_id}", response_model=DoctorOut)
def update_doctor(doctor_id: int, doctor: DoctorUpdate, db: Session = Depends(get_db)):
    db_doctor = doctor_crud.update_doctor(db, doctor_id, doctor)
    if db_doctor is None:
        raise HTTPException(status_code=404, detail="Doctor not found")
    account = db.query(Account).filter(Account.doctor_id == doctor_id).first()
    if account and (account.email != db_doctor.email.lower() or account.name != db_doctor.name):
        # Keep the login in step with the roster; an email change signs the doctor out.
        if account.email != db_doctor.email.lower():
            db.query(StaffSession).filter(StaffSession.email == account.email).delete()
        account.email, account.name = db_doctor.email.lower(), db_doctor.name
        db.commit()
    announce_doctor(db, db_doctor, f'{db_doctor.name} profile updated ({db_doctor.availability or "On Duty"})')
    return with_login(db, [db_doctor])[0]


@router.delete("/{doctor_id}")
def delete_doctor(doctor_id: int, db: Session = Depends(get_db)):
    db_doctor = doctor_crud.get_doctor(db, doctor_id)
    if db_doctor is None:
        raise HTTPException(status_code=404, detail="Doctor not found")
    if db_doctor.appointments:
        raise HTTPException(409, 'This doctor has appointments. Set them Off Duty instead of deleting the record.')
    account = db.query(Account).filter(Account.doctor_id == doctor_id).first()
    if account:
        db.query(StaffSession).filter(StaffSession.email == account.email).delete()
        db.delete(account)
    name = db_doctor.name
    doctor_crud.delete_doctor(db, doctor_id)
    announce(db, {'type': 'doctor.updated', 'doctor_id': doctor_id, 'date': None, 'message': f'{name} was removed'})
    return {"message": f"Doctor {doctor_id} deleted successfully"}


class DoctorLogin(BaseModel):
    password: str = Field(min_length=8, max_length=128)


@router.put("/{doctor_id}/login", dependencies=[Depends(require_admin)])
def set_doctor_login(doctor_id: int, body: DoctorLogin, db: Session = Depends(get_db)):
    """Create or reset the doctor's portal login. Their email is the username."""
    doctor = doctor_crud.get_doctor(db, doctor_id)
    if doctor is None:
        raise HTTPException(404, 'Doctor not found')
    email = doctor.email.strip().lower()
    account = db.query(Account).filter(Account.doctor_id == doctor.id).first()
    other = db.query(Account).filter(Account.email == email).first()
    if email in staff_users() or (other and other is not account):
        raise HTTPException(409, 'This email is already used by another login. Change the doctor\'s email first.')
    if account:
        db.query(StaffSession).filter(StaffSession.email == account.email).delete()
        account.email, account.name = email, doctor.name
        account.password_hash = hash_password(body.password)
    else:
        db.add(Account(email=email, name=doctor.name, role='doctor',
                       password_hash=hash_password(body.password), doctor_id=doctor.id))
    db.commit()
    return {'message': f'{doctor.name} can now sign in as {email}.', 'email': email}


@router.delete("/{doctor_id}/login", dependencies=[Depends(require_admin)])
def remove_doctor_login(doctor_id: int, db: Session = Depends(get_db)):
    account = db.query(Account).filter(Account.doctor_id == doctor_id).first()
    if not account:
        raise HTTPException(404, 'This doctor has no portal login.')
    db.query(StaffSession).filter(StaffSession.email == account.email).delete()
    db.delete(account)
    db.commit()
    return {'message': 'Portal login removed.'}
