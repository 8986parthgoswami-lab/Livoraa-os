# Product and Technical Decisions

## Confirmed product decisions
- Product: LIVORAA OS. Tagline: One Platform. Every Property. Complete Control.
- First pilot: Livoraa Stays; target operators initially running 1–50 properties.
- One responsive PWA; no native mobile apps in V1.
- Roles: Owner, Manager, Reception, Housekeeping.
- Atomic inventory: one booking = one room or whole apartment/suite.
- iCal in V1; direct two-way OTA APIs/channel manager later.
- WhatsApp template engine with click-to-chat fallback if API approval/cost blocks launch.
- UPI link/QR; no payment gateway in V1.
- Food menu view-only; no ordering/payment.
- Five fixed reports; no custom report builder.
- English and Hindi; no offline mode.
- ~~Configurable GST invoices; no IRN, GSTR filing or ITC in V1.~~ **Removed 2026-12-11:** no GST invoices at all (see "Milestone 4C").

## Technical direction to validate
- React + TypeScript PWA, FastAPI, PostgreSQL.
- API-first architecture; background jobs for iCal and scheduled messages.
- Every tenant-owned record has business/account ownership; property-scoped records have property ownership.
- Database-level booking overlap protection is mandatory.

## Finance safeguards
- Distinguish booking value, cash received and OTA settlement.
- Do not double-count advances and subsequent payments.
- Transfers between business accounts are neither income nor expense.
- Owner withdrawals are separate from operating expenses.
- Refunds are manual ledger entries initially.

## Hosting/cost
- Initial operating-cost target: ₹0–₹499/month where feasible for a small pilot; not guaranteed.
- Check current provider pricing, terms, data residency and backups before choosing production hosting.
- Existing domain: `livoraastays.com`; proposed app hostname: `app.livoraastays.com`.
- Do not configure DNS or deploy until owner approval.

## Open decisions
- Confirm GST rules/invoice format with CA.
- Choose WhatsApp provider after Meta verification and template/cost review.
- Confirm hosting/database/object-storage provider before production.
- Define ID document retention and obtain privacy/legal review.

## Milestone 0 technical decisions (2026-12-02, approved by owner 2026-12-03)
- **Stack confirmed for development:** React + TypeScript (Vite) PWA, FastAPI, PostgreSQL. PostgreSQL chosen over MongoDB because date-range exclusion constraints give database-enforced booking overlap protection (PRD 8.1).
- **Runtime versions:** Python 3.12 (installed; 3.13 not needed), Node.js 24 LTS, pnpm 12.19, PostgreSQL 17 (Docker `postgres:17-alpine`; major pinned, patch floats).
- **Version pinning:** exact versions in `backend/requirements.lock` (from a verified install) and `frontend/pnpm-lock.yaml` + exact `package.json` versions. Upgrades are deliberate, reviewed changes.
- **Python tooling:** standard `venv` + `pip` (no Poetry/uv installed; avoids adding global tools). Ruff (format + lint), mypy `--strict`, pytest.
- **Frontend tooling:** kept the current official Vite template choices — TypeScript 7 and oxlint — plus Prettier and Vitest/Testing Library. Tailwind not added yet; decide with the design system in Milestone 1.
- **Database access:** SQLAlchemy 2 + psycopg 3, Alembic migrations with a constraint naming convention. Every DB session runs in UTC (`timezone=UTC`).
- **`btree_gist` extension:** required for the booking overlap exclusion constraint; will be enabled by migration in Milestone 3, not Milestone 0.
- **Dev API routing:** the Vite dev server proxies `/api/*` to FastAPI, so the browser uses same-origin requests. Production topology is an open hosting decision.
- **Health checks:** `/api/health` (liveness, no DB) and `/api/health/ready` (DB reachable, 503 otherwise). Responses contain no connection details.
- **Developer scripts:** PowerShell (`scripts/*.ps1`) because the primary dev machine is Windows. Bash equivalents can be added if a Linux/macOS developer joins or CI needs them.

