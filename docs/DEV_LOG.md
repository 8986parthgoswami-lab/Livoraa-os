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

## 2026-12-03 — Milestone 2: Properties and units
**Commit:** Milestone 1 saved as `dcb4380`, Milestone 2 as `9d1d8c2`.

**Built:** property details, logo and photos; unit type, capacity, price, tax rate, amenities, photos; five statuses with manual override; unique QR code per unit with printing and replacement; city renaming; properties grouped by city; property switcher; migration `0003`.

**Verified (actual results):**
- `scripts/check.ps1` with `TEST_DATABASE_URL` set: backend **141 passed**, 0 skipped; frontend **23 passed**; format, lint, type checks and build passed. Backend line coverage 97% on an earlier run.
- Isolation: all four roles blocked from another business's units, statuses, QR codes and photos; staff blocked from unassigned properties; mixed-ID attempts blocked; database rejects mismatched photos.
- Fault check: 15 access and safety rules broken one at a time; tests caught all 15.
- Headless Edge at 360px, production build + real API + test database: owner, manager and reception flows passed; no sideways scrolling; controls at least 48px tall; QR code scanned from the screen; QR prints on one page.
- Migration tested up/down/up and on a database already holding units.
- Local `livoraa_os` database backed up, then upgraded to `0003`; row counts unchanged.

**Bugs found and fixed:** migration order; repeated amenities changed order; `HTTPS://` map links would crash; letters in guest count cleared it; QR code printed three pages; the two-owners test depended on timing.

**Sign-in report from owner:** "Incorrect sign-in details" because no owner account existed (0 users, 0 businesses). Frontend, backend and CLI use the same database. Owner was given the `create-business` command.

**Limitations:** message templates are Milestone 7; the guest page behind QR codes is Milestone 8 (codes open a "coming soon" page); per-property QR not built; status is manual until check-in/out and tasks exist; production photo storage not chosen; photos are not resized into thumbnails; team name/email/phone still not editable on screen; QR codes must not be printed until the real web address is set.

**Next:** owner review. Milestone 3 has not been started.

## 2026-12-03 — Owner setup fix and manager approval
**Problem:** owner setup failed twice with "Passwords do not match" because the password is typed hidden. The exact cause was not confirmed. Nothing was saved by those attempts.

**Built:** `create-business --temporary-password` (see DECISIONS). Two tests: the temporary password must be replaced and then stops working; a mismatch saves nothing and prints no password.

**Verified:** owner account exists; sign-in and password change recorded; two cities and three properties created by the owner, each with a log entry. Owner and manager permissions checked on the test database: 54 actions gave the expected result and each of 37 allowed changes added exactly one log entry.

**Approved by owner:** manager price and operational edits (see DECISIONS).

## 2026-12-03 — Milestone 2 audit and hardening
**Commits:** `52301e8` setup fix; `a9e737f` activity values; the hardening and documentation commits follow them in `git log`.

**Activity log:** shows who, role, when, which property/unit, old and new values. Secrets are blocked by field name as a last defence.

**Confirmed problems fixed (each has a test):**
- Very large requests were read before sign-in.
- No security headers; private API responses could be cached.
- Database errors could write personal data into the server log.
- Invisible or text-reversing characters in names; `true` accepted as guest count; map links that hide their real site.
- Saving a unit could undo a price someone else had just changed.
- One tap deactivated a property, unit or person, or reset a password; now two taps.
- Team name, phone and email could not be edited on screen.
- Replacing a logo and deleting a unit photo were logged without enough detail.
- API docs were open in staging; QR codes over plain HTTP were marked ready to print.
- Olive text contrast 4.39:1, now 5.27:1.

**Verified:** `check.ps1` with the test database: backend **183 passed**, frontend **36 passed**, 0 failed, 0 skipped; format, lint, types, build passed. Coverage 98% backend lines. All 22 business routes tested for all four roles, against another business, and against unassigned properties. 19 rules broken on purpose, all caught. Edge at 360px passed. `pip-audit`: no known vulnerabilities. Git history: no secrets found by pattern scan or local password search.

