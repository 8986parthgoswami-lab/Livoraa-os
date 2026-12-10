# LIVORAA OS

*One Platform. Every Property. Complete Control.*

Mobile-first, multi-tenant hospitality operating system for Indian hotels, homestays, serviced
apartments, Airbnb operators and property managers. First pilot: Livoraa Stays.

**Status:** Milestones 1–3 and 4A built (owner review pending): sign-in, roles, team, cities,
properties, units, photos, QR codes, activity log, bookings, calendar, iCal links, phone tab bar,
Quick Actions, one-screen Quick Add Booking and installable app (PWA).
Guests, finance and tasks are **not built yet**. See `docs/BUILD_PLAN.md` for the sequence.

## Repository layout

```
backend/     FastAPI API (Python 3.12), SQLAlchemy 2, Alembic migrations, pytest
frontend/    React + TypeScript (Vite) web app, Vitest
infra/       Local infrastructure files (PostgreSQL init scripts)
scripts/     Windows PowerShell developer scripts (setup, dev servers, checks)
docs/        PRD (source of truth), build plan, decisions, setup guide, dev log
docker-compose.yml   Local PostgreSQL 17 for development
```

## Getting started

See **[docs/SETUP.md](docs/SETUP.md)**. Short version:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1   # then edit .env and backend\.env
docker compose up -d db
# First time only: create your owner login (see docs/SETUP.md section 3)
powershell -ExecutionPolicy Bypass -File scripts\dev-backend.ps1
powershell -ExecutionPolicy Bypass -File scripts\dev-frontend.ps1
powershell -ExecutionPolicy Bypass -File scripts\check.ps1
powershell -ExecutionPolicy Bypass -File scripts\e2e.ps1   # browser tests at phone/desktop sizes
```

## Key documents

- `docs/LIVORAA_OS_Product_Requirements_V1.pdf` — product source of truth. Flag conflicts; don't silently change scope.
- `docs/BUILD_PLAN.md` — milestones · `docs/DECISIONS.md` — decisions · `docs/DEV_LOG.md` — progress log
- `CLAUDE.md` — engineering rules for Claude Code

Never commit `.env` files, credentials, guest ID documents or production data.