## Milestone 1 technical decisions (2026-12-03)
- **Tenant isolation, two layers:** every query is filtered by the signed-in user's business, and composite foreign keys that include `business_id` make the database reject cross-business links. PostgreSQL row-level security is not used; reconsider in Milestone 10.
- **Out-of-scope records return 404**, the same as records that do not exist. Missing role permission returns 403.
- **One user belongs to one business.** Email and phone are unique across the whole system.
- **No public sign-up.** The first owner is created with `python -m app.cli create-business`.
- **Sessions:** random token in an HttpOnly, SameSite=Lax cookie (Secure outside development); only its hash is stored. Ends after 72 idle hours or 14 days (configurable). Role, contact or active-status changes and password resets end the user's sessions.
- **CSRF:** changes require a custom request header as well as the SameSite cookie.
- **Passwords:** Argon2id (new dependency `argon2-cffi`, free). Owners/managers 12+ characters, staff 8+.
- **Audit log** is append-only through a database trigger. Contact details and secrets are not written to it.
- **Styling:** continued with plain CSS design tokens; Tailwind not added.

### Owner decisions on Milestone 1 (2026-12-03)
- Only owners create or delete properties and units. Managers edit operational details of existing units in their assigned properties.
- Staff passwords are acceptable for now; keep sign-in ready for phone codes later.
- Owner two-factor sign-in (optional in PRD 8.2) is not built; proposed for Milestone 10.

## Milestone 2 technical decisions (2026-12-03)
- **Delete means deactivate.** Records stay so later bookings keep their history. Owner only.
- **Owner-only fields:** property name, city, time zone, active; unit name, type, tax rate, active. Tax rate follows PRD section 4 (managers have no tax settings).
- **Manager-editable:** other property details, photos, logo, unit capacity, price, amenities, status. PRD section 4 gives managers "properties/units/rates: edit within property".
- **Money** is stored as exact decimals in rupees. "Not set" is different from zero.
- **Status** changes go through one service so later events (check-in, checkout, task done) are recorded the same way. Only manual override exists today.
- **QR token:** 192 random bits per unit, unrelated to its name or ID, shown only to owners and managers, never in lists or the log. Replacing it is owner only.
- **Photos:** stored privately and served only after access checks; re-encoded on upload, which removes GPS location. 8 MB and 20 per property or unit. Local disk for development; production storage is still an open decision.
- **New free dependencies:** `pillow` (images), `segno` (QR codes).

### Owner decisions on Milestone 2 (2026-12-03)
- **Approved:** managers may change prices and operational property details, only in their assigned properties. Every change is recorded in the activity log.
- **Approved:** only owners create or deactivate properties and units, and replace QR codes. Names, unit type and tax rate also stay owner-only.
- **Approved:** owner setup with a one-time password (`create-business --temporary-password`). Nothing is typed hidden. The password is printed once on the operator's own screen, stored only as a hash, and must be replaced at first sign-in before anything else works.

## Milestone 2 hardening decisions (2026-12-03)
- **Activity log values:** old and new values are stored, except caretaker name/phone, check-in instructions, and staff email/phone, which show "changed". Entries can never be deleted, and instructions often hold door codes. Address, map link and house rules are now stored with values. Entries made earlier keep what they recorded.
- **Names in the log** are looked up when the log is read, only within the same business. A renamed unit shows its new name.
- **Append-only** is enforced by the database trigger, and the API has no way to edit entries. The database owner account could still remove the trigger; a separate restricted account is proposed for Milestone 10.
- **Request limits:** 256 KB for normal requests, 8 MB for photos. Security headers on every API response; private data is not cached.
- **QR codes** count as ready to print only when the public address uses HTTPS.
- **Olive text** darkened for readability. A serif heading font was tried and removed: room "101" looked like "IOI".

### Owner decisions on hardening (2026-12-03)
- **Inactive units** and their photos are hidden from reception and housekeeping. Owners, and managers of the property, keep access. Only owners can deactivate or activate.
- **House rules and status notes** are logged with old and new values, who and when. Passwords, codes, phone, email and ID numbers are replaced with "[hidden]" by pattern matching (also in addresses). When only a hidden part changed, the log says "changed". Pattern matching cannot recognise everything, such as a guest's name, so the forms ask people not to type private details.