**Intermittent failures seen and explained:** a test looked for "4471", which appeared inside a random ID (test fixed); the test QR scanner missed 1 of 60 valid codes (second scanner read 60 of 60).

**Not run:** `pnpm audit` (would send project details to an outside service); real phones; Safari/Firefox; backup restore; load tests; outside penetration test.

**Real data:** read-only checks only. Local database still had 2 cities, 3 properties, 0 units, 0 photos, 1 user and 10 log entries.

**Remaining:** owner manual checks; owner decisions in DECISIONS.md; production photo storage, hosting and database account; staff codes; owner two-factor sign-in; cities cannot be deleted; thumbnails. Milestone 3 has not been started.

## 2026-12-03 — Inactive units and free text in the log
**Built:** owner decisions on inactive units and log text (see DECISIONS). No migration.

**Verified:** `check.ps1` with the test database: backend **207 passed**, frontend **36 passed**, 0 failed, 0 skipped; format, lint, types and build passed. 7 new rules broken on purpose, all caught. Edge at 360px: manager saw an inactive unit, reception did not.

**Manual test check (read-only, local database):** none of the 12 steps is recorded. No test property, unit or manager, no new sign-in, and no log entry after number 10.

**Limitation:** hiding private text uses patterns. It can miss unusual wording and guest names, and can hide harmless text such as a dress code.

## 2026-12-03 — Interface redesign (frontend only)
**Built:** design tokens and shared components (`frontend/src/ui`); sidebar, top bar, phone drawer (`frontend/src/app`); new Overview and Units screens; redesigned sign-in, Properties, property, unit, Team, Activity, Settings, forced-password, housekeeping and guest-notice screens. No backend, database, permission or migration change.

**Before:** one narrow column, four tabs, no addresses (refresh lost the place), forms always open, no search.

**Verified:** `check.ps1` with the test database: backend **207 passed**, frontend **49 passed**, 0 failed, 0 skipped; format, lint, types and production build passed. Headless Edge, production build, real API, test database: 360, 390, 430, 768, 1024, 1440 and 1920 px; no sideways scrolling, controls at least 48px at 900px and below, text contrast, no outside requests, QR code scanned and printed on one page, all four roles. 8 rules broken on purpose: 6 caught, 1 real test gap (test added), 1 made no visible difference.

**Existing tests:** steps were updated for the new screens (links instead of buttons, dialogs instead of "tap again"). No check on permissions or on what is sent to the API was removed. The audit suspected that the property form could undo another person’s edit; no way to make that happen was found.

**Found and fixed:** closing a dialog lost keyboard focus; phone menu button showed on desktop; uneven figures; cover photo size; words split inside tables at 768px.

**Not run:** real phones, Safari, Firefox, screen-reader software, many properties at once.

**Limitations:** units load with one request per property; photos have no thumbnails; activity filters cover loaded entries; unsaved form text is lost if the page is left.

**Next:** owner review and the 12 manual steps. Milestone 3 has not been started.

## 2026-12-03 — Interface polish (frontend only)
**Built:** clearer active sidebar item (tint, forest bar, heavier icon and text); compact occupancy card and empty state; larger figures, with cards that have no data yet made quieter; property selector rebuilt as an in-app list with a tick, inactive label and arrow keys. No backend, database, permission or data change. Dropping the browser's own selector also drops its type-to-find.

**Verified:** backend **207 passed**, frontend **50 passed** (1 new), 0 failed, 0 skipped; format, lint, types and build passed. Headless Edge, production build, real API, test database: 360, 390, 430, 768, 1024, 1440 and 1920 px, 0 problems. Selector also checked at 1440, 1024, 768 and 360 px.

**Not run:** real phones, Safari, Firefox, screen-reader software.

**Next:** owner review. Milestone 3 has not been started.

