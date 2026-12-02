# Local Development Setup (Windows)

All commands run in **PowerShell** from the repository root unless stated otherwise.

## 1. Prerequisites

| Tool | Version used | Check | Status on the dev machine (2026-12-02) |
|---|---|---|---|
| Git | 2.55 | `git --version` | Installed |
| Python | **3.12.x** | `py -3.12 --version` | Installed (3.12.3) |
| Node.js | **24.x LTS** | `node --version` | Installed (24.18.0) |
| pnpm | **12.19.0** | `pnpm --version` | Installed |
| Docker Desktop | current | `docker --version` | Installed (Engine 29.10.1, Compose 5.8.1) |

Install Docker Desktop from https://www.docker.com/products/docker-desktop/ (free for personal use and
small businesses — check its licence terms for your company size). Enable the WSL 2 backend when asked,
restart, then confirm `docker compose version` works.

## 2. First-time setup

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
```

This creates `backend\.venv`, installs exact pinned Python packages from `backend\requirements.lock`,
installs frontend packages from `frontend\pnpm-lock.yaml`, and creates `.env` and `backend\.env` from
the examples **only if they don't already exist**.

Then edit both files and choose a local-only database password (any random string):

- `.env` → `POSTGRES_PASSWORD=...`
- `backend\.env` → replace `CHANGE_ME_LOCAL_DB_PASSWORD` in `DATABASE_URL` with the **same** password.

These files are gitignored. Never commit them.

## 3. Start the database

```powershell
docker compose up -d db
docker compose ps          # wait until STATUS shows "healthy"
```

The database listens on `127.0.0.1:5432` only. On first start it also creates `livoraa_os_test` for
integration tests. If port 5432 is already in use, set `POSTGRES_PORT` in `.env` and update the port in
`backend\.env` to match.

### Create your owner login (first time only)

```powershell
cd backend
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.cli create-business
cd ..
```

It asks for your business name, your name, email and a password of 12+ characters. The password stays
hidden while you type. If typing it blind fails, add `--temporary-password` to the second command: it shows
a one-time password that you replace at first sign-in. Add everyone else from the **Team** screen.

## 4. Run the app (two terminals)

```powershell
# Terminal 1: applies migrations, then starts the API on http://127.0.0.1:8000
powershell -ExecutionPolicy Bypass -File scripts\dev-backend.ps1

# Terminal 2: starts the web app on http://127.0.0.1:5173
powershell -ExecutionPolicy Bypass -File scripts\dev-frontend.ps1
```

Open http://127.0.0.1:5173 — the sign-in screen should appear.

Health endpoints:

| URL | Meaning |
|---|---|
| http://127.0.0.1:8000/api/health | Liveness — API process is up (200) |
| http://127.0.0.1:8000/api/health/ready | Readiness — database reachable (200) or not (503) |
| http://127.0.0.1:8000/api/docs | Interactive API docs (only in development and test) |

## 5. Quality checks

```powershell
# Unit tests + formatting, linting, strict type checks, frontend build:
powershell -ExecutionPolicy Bypass -File scripts\check.ps1

# Include database integration tests (uses the separate livoraa_os_test database):
$env:TEST_DATABASE_URL = 'postgresql+psycopg://livoraa:YOUR_LOCAL_PASSWORD@127.0.0.1:5432/livoraa_os_test'
powershell -ExecutionPolicy Bypass -File scripts\check.ps1
```

Without `TEST_DATABASE_URL`, all database tests, including the isolation tests, show as **skipped**, not passed.

## 6. Migrations

```powershell
cd backend
.\.venv\Scripts\python.exe -m alembic upgrade head            # apply
.\.venv\Scripts\python.exe -m alembic current                 # show current revision
.\.venv\Scripts\python.exe -m alembic revision -m "describe change"   # new empty migration
.\.venv\Scripts\python.exe -m alembic check                   # models vs. database drift
```

Review every migration before applying it. Do not edit a migration that has already been applied to a
shared or production database; add a new one.

## 7. Stopping and resetting

```powershell
docker compose stop db           # stop, keep data
docker compose down              # remove container, keep data volume
docker compose down -v           # DESTRUCTIVE: deletes all local database data
```

## Troubleshooting

- **`py -3.12` not found** — install Python 3.12 from python.org (tick "py launcher").
- **Scripts blocked** — always run them with `powershell -ExecutionPolicy Bypass -File ...` as shown.
- **"Incorrect sign-in details" on a new setup** — the owner account may not exist yet; see section 3.
- **Readiness returns 503** — database not running, wrong password in `backend\.env`, or wrong port.
- **Git says "dubious ownership in repository at C:/"** — there is a stray `C:\.git` folder on this
  machine. The project now has its own repository, so commands run inside the project folder are not
  affected. See `docs/DEV_LOG.md` for details.