## Interface redesign decisions (2026-12-03)
- **Owner brief:** light ivory, minimal, desktop-first, same look on every screen. Frontend only; no API, database or permission change.
- **New free packages:** `lucide-react` (icons, ISC) and `@fontsource-variable/inter` (font, OFL). The font is served by the app, so no outside font service is contacted.
- **Menu shows only screens that exist.** Calendar, Bookings, Guests, Tasks, Finance, Reports and QR Portal join it in the milestones that build them (`frontend/src/app/nav.ts`).
- **No invented figures.** Overview shows a dash for check-ins, check-outs, bookings and payments. If any unit list fails to load, no totals are shown.
- **Contrast:** the palette greys `#777B73` and `#A0A39B` are too faint for small text, so small text uses `#62665E` and input edges use `#8F938B`.
- **Addresses** are kept after `#` (for example `#/properties/<id>`), with no router package. An address a role may not open shows Overview; the API still decides access.
- **Activity filters** work on loaded entries, because the API has no search. Property history is left out because the API cannot filter by property.

## Milestone 3 decisions (2026-12-03)
- **One table** (`calendar_entries`) holds bookings, blocked dates and imported events, so one PostgreSQL exclusion rule prevents overlaps on a unit. The check-out day is free. The rule needs the `btree_gist` extension, which ships with PostgreSQL.
- **Only new tables** in migration 0004. No existing table got new columns.
- **Cancelled and no-show** bookings free their dates. Closed bookings cannot be edited or reopened.
- **Roles:** reception can add bookings and change guest name, phone, guest count and notes. Dates, unit, price, source, cancel, no-show and blocks need a manager or owner. Calendar links are owner only.
- **Unit status** (such as Blocked) does not block dates; blocked dates do.
- **Deactivating** a unit or property is refused while it has bookings that have not ended.
- **Log:** guest name and phone are recorded as "changed" only. Notes and reasons pass through the private-details filter.
- **iCal import:** read about every 20 minutes while the API runs. A failed or unreadable calendar keeps the old dates. A clash is stored as a flagged double booking; it never removes the booking that came first. Repeating events are refused. Links must be public HTTPS; private network addresses are refused. Links are never shown again or logged.
- **iCal export:** dates only, and only LIVORAA's own bookings and blocks. Airbnb and Booking.com should therefore also be linked to each other directly.
- **Later:** check-in and check-out (Milestone 4), payments (Milestone 5).