## 2026-12-03 — Property edit form (frontend only)
**Built:** 680px window, at most 800px tall, with fixed header and buttons; six labelled sections; separate danger zone (owner only) whose confirmation warns about unsaved changes; full screen on phones, upright or sideways; Indian phone check for a changed caretaker phone. Same fields, labels and API calls. No backend change.

**Phone rule:** 10-digit mobile starting 6–9 (optional 0 or +91), or a landline with +91. Screen check only: the API still accepts other countries' numbers. A number already saved is not re-checked unless changed.

**Found and fixed:** on a phone, an error under a field could stay hidden behind the buttons.

**Verified:** backend **207 passed**, frontend **64 passed** (14 new), 0 failed, 0 skipped; format, lint, types and build passed. Headless Edge, production build, real API, test database: 360 to 1920 px, 0 problems; form also measured at 1440x900, 1024x768, 768x800, 360x740 and 740x360.

**Not run:** real phones (including the on-screen keyboard), Safari, Firefox, screen-reader software.

**Next:** owner review. Milestone 3 has not been started.

## 2026-12-03 — Milestone 2 acceptance test (run by Claude on a copy)
**Why a copy:** the owner reported the 12 steps done, but a read-only check found no test property, unit or manager in the real database. The owner then chose to have them run on a copy.

**Result:** all 12 steps passed in headless Edge with the production build. Log shows the manager's price change 1200 → 1300. 11 direct API calls by the manager were refused (404 for an unassigned property, 403 for owner-only actions). The deactivated manager was signed out and could not sign in. Real records in the copy did not change. The real database was identical before and after (same checksum). The copy was deleted.

**Script mistakes, not app faults:** the first run stopped at step 12 and its API checks were invalid (wrong button name and missing header). Both fixed; the full test was rerun on a fresh copy.

**Not done:** the owner's own hands-on test. Files and photos were not copied. The owner confirmed today's changes to real properties and units are correct.

**Next:** owner decision on Milestone 3, which has not been started.

## 2026-12-03 — Milestone 3: bookings and calendar
**Scope:** create, edit, cancel and no-show; sources; history; calendar; date blocks; availability; database overlap protection; back-to-back stays; iCal import and export; conflict alerts. **Acceptance:** concurrent tests cannot create overlapping reservations.

**Built:** migration 0004, 20 signed-in API routes and one public calendar feed, background calendar reading, Calendar and Bookings screens, booking page with history, Calendar links on the unit page, real booking figures on Overview.

**Verified:**
- `scripts/check.ps1`: backend **304 passed** (97 new), frontend **76 passed** (12 new), 0 failed, 0 skipped. Format, lint, types and build passed.
- Acceptance: 12 simultaneous requests for the same dates, three rounds, exactly one winner each. 8 people mixing bookings, moves, blocks and cancels on two units: no overlap, no server error. 12 direct database writers that skip the app's checks: one winner.
- Headless Edge on a copy of the real database (copy deleted): booking, refused overlap, back-to-back, block, edit, move, cancel, search, calendar links. No sideways scrolling at 360 px.
- A live read of one public Google holiday calendar worked; `https://localhost` was refused.
- Real database: backed up, backup restored and compared equal, then upgraded to 0004. All existing records identical before and after.

**Mistakes made and fixed:** commit `3881d10` held a test file that could not load (a stray null character); fixed in the next commit. A new activity label clashed with a status-change field; an existing test caught it. The first browser run picked a property without units (script mistake).

**Not verified:** a real Airbnb or Booking.com link; export read by another site (needs a public HTTPS address); real phones, Safari, Firefox, screen readers. Deadlock and overlap tests ran on one computer.

**Limits:** iCal is not instant, so a double sale between two reads is flagged, not prevented. An event that Airbnb lists under "Airbnb (Not available)" is skipped only when LIVORAA already holds every night of it.

**Next:** owner review. Milestone 4 has not been started.

