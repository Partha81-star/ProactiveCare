"""Vercel serverless entry point: runs the FastAPI backend for /api/* requests.

The static web app (mediconnect-ai/dist) is served by Vercel itself; see
vercel.json. Configure DATABASE_URL (PostgreSQL), APP_ENV, STAFF_ADMIN_EMAIL,
STAFF_ADMIN_PASSWORD and SERVICE_TOKEN as Vercel environment variables.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))

from app.main import app  # noqa: E402,F401