## Milestone 4A decisions (2026-12-10)
- **Scope:** owner asked for Milestone 4A only; vouchers not started. Payments, expenses and vouchers stay out of Quick Actions until built (no placeholders).
- **Phone navigation:** below 900 px a bottom tab bar (Home, Calendar, +, Bookings, More) replaces the old menu button; More opens the existing menu. Tasks joins when built.
- **One booking form for new bookings:** Quick Add Booking is used from the + tab, Overview, Bookings and Calendar (including tapping a free day). The older form remains for editing a booking and for turning an outside calendar event into a booking.
- **Quick Add Booking:** check-in Today/Tomorrow/Other date plus a nights counter; units shown as chips, booked ones disabled; total prefilled as usual price × nights and never replaced once typed; guest count (default 2, at most the unit's capacity) and notes folded under More details. The database still decides overlaps.
- **Remembered choices** (property, unit, source) are kept in the browser on this device, per person. Never guest details or money. Lost if storage is cleared; that only removes defaults.
- **Service worker** keeps the app's own built files for speed. It never stores API answers; offline mode remains excluded. Pages load from the network first, so a new version shows at once.
- **New free tool:** `@playwright/test` 1.65.1 (Apache-2.0, dev only). Chromium tests use the installed Edge; WebKit was downloaded once (Microsoft CDN).
- **Known limit:** on phones the 7-day calendar grid (PRD 3.3) has day cells 38–47 points wide (48 tall), below the 48-point target. Kept for the PRD's 7-day view; the date can be changed in the booking form.
- **Voucher template:** received as `docs/refrence/livoraa-voucher-template.webp.jpeg` (folder misspelled, JPEG despite the name). Owner confirmed (2026-12-10) the guest name on it is fictional sample content. Still kept out of the 4A commit: it is not part of 4A, and its photo and logo are not yet approved as project assets. To be renamed and reviewed in 4C.
- **iPhone testing over plain home Wi-Fi** (no HTTPS) is the first step; HTTPS and certificates are not set up until the owner asks.

## Milestone 4B decisions (2026-12-10)
- **Approved by the owner:** Quick Record Payment, Quick Add Expense, booking balances and Overview money. No vouchers (4C). No cleaning or housekeeping workflows. Live database not updated until the owner has seen the results.
- **Who may do what (PRD section 4 table):** record guest payments: owner, manager, reception. Channel payouts, commissions and voiding: owner and manager. Expenses: owner and manager. Money screen, Overview money, commission and net figures: owner and manager (assigned properties). Reception sees a booking's amount, received and balance, never commission or net. Housekeeping: nothing. Enforced by the API; every role is tested on every route.
- **Three kinds of booking money, one table (`payments`):** *guest* (paid by the guest to the business), *channel* (paid by Airbnb, MakeMyTrip or an agent, with the commission it kept back on the same row as `deducted`), *commission* (paid by the business to an agent or channel separately).
- **Figures kept apart (app/services/money.py, one definition for every screen):** booking amount = the booking's total; gross received = guest + channel + kept-back commission; balance = booking amount − gross received; commission = kept back + paid separately; net = gross received − commission. "Money in today" on Overview counts only money that actually arrived (guest + channel).
- **No duplicates:** each form sends a random key; the same key twice saves once (database unique key). A payment or expense equal to an earlier one (same booking or property, kind, amount and day) needs an explicit "Yes, record it". Guest payments and payouts cannot exceed the balance; commission cannot exceed the booking amount. Two people paying the last of a balance at once: the booking is locked, one succeeds.
- **Never edited or deleted:** mistakes are voided (who, when, reason, all required by the database) and stay listed, crossed out. Every add and void is in the activity log and in the booking's history.
- **Dates:** a payment's date is the day the money moved (property's own date, not in the future, at most a year back); the entry time is kept apart. Expense categories: Cleaning, Laundry, Utilities, Repairs, Supplies, Staff, Other (proposal D6 without Commission, which lives on bookings). "Cleaning" is only a spending category, not a workflow.
- **Not in 4B:** receipts and invoices (PDF), refunds, bill photos, profit reports, OTA payout expectations (FR-F9) — Milestone 5. Bill photos were in the proposal for 4B and are moved, to keep private file storage out of this milestone.
- **Migration 0005** is additive: two new tables and one extra unique key on bookings. Its downgrade deletes payments and expenses and is for development only.

## Past stays entered late (owner decision 2026-12-10)
- Stays may be entered up to **two years back** (was one) and two years ahead. Overlap protection is unchanged, in the past too.
- The booking form has separate **Check-in** and **Check-out** date fields, always filled in (an empty date field looks broken on iPhone Safari). The nights counter remains as a shortcut that moves check-out.
- A confirmed stay whose check-out day has passed is a **past stay**: listed under Completed, not Upcoming. A stay leaving today is still today's departure.
- A booking entered after its check-in day is labelled **"Past stay — entered late"** (or "Entered after arrival" if the guest was still there). The time of entry is the booking's `created_at`, shown as "Entered" and logged (`entered_late` in the activity log), apart from the stay dates and payment dates. No database change was needed.
- **Cause of the reported problem:** not reproduced. Nothing in the code blocked recent past dates; on iPhone the most likely cause was the empty "Other date" field, which Safari can draw blank or squashed. Both date fields are now always filled and styled for Safari. Check-ins more than a year back were refused by the server; now two years.

