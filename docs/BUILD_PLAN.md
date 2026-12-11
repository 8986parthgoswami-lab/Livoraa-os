# LIVORAA OS — Build Plan

This plan sequences the approved V1 PRD into testable milestones. It does not authorize features excluded from V1.

## 0 — Repository and environment
Inspect machine/repository; confirm Git, Docker, Node.js and Python; choose pinned compatible versions; create repository structure, env examples, local Docker Compose, health checks, formatting, linting, type checks, migrations and tests.
**Acceptance:** clean setup starts database and frontend/backend health checks using documented commands.

## 1 — Foundation
Business/tenant model, authentication, session lifecycle, Owner/Manager/Reception/Housekeeping roles, property assignment, server-side property scoping, cities, properties, atomic units and audit-log foundation.
**Acceptance:** tests prove cross-tenant and unauthorized property access is denied.

## 2 — Properties and units
Property profile, caretaker, address, check-in/out, house rules, branding, atomic room/apartment/suite units, rates, capacity, amenities, photos, status and unique unguessable QR token.

**Status:** built and hardened; owner manual checks pending. Message templates (PRD FR-P2) come in Milestone 7.

## 3 — Bookings and calendar
Create/edit/cancel, source tracking, history, master calendar, date blocking, availability, database-enforced same-unit overlap protection, back-to-back stays, iCal import/export and conflict alerts.
**Acceptance:** concurrent booking tests cannot create overlapping reservations.

**Status:** built and tested; owner review pending. Real Airbnb/Booking.com links not yet tried.

## 4A — Mobile shell, PWA and Quick Add Booking (added 2026-12-10)
From the owner's additional requirements (mobile, vouchers, 2–3 minute daily operations); see
`docs/PROPOSAL_MOBILE_VOUCHERS_QUICK_OPS.md`. Bottom tab bar on phones, Quick Actions (Add booking,
Block dates), one-screen Quick Add Booking, installable app (icons, iPhone tags, service worker for
app files only), install help, HTTPS option for phone testing, Playwright browser tests with tap counts.
**Acceptance:** booking in ≤ 8 taps (not counting typing) at 360–440 px; no sideways scrolling; installs on the owner's iPhone.

**Status:** built and tested in browsers. Physical iPhone 17 Pro Max check by the owner completed 2026-12-10 over home Wi-Fi without HTTPS: all applicable checks passed; HTTPS-dependent checks (install, full-screen app, offline message) outstanding; booking times not recorded. No database change.

## 4B — Payments, expenses and today's money (approved 2026-12-10)
Quick Record Payment (guest payments, channel payouts with kept-back commission, commissions paid),
Quick Add Expense, booking amount / received / balance / commission / net kept apart, Balance due
tab, Money screen, Overview money, void with reason, activity log, role permissions. Also: past
stays entered late (two years back, separate check-in and check-out fields, kept out of Upcoming).
**Acceptance:** payment ≤ 4 taps, expense ≤ 5 taps; totals tie exactly to entries; no double
counting; every role tested on every money route.

**Status:** built and tested on the test database. Migration 0005 is on the live database (applied
by 2026-12-10 19:12, see DEV_LOG). Owner's iPhone checks: `docs/MANUAL_CHECKS_4B.md`.

## 4C — Booking vouchers (owner instruction 2026-12-11: Step 1 only)
Voucher PDF made from the current booking on every request (ReportLab, bundled OFL fonts), following
the owner's Livoraa Stays template; Documents section on each booking with Preview, Download PDF and
Share (system share sheet, with Open PDF / download fallback); searchable Vouchers list in Money
(guest, phone, LV number, property, check-in dates); Business details in Settings (phone, email,
website, Instagram, tagline, locations line). Migration 0006: six optional columns on `businesses`.
**Acceptance:** a real one-page PDF with the booking's current details; nothing invented when a
detail is missing; cancelled/no-show bookings have none; access exactly as the booking (reception yes,
housekeeping and other businesses no); every generation logged; downloads in desktop and phone browsers.

**Status:** built and tested on the test database (see DEV_LOG). Migration 0006 applied to the live
database 2026-12-11 with the owner's approval (see DEV_LOG). Owner's iPhone checks: `docs/MANUAL_CHECKS_4C.md`.

**Next, awaiting owner approval:** the restructuring proposal (owned / part-owned / resale units),
then 4D the Guests milestone below.

## 4 — Guests and stay workflow
Guest profile matching by phone, stay history, notes, preferences, secure ID upload, check-in/check-out and event-driven unit status.

## 5 — Payments and finance
Payment records, booking totals/received/pending, receipts, extras, checkout bills, expenses, summaries and manual OTA payout tracking. **GST invoices removed from scope** (owner, 2026-12-11).

## 6 — Staff operations
Tasks, assignment, status, due times, overdue alerts, automatic housekeeping task on checkout, maintenance complaints, optional unit blocking and simple housekeeping interface.

## 7 — Communication
Property-specific English/Hindi templates, placeholders, message log, configurable triggers and click-to-chat fallback. WhatsApp API only after credentials, approval and cost are confirmed.

## 8 — Guest QR portal
Public no-login portal with unguessable token, property information, view-only menu and service requests. Rate-limit requests and expose no booking/payment details or other guests' information.

## 9 — Control Centre and reports
Owner dashboard and five fixed reports: occupancy, revenue, expenses/profit, property performance and booking-source performance. PDF/Excel export.

## 10 — Hardening and pilot
Security review, tenant-isolation tests, backup/restore test, audit coverage, monitoring, performance/accessibility checks, privacy/legal review and pilot on Livoraa Stays and Signature Suite.

## Explicitly defer
Native apps, two-way OTA/channel-manager APIs, payment gateway automation, food ordering/payment, inventory/purchasing, AI assistant, dynamic pricing, room subdivision, group bookings, GST invoices of any kind (owner, 2026-12-11), GST e-invoicing/returns/ITC, custom report builder, Tally integration, direct booking engine, loyalty, guest accounts, smart locks/IoT, offline mode, Form C reporting and languages beyond English/Hindi.
