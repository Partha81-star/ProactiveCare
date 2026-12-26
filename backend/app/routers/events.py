"""Polling alternative to the /ws/events WebSocket.

Clients first call GET /events without ``after`` to get the current cursor,
then GET /events?after=<cursor> every few seconds. Each user gets the same
role-filtered view of an event as they would over the WebSocket.
"""
import json
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.live_event import LiveEvent
from app.routers.auth import _get_current_user
from app.websocket import view_for

router = APIRouter(prefix='/events', tags=['Realtime'])
MAX_BATCH = 200


@router.get('')
def poll_events(after: Optional[int] = None, user: dict = Depends(_get_current_user), db: Session = Depends(get_db)):
    latest = db.query(func.max(LiveEvent.id)).scalar() or 0
    # A missing or future cursor (e.g. after the database was reset) restarts from now.
    if after is None or after > latest:
        return {'cursor': latest, 'events': []}
    rows = db.query(LiveEvent).filter(LiveEvent.id > after).order_by(LiveEvent.id).limit(MAX_BATCH).all()
    events = []
    for row in rows:
        view = view_for(user, json.loads(row.payload))
        if view is not None:
            events.append(view)
    return {'cursor': rows[-1].id if rows else after, 'events': events}