## UX simplification direction (owner, 2026-12-11)
Approved: `docs/PROPOSAL_UX_SIMPLIFICATION.md` section 11. Order Phase 0 (finish 4B) → U1 Home and navigation → U2 booking form with amount received, availability from bookings → U3 voucher (ReportLab) → U4 Guests. **PRD change:** housekeeping and cleaning workflows (PRD Milestone 6 cleaning tasks, Tasks tab) are out of scope; the role, permissions and stored unit statuses are kept but hidden. Availability comes only from confirmed bookings and blocked dates. Voucher "Amount paid" includes OTA-collected money; OTA settlement and commission stay separate from the guest balance. Dates stay at ±2 years. Migrations additive only; none on live without plan, verified backup and explicit approval.

## Milestone 4C decisions — booking vouchers (owner, 2026-12-11)
- **PRD change: GST invoices are out of scope entirely** (PRD FR-F4 invoice part, FR-F5, FR-F6). No GST registration settings, invoice numbering, tax calculation, invoice tables, migrations or workflows. The earlier invoice questions (I-D1 to I-D6 in `PROPOSAL_UX_SIMPLIFICATION.md` §13) are closed.
- **Scope (Step 1 only):** voucher PDF; Preview, Download PDF and Share; Documents section on each booking; searchable Vouchers list in Money; business brand and contact details in Settings.
- **Made fresh every time, never stored.** No document table, no files, no versions; the voucher always shows the booking as it is now. Each generation is logged (`voucher.generated`, booking reference only) and shows in the booking's history.
- **Migration 0006 (additive):** six optional columns on `businesses` (contact phone, email, website, Instagram, tagline, locations line). Needed because the owner edits them in the app. No suite-category column: the voucher shows the unit type ("Room", "Apartment / suite") and the property name, never the internal unit name or number.
- **Printed:** brand (property logo if uploaded, otherwise the business name in serif capitals), tagline, booking reference, issue date (property's own date), guest name, number of guests, check-in/out with property times, stay (unit type · property), nights, total ("To be confirmed" if not set), amount paid (gross received, including OTA-collected money, U-D5), remaining (shown as ₹0 if overpaid), status, address, map link (clickable), times, caretaker, house rules, business contact details and locations line.
- **Never printed:** guest phone, internal notes, commissions and channel names, the unit's internal name, and **check-in instructions** (they can hold door codes or Wi-Fi passwords, and a voucher is shared days before arrival; PRD 5.1 sends them at check-in). The owner can ask for them to be added.
- **Never invented:** an empty detail is left off. No example phone, address or link is ever filled in. "Including taxes" wording from the template is not used.
- **Who:** anyone who may open the booking (owner, manager, reception for assigned properties). Housekeeping 403; other businesses and unassigned properties 404; signed out 401. Business details: owner only.
- **No voucher** for cancelled or no-show bookings (409 with a plain message); blocks and outside-calendar events have none (404).
- **Delivery:** the PDF is fetched when the voucher sheet opens, so Share can open the iPhone share sheet straight from the tap. Share appears only where the browser can share files (phones over HTTPS); elsewhere **Open PDF** opens the browser's own PDF viewer (which has share and print). **Download PDF** always. Where PDFs cannot be shown inside a page (Android Chrome), the sheet says so instead of a blank preview. `Cache-Control: no-store`; no public link.
- **New free tools:** `reportlab` 5.1.3 (BSD; approved U-D6), `pypdf` 7.3.1 (BSD, tests only), `types-reportlab` (Apache-2.0, type checks only). Fonts: Inter and Cormorant Garamond (SIL OFL 1.1, from the Google Fonts repository), cut to fixed weights so ReportLab can embed them; licences beside them in `backend/app/assets/fonts/`.
- **Known limits:** Devanagari (Hindi) guest names print as empty boxes (the fonts have no Devanagari); the voucher is English only, as proposed. The template's bedroom photograph and drawn logo are not used: no separate approved files exist.
- **Restructuring proposal** (owned / part-owned / resale units, suppliers, profitability) requested the same day: inspection started, proposal not yet written; paused by the owner's instruction to build the voucher first.
