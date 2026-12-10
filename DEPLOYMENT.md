# FindIt AI — Production Deployment Guide

## 1. Environment Variables
Create a production `.env` file based on `.env.example`:

- `NODE_ENV=production`
- `JWT_SECRET`: 64+ character random hex/base64 secret.
- `ENCRYPTION_KEY`: 64-character hex key (32 bytes) for AES-256-GCM field encryption.
- `DATABASE_CLIENT=postgres`
- `DATABASE_URL=postgresql://findit:<strong-password>@postgres:5432/findit_ai`
- `ENABLE_DEMO_SEED=false` (**Never enable demo accounts in production.**)
- Optional External Services:
  - `OPENAI_API_KEY`: Enables `gpt-4o-mini` Vision tagging and LLM description generation. When unset, FindIt AI runs its local deterministic `sharp` CV + 128-dim semantic NLP engine transparently.
  - `GOOGLE_CLIENT_ID`: Enables live Google ID token verification.
  - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: Enables live Email notifications & OTP delivery.
  - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`: Enables live SMS notifications & OTP delivery.

## 2. Database Setup (PostgreSQL + PostGIS + pgvector)
The production schema is located at `backend/src/db/schema.sql`.
If using Docker Compose (`docker-compose.yml`), ensure your Postgres image includes both `postgis` and `pgvector` (or run `CREATE EXTENSION postgis; CREATE EXTENSION vector;`).

## 3. Docker Compose Deployment

```bash
docker compose up -d --build
```

Services started:
- `postgres`: PostGIS-enabled PostgreSQL database initialized with `backend/src/db/schema.sql`.
- `backend`: Node.js Express + WebSocket API on port `4000` with persistent `/app/uploads` volume.
- `frontend`: Nginx serving the production Vite React bundle on port `8080` and reverse-proxying `/api`, `/uploads`, and `/ws`.

## 4. Manual Single-Host Deployment

```bash
npm run build
# Point backend/.env to your production PostgreSQL URL and set ENABLE_DEMO_SEED=false
npm run start
```
In production, the backend automatically serves `frontend/dist` when present.
