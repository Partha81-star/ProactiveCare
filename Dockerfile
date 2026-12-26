# Single-container deployment: the FastAPI backend serves the built React app,
# the REST API and the real-time WebSocket from one origin and one port.
# Works on Hugging Face Spaces (Docker SDK), Render, Railway, Fly.io, Koyeb, etc.

# ---- 1. Build the web app ------------------------------------------------
FROM node:24-slim AS web
WORKDIR /web
COPY mediconnect-ai/package.json mediconnect-ai/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY mediconnect-ai/ ./
# Same-origin API; no voice gateway in this image, so the browser receptionist is hidden.
ENV VITE_API_BASE_URL=/api
RUN npm run build

# ---- 2. Run the backend --------------------------------------------------
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN useradd --create-home --uid 1000 app
WORKDIR /home/app/backend
COPY backend/requirements.txt ./
RUN pip install -r requirements.txt
COPY --chown=app:app backend/ ./
COPY --from=web --chown=app:app /web/dist /home/app/web
RUN mkdir -p /home/app/data && chown app:app /home/app/data
USER app

# Secrets (STAFF_ADMIN_EMAIL, STAFF_ADMIN_PASSWORD, SERVICE_TOKEN) come from the platform.
# Set DATABASE_URL to a PostgreSQL URL for data that survives restarts.
ENV APP_ENV=production \
    FRONTEND_DIST=/home/app/web \
    DATABASE_URL=sqlite:////home/app/data/mediconnect.db \
    SEED_DEMO_DOCTORS=1 \
    PORT=7860
EXPOSE 7860
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]
