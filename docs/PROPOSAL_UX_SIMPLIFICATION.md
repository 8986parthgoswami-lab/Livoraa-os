# Proposal — UX simplification (owner directive, 2026-12-11)

Status: **direction approved by the owner on 2026-12-11** with the decisions in section 11.
Implementation has not started: Phase 0 must be completed and approved first.
Originally: **proposal only, awaiting owner approval.** No code, database or live-system change has
been made for it. Milestone 4B is still waiting for the owner's iPhone checks on the rehearsal
copy; migration 0005 is **not** on the live database.

Goal (owner's metric): *an owner runs the whole day's routine in 2–3 minutes, without confusion
or entering anything twice.*

---

## 1. What exists today (inspected)

| Area | Today | Problem against the directive |
|---|---|---|
| Home (`features/overview/Overview.tsx`) | Greeting + date; Quick Actions row; overbooking alerts; **8 figure cards** (check-ins, check-outs, occupied, available, open bookings, money in, spent, balances due); Occupancy chart; Property performance; Today's arrivals; Today's departures; "Pending tasks — not available yet"; Recent activity | Card-heavy, two charts and a placeholder; arrivals appear twice (card and list); a long scroll on a phone |
| Phone navigation (`app/TabBar.tsx`) | Home · Calendar · **+** · Bookings · More | Already the requested shape. Keep |
| Quick Actions (`features/quick/context.ts`) | Add booking, Record payment, Add expense, Block dates | Already the requested four. Rename "Add booking" → "New booking" |
| Duplicate entry points | On phones Home shows the Quick Actions **row** *and* the **+** tab | Redundant on phones |
| Booking form (`QuickBooking.tsx`) | Property, unit, check-in, check-out, nights, guest name, phone, guests, source, total (optional), notes under "More details" | **No "Amount received"**: a deposit needs a second form (Record payment) |
| Unit availability on Home | "Occupied / Available units" read from the **status staff set by hand** (`vacant_ready`, `occupied`, `needs_cleaning`, `cleaning`, `blocked`) | Manual, and cleaning statuses are a housekeeping workflow. The booking form itself already uses booking dates, so the two can disagree |
| Automatic updates after saving a booking | Calendar, booking list, availability, Home figures, balances refresh at once (shared data, `ENTRIES_CHANGED`) | Guest profiles, reports and vouchers do not exist yet |
| Dates | Check-in allowed 2 years back to 2 years ahead (owner decision 2026-12-10); overlaps refused by the database | Directive: "no unnecessary date restrictions" (decision U-D2) |
| Voucher | Not built (4C). Reference image `docs/refrence/livoraa-voucher-template.webp.jpeg` | Needs brand assets and details confirmed (U-D4) |

## 2. Conflicts with the PRD or earlier decisions (need the owner's word)

1. **Housekeeping.** The PRD has a Housekeeping role, cleaning statuses and a Tasks tab
   (Milestone 6). The directive excludes cleaning and housekeeping workflows. Proposed: remove
   Milestone 6 cleaning tasks and the Tasks tab from scope; hide cleaning statuses from the
   screens; **keep** the role, permissions and stored statuses (nothing deleted, reversible).
2. **Date window.** You decided ±2 years yesterday; the directive says no unnecessary limits.
   Recommended: keep it as a typo guard (it stops "2062" instead of "2026"); real past and future
   stays inside two years are never blocked.
3. **"Units become available after checkout."** Proposed: availability comes only from bookings
   and blocked dates — a unit is free from its checkout day with no one touching anything.

## 3. Proposed navigation

- **Phones (≤ 900 px):** Home · Calendar · **+** · Bookings · More (unchanged). The + sheet lists
  New booking, Record payment, Add expense, Block dates (by permission).
- **More:** Money, Properties, Units, Team, Activity, Settings (Guests and Reports join when
  built). Nothing else.
- **iPad / desktop:** the sidebar stays; Home's single **New entry** button opens the same sheet.
- Removed: the Quick Actions tile row on phones (the + tab does it).

## 4. Proposed Home screen

```
Thursday, 11 December                ← date (small)
Good morning, <first name>         ← greeting

[ +  New entry ]                     ← one prominent button (same sheet as +)

⚠ 1 unit is double-booked — Review   ← only when there is a problem

Today
  ₹5,400 received      ₹12,000 due (3 bookings)   ← owner/manager only; tap → Money / Balance due

Arriving (2)                         Leaving (1)
  Asha Verma · Suite · Due ₹3,000      R. Mehta · 101 · Paid
  …                                    …

Staying tonight (4)                  ← "today's bookings": everyone in-house tonight
  Garden House · 101, 102, Suite
  River Flat · Whole flat
                                     Free tonight: 1 of 5 units
```

- Plain lists, not cards; one figure row; restrained type; generous spacing.
- Removed from Home: occupancy chart, property performance, "Pending tasks", recent activity,
  open-bookings and spent-today figures. They remain in Bookings, Money and Activity; charts
  return in Reports (Milestone 9).
- Each list row opens the booking; due amounts open Record payment for that booking (one tap).
- Same content on iPad and desktop, laid out in two columns.

## 5. Proposed booking form (one screen)

Order: **Property · Unit · Check-in · Check-out (nights shown) · Guest name · Phone · Booked
through · Total amount · Amount received (+ method)** → **Save**.

- Last property, source and payment method remembered; one property is chosen automatically.
- Shown live: nights, **balance = total − received**; for OTA bookings the received money can be
  marked "Paid to Airbnb" (channel payout) — commission and net are worked out on the booking.
- Hidden under **More details:** number of guests, notes.
- Saving creates the booking and its first payment **in one step** (both or neither), with the
  same duplicate protection as Record payment.
- Past and future stays as today; genuine overlaps refused by the database.
- After saving: **Share voucher** (phase U3), Record payment, Open booking.

## 6. What updates automatically after one save

| Area | Today | After the plan |
|---|---|---|
| Calendar, availability, booking list, Home | ✅ already | ✅ |
| Balance, received, commission, net | ✅ when a payment is recorded | ✅ including the amount received on the booking form (U2) |
| Unit free after checkout | ❌ manual status | ✅ from booking dates (U2) |
| Voucher | — | ✅ made from the current booking each time it is opened (U3) |
| Guest profile and stay history | — | ✅ (U4, Guests) |
| Reports | — | Milestone 9 (not in this plan) |

## 7. UI-only vs backend vs database

| Change | Frontend | Backend (no DB change) | Database migration |
|---|---|---|---|
| U1 Home, navigation, wording | ✅ | Small: add "staying tonight" and "free tonight" to the summary endpoint | — |
| U2 Amount received on the booking form | ✅ | Booking + first payment in one transaction | — (uses 4B tables: **needs 0005 live first**) |
| U2 Availability from bookings | ✅ | Home figures computed from bookings | — (stored statuses kept, hidden) |
| U3 Voucher PDF | ✅ preview and share | PDF made from live data whenever it is opened or shared, so it always reflects the latest details; share logged | ✅ small, additive: optional **suite category** on units, optional **GSTIN** on the business (Settings) |
| U4 Guests | ✅ | Guest records, history, search | ✅ new `guests` table + link from bookings (additive, backfilled from existing bookings) |

## 8. Regression risks and how they are covered

- **Tests tied to today's Home** (unit tests in `App.test.tsx`, `money.test.tsx`; browser
  `layout`, `quick`, `money` tests; the tap-count helper uses the desktop tile row). Rewritten in
  the same phase; tap budgets must stay equal or better.