## 2026-12-10 — Proposal: mobile, vouchers, 2–3 minute operations
**Written:** `docs/PROPOSAL_MOBILE_VOUCHERS_QUICK_OPS.md` (inspection, design, data changes, milestone order 4A–4D, tests, owner decisions D1–D8). No code changed.
**Found:** the only voucher file on the computer was a Goibibo host voucher with a real guest's details; not used as a template and not copied into the project. The owner then supplied the Livoraa template (`docs/refrence/`, see DECISIONS).

## 2026-12-10 — Milestone 4A: mobile shell, PWA and Quick Add Booking
**Scope:** owner asked for 4A only; vouchers not started. **Acceptance:** booking in ≤ 8 taps at 360–440 px, no sideways scrolling, installable on iPhone.

**Built (frontend only, no API, database or permission change):** bottom tab bar below 900 px; Quick Actions sheet and Overview row (Add booking, Block dates); one-screen Quick Add Booking with chips, nights counter, free-unit check, price prefill, remembered choices and a success screen; screens refresh after a save without reloading; PNG app icons, iPhone tags, manifest, service worker (app files only); Settings › Install on this phone; optional HTTPS dev server; Playwright browser tests (`scripts/e2e.ps1`, seed `backend/tests/e2e_seed.py`, test database only).

**Verified:**
- `scripts/check.ps1` with the test database: backend **304 passed**, frontend **86 passed** (10 new, 3 updated for the new form and tab bar), 0 failed; format, lint, types, build passed.
- `scripts/e2e.ps1`: **93 passed, 9 skipped, 0 failed** at 375×667, 402×874, 440×956 (WebKit), 360×800 (Edge, mobile), 768×1024 (WebKit) and 1440×900 (Edge). Skipped by design: service-worker check in WebKit (4), slow-4G timing except on small Android (5).
- Taps (not counting typing): first booking 7 on phones and iPad, 6 on desktop; second booking with remembered property 6 (desktop 5); reception with one property 5 (desktop 4). Script time 0.8–1.6 s, which is machine speed, not human time.
- Overview with figures on simulated slow 4G (1.6 Mbit/s, 150 ms), cold cache: 1.4 s (target < 3 s).
- The server refused a second booking of the same unit and night (409).
- One rule broken on purpose: chips at 40 px were caught (16 targets reported).
- HTTPS dev mode served the app over HTTPS with a throwaway certificate (deleted).

**Mistakes made and fixed:** several test-script errors on the first runs (wrong labels, a clash test that only sent an empty form, remembered choices tested across separate browser sessions, a regular expression that lost its backslash). A no-op assertion was written and removed before the final runs. `tsconfig.node.json` briefly had Windows line endings after a restore.

**Not verified:** a real iPhone or Android phone, Safari itself, the on-screen keyboard over the Save bar, installing to the Home Screen, screen readers. Owner checklist: `docs/MANUAL_CHECKS_4A.md`.

**Limits:** calendar day cells on phones are 38–47 points wide (target 48); remembered choices are per device; the service worker does not run under Playwright's WebKit on Windows; no update banner (a new version shows on the next launch).

**Next:** owner review and iPhone checklist; decisions on 4B–4D (proposal section 9). Voucher template not committed pending confirmation that the guest name on it is fictional.

## 2026-12-10 — Milestone 4A committed; owner's iPhone check
**Commit:** `fccacf5` (55 files). Excluded: `docs/refrence/` (voucher reference; its sample guest name is fictional per the owner, but its photo and logo are not yet approved assets). Staged content scanned: no secrets, `.env` files, test logins, certificates or real guest data. Before committing: backend **304 passed**, frontend **86 passed**, 0 skipped.

**Physical iPhone test (owner, iPhone 17 Pro Max, home Wi-Fi, plain HTTP):** all applicable checks in `docs/MANUAL_CHECKS_4A.md` passed, including booking and mobile navigation. **Outstanding:** HTTPS-dependent steps 2, 3 and 14; no certificate installed. **Unavailable:** booking times (steps 9 and 10), so the 45-second target is unconfirmed; the device's reported screen size was not recorded.

