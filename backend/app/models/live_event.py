"""Short-lived copy of each real-time event for clients that poll instead of
holding a WebSocket open (serverless hosts such as Vercel cannot keep one)."""
from datetime import datetime
from sqlalchemy import Column, DateTime, Integer, Text
from app.database import Base


class LiveEvent(Base):
    __tablename__ = 'live_events'

    id = Column(Integer, primary_key=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, index=True)
    payload = Column(Text, nullable=False)