- **Booking + payment in one step:** a failed payment must not leave a booking without it (one
  transaction); resending the form must not double either (form key); reception may record guest
  money only; housekeeping nothing. Covered by the existing role-on-every-route test.
- **Availability from bookings** changes the Home figures for units staff had marked by hand;
  Block dates remains the way to take a unit out.
- **4B live migration** is a prerequisite for U2; done only with the owner's approval after the
  iPhone checks, with a fresh backup.
- **Voucher privacy:** guest data in PDFs; no public links by default; not cached by the service
  worker; property-scoped access.
- Security, tenant isolation, permissions and audit unchanged; every existing test must pass.

## 9. Phases (each: tests at all six sizes, owner iPhone check, approval before the next)

| Phase | Content | Acceptance |
|---|---|---|
| **0** | Finish 4B: owner's 26 iPhone checks on the rehearsal copy → production migration plan → approval → migrate live | Live at 0005, data unchanged, backup verified |
| **U1** | Simplified Home and navigation (§3, §4) | Home fits ~1½ screens on iPhone 17 Pro Max; nothing sideways; one tap from Home to New entry, any booking, any due payment |
| **U2** | Booking form with amount received; availability from bookings; hide cleaning statuses | Routine booking with deposit ≤ 8 taps (typing excluded); balance correct; units free after checkout without action |
| **U3** | Voucher (4C): PDF from the owner's template; Share / WhatsApp | Open-and-share ≤ 3 taps after saving; PDF matches the template side by side; data always current; owner sign-off |
| **U4** | Guests (4D): profile and stay history, filled automatically from bookings | Repeat guest found by phone; history complete; nothing entered twice |

**Day-routine test** (added in U2 and kept after): 2 bookings with deposits, 2 payments,
2 expenses, 1 voucher shared, in one scripted run on a phone size, with total taps reported, plus
the owner's own stopwatch time on the iPhone.

