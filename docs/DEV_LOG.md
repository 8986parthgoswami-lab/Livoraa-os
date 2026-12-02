# Development Log

## 2026-12-02 — Starter package prepared
- Recovered the original 14-page LIVORAA OS Product Requirements Document (V1) from the user's Library and included it in this package.
- Prepared Claude Code instructions, milestone plan, decisions and kickoff prompt.
- No application source code is included.
- The previously discussed Phase 1 backend ZIP and handoff ZIP were not found in the available Library.
- Next: Claude Code inspects the local environment and reports findings before scaffolding Milestone 0.

## 2026-12-02 — Milestone 0: repository and environment
**Scope:** monorepo structure, local PostgreSQL via Docker Compose, env examples, health checks, developer scripts, formatting/linting/type checks/tests/migrations, setup guide. No business functionality.

**Environment found:** Git 2.55, Node.js 24.18.0, pnpm 12.19.0, Python 3.12.3 (via `py` launcher only; `python` opens the Microsoft Store alias), **no Docker**, no Poetry/uv, no psql. The starter folder was not its own Git repository: Git resolved to a stray `C:\.git` (only `HEAD` + `config`, owned by TrustedInstaller). A project-local repository was initialised (`git init -b main`); no commits made. `C:\.git` was not touched.

**Built:**
- `backend/`: FastAPI app factory, typed settings (DATABASE_URL required, no secret defaults), `/api/health` and `/api/health/ready`, SQLAlchemy engine (UTC sessions), Alembic with empty baseline revision `0001`, 6 unit tests + 3 integration tests.
- `frontend/`: Vite React TS app with a developer System status screen calling both health endpoints through the dev proxy; design tokens (ivory/forest), 48px touch targets; 3 component tests.
- `docker-compose.yml` (PostgreSQL 17, loopback-only port, healthcheck, separate `livoraa_os_test` DB), `.env.example` files (placeholders only), `scripts/setup.ps1`, `check.ps1`, `dev-backend.ps1`, `dev-frontend.ps1`, `.gitignore`, `.gitattributes`, `.editorconfig`, `docs/SETUP.md`.

**Verified (actual results):**
- `scripts/setup.ps1` → completed, exit 0.
- `scripts/check.ps1` with `TEST_DATABASE_URL` set → ruff format/check pass; mypy strict: no issues (app, tests, migrations); pytest **9 passed**; frontend Prettier, oxlint (0 warnings), `tsc -b`, Vitest **3 passed**, production build OK. Exit 0.
- Integration tests and an end-to-end run used a **throwaway PostgreSQL 16.2** (`pgserver` pip package, scratch directory only) because Docker is not installed. That build lacks timezone data, which the tests caught; tz data was copied into the throwaway install only. No project code was changed for it.
- End-to-end: Alembic upgrade → uvicorn + Vite dev server → `/api/health` 200 and `/api/health/ready` 200 both directly and through the Vite proxy; CORS preflight allowed `http://localhost:5173`; after stopping PostgreSQL, readiness returned 503 with no connection details while liveness stayed 200.

**Not verified / limitations:**
- `docker-compose.yml` has **not been run** (no Docker on this machine). It still needs verifying against the official `postgres:17-alpine` image, including that the test-DB init script runs.
- Tests ran against PostgreSQL 16.2, not the intended 17.
- The UI was not visually checked in a browser at 360px width.
- `requirements.lock` was frozen on Windows (includes Windows-only `colorama`); a Linux/CI lock may need regenerating later.
- No CI pipeline yet (no hosting/GitHub decision made).
- PWA manifest/service worker not added yet (Milestone 1+ with the app shell).

**Next:** owner verifies Docker setup, approves the Milestone 0 decisions, then Milestone 1 (Foundation).

## 2026-12-03 — Milestone 0: Docker database verified
**Done:** Docker is now installed. Replaced the placeholder password in the local, gitignored `.env` and `backend/.env` with one random value. No application code changed.

**Verified (actual results):**
- `docker compose up -d --wait db` → healthy, PostgreSQL **17.12**, timezone UTC, port bound to `127.0.0.1:5432` only.
- The init script created `livoraa_os_test`.
- `scripts/check.ps1` with `TEST_DATABASE_URL` set → exit 0; backend **9 passed** (including 3 integration tests), frontend **3 passed**, production build OK.
- `dev-backend.ps1` applied migration `0001`; health and readiness returned 200 directly, and readiness returned 200 through the Vite proxy.
- With the database stopped: health 200, readiness 503. After restart: readiness 200 without restarting the API.

**Resolves** the earlier limitations "Docker Compose not run" and "tests ran against PostgreSQL 16.2".

**Still open:** UI not visually checked at 360px; Linux/CI lock file; no CI; no PWA manifest/service worker; no commits yet; Milestone 0 decisions await owner approval.

**Next:** owner approval, then Milestone 1 (Foundation).

## 2026-12-03 — Milestone 1: Foundation
**Commit:** Milestone 0 saved as `75b4726` (no `.env` files or local password included). Milestone 1 is not committed yet.

**Built:** businesses, users, four roles, property assignments, cities, properties, atomic units, sessions, sign-in throttling, forced change of temporary passwords, phone-code API boundary, append-only audit log, owner-creation command, migration `0002`, and role-specific screens (sign-in, properties/units, team, activity, account, housekeeping). Web app manifest added.

**Verified (actual results):**
- `scripts/check.ps1` with `TEST_DATABASE_URL` set: backend **70 passed**, 0 skipped; frontend **17 passed**; format, lint, type checks and build passed. A separate coverage run showed 96% of backend lines (before the final fixes).
- Isolation tests: all four roles denied access to another business by ID, list, request body and URL; unassigned properties denied; database rejects cross-business rows; full role matrix; every non-public route refuses anonymous requests.
- Fault check: 13 safety rules were broken one at a time. Tests caught 12; the two-owners race test was then made deterministic and caught the 13th.
- Bug found and fixed by tests: a NUL character in the sign-in email caused a server error.
- Headless Edge at 360px, production build + real API + test database: owner, manager, reception and housekeeping flows passed; no sideways scrolling; text inputs, dropdowns and buttons at least 48px tall.
- Migration up/down/up and model-vs-migration drift check passed.

**Limitations:**
- Phone codes have no real delivery provider and no screen. No owner two-factor sign-in.
- Cities can be added but not renamed in the app. Team name, email and phone can be edited through the API but not yet on screen.
- Sign-in throttling uses the direct network address; a reverse proxy must be configured before hosting. Old throttle and session rows are not cleaned up automatically.
- Phone installation not tested; the manifest has only an SVG icon and there is no service worker.
- Hindi text is limited to the housekeeping screen and needs a native-speaker check.
- No CI, hosting, HTTPS, backups or independent security review.

**Next:** owner review. Milestone 2 has not been started.
