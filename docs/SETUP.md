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

### Browser tests at phone, tablet and desktop sizes

Playwright drives the built app against the real API and the **test** database
(`livoraa_os_test`), with fake data only. Sizes: iPhone SE, iPhone 17, iPhone 17 Pro Max, small
Android, iPad and desktop. The tests count taps for each workflow and print them as `[metric]` lines.

```powershell
# Once: download Playwright's WebKit (about 100 MB). Chromium tests use the Edge already installed.
cd frontend; pnpm exec playwright install webkit; cd ..

powershell -ExecutionPolicy Bypass -File scripts\e2e.ps1                              # all sizes
powershell -ExecutionPolicy Bypass -File scripts\e2e.ps1 --project=iphone-17-pro-max  # one size
```

The script refuses to run unless the database name ends in `_test`. Each run adds new fake
businesses to the test database; the integration tests clear it again. Playwright's WebKit is close
to Safari but **is not an iPhone**. Real iPhone checks are in section 8.

## 8. Test on your iPhone

### Install LIVORAA on the Home Screen

1. Open the app in **Safari** (not inside WhatsApp or another app's browser).
2. Tap **Share** (the square with an arrow) › scroll down › **Add to Home Screen** › **Add**.
3. Open LIVORAA from the new icon and **sign in again**. The Home Screen app does not share
   Safari's sign-in.

The same steps are shown in the app under **Settings › Install on this phone**, together with the
screen size the phone reports. On an iPhone 17 Pro Max it should read **440 × 956 points, 3×
pixels**. Please tell us if yours differs.

### iPhone limits to know

- iPhone has no Install button. Installing is always done by hand through Share.
- Installing and (later) sharing files only work over **HTTPS**. On your home Wi-Fi the address
  `http://192.168.x.x:5173` will open the app but **cannot be installed**.
- The installed app keeps only the app's own files, for speed. Bookings and guest details are never
  stored on the phone; without a connection the app says it cannot reach the server.
- iOS may clear those files if the app is unused for weeks. The next start is then slower; nothing
  is lost.

### HTTPS on your home Wi-Fi (optional, for install testing before the app is hosted)

This uses `mkcert`, a free tool that makes a certificate your own devices trust. **Installing its
root certificate changes what this PC and your iPhone trust**, so only do this on your own devices,
and remove it when testing is finished (`mkcert -uninstall`, and delete the profile on the iPhone).

1. Install mkcert (for example `winget install FiloSottile.mkcert`), then run `mkcert -install`.
2. Find this PC's Wi-Fi address: `ipconfig` › "IPv4 Address", e.g. `192.168.1.20`.
3. Make a certificate for it:
   ```powershell
   mkdir $HOME\livoraa-certs; cd $HOME\livoraa-certs
   mkcert -cert-file dev.pem -key-file dev-key.pem 192.168.1.20 localhost 127.0.0.1
   ```
4. In `frontend\.env.local` (never committed) add, with your own paths:
   ```
   DEV_HOST=0.0.0.0
   DEV_HTTPS_CERT=C:/Users/<you>/livoraa-certs/dev.pem
   DEV_HTTPS_KEY=C:/Users/<you>/livoraa-certs/dev-key.pem
   ```
5. On the iPhone, install the root certificate: run `mkcert -CAROOT`, send `rootCA.pem` from that
   folder to the iPhone (AirDrop or e-mail), open it, then Settings › General › VPN & Device
   Management › install, and Settings › General › About › Certificate Trust Settings › turn it on.
6. Restart `scripts\dev-frontend.ps1` and open `https://192.168.1.20:5173` in Safari on the iPhone.

`DEV_HOST=0.0.0.0` makes the app reachable by every device on the same Wi-Fi. Sign-in is still
required, but use it only on your own home network, and remove the three lines afterwards. The
service worker only runs in a production build (`pnpm build` then `pnpm preview`, which uses the
same settings on port 4173).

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

### Backups (do this before every database update)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
```

This writes `backups\livoraa_os-<UTC time>.dump`, then proves the file can be restored: it restores
it into a temporary database, compares the row count of every table with the live database, and
removes the temporary database. The live database is only read. The file holds real guest details,
stays on this PC and is ignored by Git; copy it somewhere safe (an encrypted drive), not to chat or
e-mail.

**Restoring replaces the whole database with the backup. Everything entered after the backup is
lost.** Only with the owner's approval. Stop the API first (Ctrl+C in its window), then:

```powershell
docker cp backups\livoraa_os-YYYYMMDD-HHMMSS.dump livoraa-os-db-1:/tmp/restore.dump
docker exec livoraa-os-db-1 pg_restore -U livoraa -d livoraa_os --clean --if-exists --no-owner --exit-on-error /tmp/restore.dump
docker exec livoraa-os-db-1 rm /tmp/restore.dump
```

## Troubleshooting

- **`py -3.12` not found** — install Python 3.12 from python.org (tick "py launcher").
- **Scripts blocked** — always run them with `powershell -ExecutionPolicy Bypass -File ...` as shown.
- **"Incorrect sign-in details" on a new setup** — the owner account may not exist yet; see section 3.
- **Readiness returns 503** — database not running, wrong password in `backend\.env`, or wrong port.
- **Git says "dubious ownership in repository at C:/"** — there is a stray `C:\.git` folder on this
  machine. The project now has its own repository, so commands run inside the project folder are not
  affected. See `docs/DEV_LOG.md` for details.