## 10. Owner decisions needed

- **U-D1. Housekeeping out of scope** (§2.1): remove cleaning tasks and the Tasks tab from the
  plan; keep the role and stored data dormant. Yes / no.
- **U-D2. Date window:** keep ±2 years as a typo guard (recommended) or remove the limit.
- **U-D3. Availability from bookings only** (§2.3). Yes / no.
- **U-D4. Voucher details** (not guessed):
  - Confirm for use: phone 7440355400, Instagram `staywithlivoraa`, www.livoraastays.com,
    "Raipur | Ujjain | Indore and beyond", the taglines.
  - Logo as a vector (SVG/PDF) or high-resolution PNG; the bedroom photo — may it be used, or a
    plain ivory background?
  - Fonts: free look-alikes (e.g. Cormorant Garamond and a script such as Great Vibes, both OFL),
    or your own font files?
  - "Total amount (Including Taxes)": keep this wording? Any GSTIN to show?
  - "Suite category": the unit's name (e.g. "Suite", "101") or a new category per unit?
  - Wording when an OTA collected the money (e.g. "Prepaid via Airbnb").
- **U-D5. Dependency:** `reportlab` (BSD, free) for the PDF.
- **U-D6. Order:** Phase 0 → U1 → U2 → U3 → U4 (recommended), or voucher earlier.

---

## 11. Owner decisions (2026-12-11) — approved direction

- **U-D1 Housekeeping: out of scope.** Cleaning statuses hidden and cleaning workflows removed
  from every screen; stored records, roles and unrelated functions kept. No Tasks tab.
- **U-D2 Dates:** check-in from 2 years back to 2 years ahead (unchanged); overlap protection
  kept; late-entered past stays clearly labelled apart from current and upcoming bookings.
- **U-D3 Availability:** only from confirmed bookings and blocked dates; a unit is available on
  its checkout date automatically; no cleaning confirmation.
- **U-D4 Voucher:** the owner's Livoraa Stays voucher is the design reference. Phone 7440355400;
  Instagram @staywithlivoraa; www.livoraastays.com; "Raipur | Ujjain | Indore and beyond";
  "Comfort • Trust • Memories". Bedroom photograph and elegant type *where approved asset files
  exist*; free, legally usable fonts otherwise. GSTIN optional, set in Settings. Shows the **suite
  category**, never the internal unit number. Never fictional guest details. Made automatically
  after a booking is created, remade when relevant details change; download, WhatsApp and the
  iPhone share sheet.
- **U-D5 OTA prepaid:** voucher "Amount paid" = everything the guest has paid, including money an
  OTA collected (= gross received in 4B). "Remaining" = the guest's balance. OTA settlement and
  commission tracked separately on the booking and never shown as guest balance.
- **U-D6 PDF library:** ReportLab approved.
- **U-D7 Order:** Phase 0 → U1 → U2 → U3 → U4.
- **Safeguards:** the 2–3 minute daily routine is the top requirement; no extra fields or
  duplicate entry; short booking form with remembered defaults; no housekeeping workflows;
  authentication, tenant isolation, roles and real data preserved; migrations additive only; no
  live migration without a migration plan, verified backup and explicit owner approval; Phase 0
  reported before U1 starts.

### Consequences recorded for later phases
- **U3 needs a small additive migration** (0006): `units.category` (optional text, e.g.
  "Executive Suite"; if empty the voucher shows "Room" or "Apartment / suite" from the unit's
  type) and `businesses.gstin` (optional). Applied to live only with the same plan, backup and
  approval as 0005.
- **Voucher assets still needed in U3:** the logo and bedroom photograph as separate files (the
  reference is one flattened picture; cutting pieces out of it would look poor in print). Without
  them: a typographic wordmark in the free fonts and a plain ivory background, shown to the owner
  for sign-off before use.
- "Generated automatically" is met by building the PDF from the current booking whenever it is
  opened or shared; no stale copy can exist. A copy is kept only if the owner later asks for an
  archive of what was sent.

---

## 12. Revised Home (owner request 2026-12-11, replaces section 4) — awaiting approval

Mockup (made-up data): scratchpad `home-mockup/home.html`, screenshots at 360, 375, 390, 402,
440 px and 1440 px desktop. Measured: no sideways scrolling at any width; all content ends above
the tab bar at every phone size (lowest margin: 46 px on iPhone SE, 375×667).

Top to bottom: date · greeting · property/city filter ("All", opens a sheet: All properties,
cities, properties) · **New booking** (full width, 56 px) · two figures, **Received today** and
**Balance due** (count of bookings; each opens its list) · **Today**: Arriving, Leaving, Staying
tonight — one compact list, count on the right, first guest and suite category underneath, each
row opens the matching list. Overbooking warning appears above New booking only when it exists.