**Next:** Milestone 4B not started; waits for explicit owner approval.

## 2026-12-10/11 — Milestone 4B: payments, expenses, today's money; past stays entered late
**Scope:** owner approved 4B only (requirements 1–10); vouchers (4C) not started; no housekeeping workflows. Mid-milestone the owner reported past check-in dates could not be chosen and decided: two years back, separate Check-in and Check-out fields, "Past stay — entered late", kept out of Upcoming, entry time recorded apart.

**Before any database change:** `scripts/backup-db.ps1` (new) made `backups/livoraa_os-20261210-150233.dump` and proved it restores (row counts match per table). `backups/` is Git-ignored.

**Built:** migration 0005 (payments, expenses; additive); money rules in `app/services/money.py`; API `app/api/finance.py` (8 routes); booking list/detail carry received and balance; Balance due tab; past-stay rules (`end_date` before the property's today = past; two-year window); Quick Record Payment, Quick Add Expense, booking Money card with void, Money screen, Overview money cards; date fields styled for iPhone Safari. Decisions: DECISIONS.md "Milestone 4B" and "Past stays entered late".

**Verified (test database only):**
- Backend: ruff, format and mypy clean; pytest **347 passed, 0 failed, 0 skipped** (new: `test_money.py`, `test_past_stays.py`; every role on every money route in `test_security.py`). Migration up/down/up and `alembic check` clean on the test database.
- Frontend: format, oxlint, tsc, build passed; vitest **98 passed, 0 failed** (new `money.test.tsx`; quick tests updated for the date fields).
- Browser (`scripts/e2e.ps1`, run one screen size at a time because full runs were stopped twice by Claude Code for low PC memory): **165 passed, 9 skipped, 0 failed** of 174. Skips are the existing by-design ones (service worker under WebKit ×4; slow-4G timing except small Android ×5).
- Taps (typing not counted), phones and iPad / desktop: record payment of the full balance **4 / 3** (target ≤ 4); add expense with property remembered **5 / 4** (target ≤ 5), first time 6 / 5; past stay with both dates chosen 8 / 7.
- Duplicate payment needs "Yes, record it"; voiding takes it out of the Money screen and Overview totals — passed at all six sizes. Reception: guest payments only, no expenses, Money screen or commission; `/api/money/today` returns 403.

**Mistakes made and fixed:** migration created a foreign key before its unique key, then its downgrade dropped them in the wrong order; a helper summed commission into gross (replaced before release); amounts returned as "750" not "750.00"; a crash editing a booking without a check-in in the request; Upcoming and Completed disagreed with the Overview count for stays leaving today; a browser test left the payment form open. **Real bug found by the browser tests:** large amounts (₹12,34,567.00) on Overview widened the page on a 360 px phone, which zoomed out and made the + button untappable; figures now shrink and wrap, with a layout test.

**Not verified:** the iPhone's own date picker (Playwright WebKit on Windows has none) and all money flows on a real phone — owner checklist `docs/MANUAL_CHECKS_4B.md`. Migration 0005 **not applied to the live database.** The live database gained owner entries (2 calendar entries, 8 activity rows) after the backup, so a fresh backup is needed before applying it.

**Not built (later milestones):** receipts/invoices, refunds, bill photos, profit reports, OTA payout expectations.

**Next:** owner review; on approval, fresh backup then `alembic upgrade head` on the live database. 4C not started.

## 2026-12-11 — Milestone 4C (Step 1): booking vouchers; GST invoices removed from scope
**Scope:** owner asked for vouchers, then (same day) removed GST invoices from the product entirely and asked for Step 1 only: voucher PDF, preview/download/share, Documents section on bookings, searchable vouchers in Money, business brand and contact settings. No invoice code, tables or migrations. The owner's larger restructuring request (owned / part-owned / resale units) was inspected but the proposal is not written yet; it waits.

**Found before building:** no voucher, invoice or PDF code existed (nothing hidden or broken). Business details could not be stored (only a name). Read-only look at the live database: it is already at migration **0005** (this log said 0005 was not applied; a second backup `backups/livoraa_os-20261210-191235.dump` exists, so it was applied after the last entry, outside this log). Live: one business, properties "Avinash one" (units 1010, 504, 604, 802, 906), "Livoraa Stays Ujjain- flagship" (no units), "Livoraa Stays-3 BHk" (inactive); 3 calendar entries, 0 payments, 0 expenses. Nothing was changed.

**Built:**
- Backend: `app/services/voucher.py` (data from the booking now, ReportLab drawing, Indian ₹ grouping), `GET /api/bookings/{id}/voucher.pdf` (`app/api/documents.py`; `?download=true` for attachment; `no-store`; logged as `voucher.generated`), `GET/PATCH /api/business` (`app/api/business.py`, owner only, logged), booking list `tab=vouchers` with `checkin_from`/`checkin_to`, capability `business.manage`, migration **0006** (six optional columns on `businesses`). Fonts in `app/assets/fonts/` (Inter, Cormorant Garamond; OFL).
- Frontend: Documents section on the booking page; voucher sheet (`features/documents/`) with preview, Download PDF, Share (system share sheet) or Open PDF where sharing is unavailable; Money › Vouchers tab with search, property and check-in date filters; Settings › Business details (owner); activity labels.
- Decisions: DECISIONS.md "Milestone 4C". Owner's phone checklist: `docs/MANUAL_CHECKS_4C.md`.

**Verified (test database only):**
- Backend: ruff, format, mypy clean; pytest **381 passed, 0 failed, 0 skipped** (new `tests/integration/test_vouchers.py` 25 tests, `tests/test_voucher_format.py` 9; new routes added to the every-role / other-business / unassigned-property matrix). Migration up/down/up and `alembic check` clean (`test_database.py`, head now 0006).
- PDF checks: real PDF (`%PDF-`), one page, text extracted with pypdf shows guest, reference, guests, nights, ₹ amounts, status, address, caretaker, house rules and contact details; map link is a clickable link; updates after an edit and a payment; missing details left off ("To be confirmed" for no amount); unit name, guest phone, notes, check-in instructions, channel and commission never printed; logo printed when uploaded, business name when not; 120-character and Hindi names do not break it; cancelled and no-show → 409; blocks → 404; housekeeping 403; other business 404; signed out 401.
- Frontend: format, oxlint, tsc, build passed; vitest **109 passed, 0 failed** (new `documents.test.tsx` 11: preview, download name, share sheet with a PDF file, fallback download when refused, closing the sheet, Open PDF without sharing, Android message, error and retry, cancelled booking, Money search and dates, Business details save and hidden for reception).
- Browser (`scripts/e2e.ps1`, voucher + layout files, one size at a time): android-small (Edge 360 px), iphone-17 (WebKit 402 px), desktop (Edge 1440 px) **48 passed, 0 failed**. The real PDF downloaded through the app at each size; no sideways scrolling; touch targets ≥ 48 on phones.

**Mistakes made and fixed:** letter spacing leaked from spaced labels into later text in the PDF (the PDF text state carries over); the serif's old-style numerals made "1:00" read as "i:oo" (values now in Inter); test dates assumed "today" while the helper counts from 30 days ahead; hard-coded migration head in `test_database.py`; the shared file's type came from the downloaded data instead of the server's header.

**Not verified:** a real iPhone (Safari's PDF viewer, Files, the share sheet, WhatsApp receiving the file), the installed Home Screen app, Android Chrome on a phone, and the actual Share button (the system share sheet is outside the page, so tests stub it). Owner checklist `docs/MANUAL_CHECKS_4C.md`. **Migration 0006 not applied to the live database.**

**Limits:** Hindi characters print as boxes (fonts have no Devanagari); the template's photo and drawn logo are not used (no approved files); on plain HTTP the iPhone gets Open PDF instead of Share.

**Next:** owner review. To use vouchers on the live app: fresh backup, then migration 0006 (needs explicit approval). Then the restructuring proposal.

## 2026-12-11 — Fix: every signed-in screen failed on the live database (4C regression)
**Symptom:** localhost:5173 showed "Something went wrong" while System Status said API and database were healthy; then the voucher sheet showed the same message.
**Root cause:** the 4C `Business` model maps six contact columns that only migration 0006 creates. The running dev server (auto-reload) used that code against the live database, still at 0005. Every signed-in request loads the business while checking the session (`app/api/deps.py`), so all of them failed with `UndefinedColumn businesses.contact_phone` (500); the health check does not load it. Reproduced without signing in: a made-up session cookie got 500 instead of 401.
**Fix:** the six columns are deferred (`app/models/entities.py`): loaded only when the voucher or Business details use them. Sign-in and all other screens no longer depend on migration 0006. New test `tests/test_business_model.py`. After the fix the same request gets 401; read-only check on live confirmed the session query works.
**Still failing until migration 0006 is applied (owner approval pending):** the voucher (LV-1003 reproduced read-only: `voucher.py:131`, same missing column) and Settings › Business details. Not hidden or faked.
**Checks:** ruff, format, mypy clean; backend **382 passed** (test database); frontend **109 passed**; production build OK. Live database: read-only queries only, still at 0005, no record changed.

## 2026-12-11 — Commits and checks before migration 0006 (owner request)
**Commits:** `de7f0b7` Milestone 4B (built in a separate checkout without any 4C code and verified alone: ruff, format, mypy clean; backend 347 passed; frontend 98 passed; tsc, oxlint, build OK). `14c3785` proposal docs and mockups. Then Milestone 4C (this entry's commit). `docs/refrence/` stays out of Git through `.git/info/exclude` (local only; the file is kept).
**Backup:** `backups/livoraa_os-20261211-082301.dump` (60.4 KB) by `scripts/backup-db.ps1`: restored into a temporary database, row counts equal in all 18 tables. Independent check: restored again into a scratch database; a content checksum of every table identical to live; restored version 0005; scratch database removed.
**Migration 0006 rehearsed on a scratch copy of that backup:** SQL is six `ALTER TABLE businesses ADD COLUMN … VARCHAR(n)` (nullable) and the version stamp; no UPDATE, DELETE or DROP. After it, only `businesses` (six new empty columns; id, name, is_active, created_at identical) and `alembic_version` differ; the other 16 tables byte-identical to live. Scratch copy removed. **Live database not changed: still 0005.** Applying 0006 to live awaits the owner's approval.

## 2026-12-11 — Migration 0006 applied to the live database (owner approval)
**Before:** live database confirmed as `livoraa_os` at 0005; content checksum of all 18 tables taken. Fresh backup `backups/livoraa_os-20261211-093615.dump` (60.5 KB): the script's restore check matched row counts in all 18 tables; restored again into a temporary database, every table's content identical to live, restored version 0005; temporary database removed. Live unchanged between snapshot and migration.
**Applied:** `0006` only (explicit target; the script refused to run unless the database was `livoraa_os` at 0005 and the only step was 0006). Version now **0006**.
**After:** only `businesses` (six new nullable columns, all empty; id, name, is_active, created_at identical to the backup) and `alembic_version` changed. Bookings, payments, expenses, users, properties, units, activity log and the other tables byte-identical.
**App checks on live** (real routes, in one transaction rolled back at the end; live verified byte-identical afterwards): sign-in route refuses a wrong password (401); session restore 200 (owner); LV-1003 details 200 (cancelled at 14:00 IST by the owner in the app, so its voucher correctly answers 409 with the plain message); Settings › Business details 200; a temporary booking's voucher: 200 `application/pdf`, one page, `no-store`, inline and download names `Livoraa-Stays-voucher-LV-1004.pdf`, opens and shows the booking; signed out 401. Not checked: the owner's own sign-in with the real password, saving Business details, and Chrome/iPhone by hand (browser extension not connected).
**Backups kept:** all three files in `backups/`.