Removed from Home: the four Quick Action tiles (Record payment, Add expense, Block dates are in
the + menu; desktop keeps them in a "New entry" menu beside New booking), all statistic cards,
occupied/available units (availability is in Calendar), charts, pending tasks, recent activity,
descriptions. Nothing is removed from the backend or the database; figures use the existing 4B
calculations unchanged.

- **Reception** (no money permission): the two money figures are not shown; Today moves up.
- **Filter**: remembered on the device; applies to the figures and Today. Uses the per-property
  figures the API already returns; only "Staying tonight" needs a small API addition (no
  database change).
- Home figures show whole rupees when there are no paise (₹5,400); exact amounts elsewhere.

## 13. Booking vouchers and GST invoices — investigation (2026-12-11)

### Why they cannot be downloaded today
Neither exists yet; nothing is broken. There is no PDF library, no voucher or invoice endpoint
and no button for them. The voucher is Milestone 4C (U3), deliberately not started; invoices are
PRD Milestone 5 ("configurable GST invoices … CA review required before production tax use").
The app shows no voucher button on purpose (`features/quick/context.ts`).

### What already exists and will be reused
- Booking data, dates, nights, status; 4B payments with **gross received** (guest + OTA-collected
  money) and **balance** — exactly the voucher's "Amount paid" and "Remaining".
- Tenant and property scoping, roles, audit log; private file storage behind permission checks
  (used for photos); an optional **property logo** upload.
- ReportLab approved (U-D6). Not yet installed.

### What needs to be built
**Voucher (U3)** — made from the current booking every time it is opened or shared, so it is
always up to date and never stale; nothing has to be stored.
- API: `GET /api/bookings/{id}/voucher.pdf` (signed-in, property-scoped, 404 outside scope,
  `no-store`, logged). Clear error message if generation fails.
- PDF: ReportLab layout following the owner's template; bundled free fonts (OFL); business
  contact details from Settings; suite category; Indian ₹ grouping; long names wrap.
- Screens: after saving a booking and on the booking page, **Download PDF** and **Share**.
  - Share opens the iPhone share sheet with the PDF file (WhatsApp, Mail, Files…). The PDF is
    fetched when the screen opens, so tapping Share works first time on iOS.
  - **iPhone limit:** the share sheet with a file only works over **HTTPS**. On plain-HTTP home
    Wi-Fi testing, Share is hidden and **Open PDF** is shown instead (iOS's own PDF viewer has a
    working share button). No button that does nothing. Production must use HTTPS.
  - WhatsApp: via the share sheet (file attached). The click-to-chat fallback cannot attach
    files (WhatsApp limit).
- **Database (0006, additive):** business contact/brand details (phone, Instagram, website,
  locations line, tagline), optional GSTIN, optional `units.category`; business-level brand
  images (logo, bedroom photo) stored privately like photos.

**Invoice (new phase U5)** — a legal document, so unlike the voucher it is **issued once and
kept unchanged**; corrections by cancelling and re-issuing (credit note), never editing.
- **Database (0007, additive):** GST registration details per billing entity (legal name,
  address, state, GSTIN — see note), tax treatment (rates set by the owner, prices inclusive or
  exclusive), invoices (number, date, buyer details, taxable value, CGST/SGST or IGST, total,
  status) with a snapshot of the figures, and a sequential number series per financial year.
- Numbers come only from the owner's configured series; nothing is invented. No invoice can be
  generated until GST details and tax treatment are configured — the button explains what is
  missing instead.
- API: issue, list, download, cancel; owner/manager only (to be confirmed); every action logged.
- **CA review before real use** (PRD).

### Owner decisions needed for invoices (not guessed)
- I-D1. Is Livoraa Stays GST-registered? One GSTIN, or one per state? (Raipur is in Chhattisgarh;
  Ujjain and Indore are in Madhya Pradesh; GST registration is per state.)
- I-D2. Legal name and registered address per GSTIN.
- I-D3. Tax treatment: which rates apply to which tariffs, as advised by your CA; are booking
  amounts tax-inclusive (the voucher template says "Including Taxes")?
- I-D4. Invoice number format and starting number (continue an existing series this financial
  year?).
- I-D5. When to issue (at checkout, on full payment, or on request) and who may issue.
- I-D6. OTA bookings: who invoices the guest, and how OTA-collected tax is treated (CA).

### Updated order
Phase 0 → U1 (Home, section 12) → U2 → **U3 voucher** → U4 Guests → **U5 GST invoices**.
Invoices could move directly after U3 if wanted; they share the PDF engine but need the owner's
GST decisions first.
