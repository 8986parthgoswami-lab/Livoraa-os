# LIVORAA OS — complete redesign proposal (2026-12-11)

Status: **proposal for owner review. Nothing implemented.** This replaces the piecemeal plan in
`PROPOSAL_UX_SIMPLIFICATION.md` (the owner's decisions recorded there, section 11, still stand:
no housekeeping, ±2-year dates, availability from bookings, voucher details, ReportLab).

Mockups (made-up data, iPhone 17 size 402×874): `docs/redesign/` — open `screens.html` in a
browser, or see `all-screens.png` and one PNG per screen. Rendered with system fonts; the real app
would bundle free (OFL) fonts.

Live database: unchanged (version 0004). Phase 0 (4B) still open — see section H.

---

## A. What is wrong with the current design

1. **It is a desktop admin panel shrunk to a phone.** Every screen opens with a title *and* a
   descriptive subtitle, then filters, then cards with icons and borders, then tables.
2. **Too many competing elements on Home:** 8 statistic cards, two charts, two lists, a "not
   available yet" placeholder and an activity feed. Nothing is clearly most important.
3. **The same action in several places:** Quick Action tiles on Home, the + tab, header buttons
   (Record payment, Add expense on Money and booking pages) — and Add booking also from Calendar
   and Bookings. Users must learn several routes to the same thing.
4. **Two ways to choose a property:** a global property switcher in the top bar *and* a property
   filter on Calendar, Bookings and Money.
5. **Entry is split:** a booking with a deposit needs two forms (booking, then payment).
6. **Phone-hostile parts:** Bookings and Money use table-like rows; the Calendar's 7-day grid has
   day cells narrower than a finger (38–47 pt); booking details is four stacked cards with a grid of
   small "facts".
7. **Housekeeping leftovers** in the owner's view: unit statuses such as "needs cleaning" drive the
   "occupied/available" figures instead of bookings.
8. **Missing essentials:** no vouchers, no invoices, no business details/GST settings (business
   details cannot be edited at all today), no "staying tonight" view.
9. **Visual weakness:** many borders and icons of equal weight, one type size for everything, little
   hierarchy, card-on-card layouts.

## B. New navigation

```
 Today   Calendar   ( + )   Bookings   Money
```

- **Four places + one action.** The **+** is always present (every main screen) and opens **New**,
  a single sheet with a switch at the top: **Booking** (default) · Payment · Expense.
  New booking = one tap from anywhere.
- **No "More" tab.** Properties, business details, GST, team, channel calendars, account and the
  activity log live in **Business**, opened from your initials at the top of Today (iOS pattern).
- **Each action has one home:** booking/payment/expense → **+**; record a payment for a known
  booking → the booking's **Record payment** (prefilled; the same form); block dates → Calendar
  (hold a unit); vouchers and invoices → the booking (and listed in Money).
- **One property filter**, at the top of Today and Money ("All properties ▾": all, a city, or one
  property). Calendar and Bookings group by property instead of filtering. The top-bar switcher
  and the per-page filters are removed.
- **Reception** sees Today · Calendar · + · Bookings (no Money); + offers Booking and Payment.
- **iPad/desktop:** the same four places as a left sidebar, Business at the bottom, **New** as a
  primary button at the top of the sidebar. Screens use the phone layout in a centred column
  (lists) or two columns (booking: details | money and documents). No separate desktop design.

## C/E. Screens (see the PNGs in `docs/redesign/`)

### 1. Today (`today.png`)
Date · "Today" · initials (Business) · property filter.
Alert only when action is needed (double booking, iCal problem) — one line with **Fix**.
Two figures: **Received today**, **Balance due** (owner/manager only).
**Tonight:** "4 of 6 units occupied" with a thin bar and which units are free (tap → Calendar).
**Arriving** and **Leaving** lists: guest, suite category, nights, *due amount or Paid*. Tap → booking.
Nothing else. Fits one iPhone screen on a normal day.

### 2. New (`new.png`) — one sheet for every entry
Switch: Booking · Payment · Expense. Booking fields in order:
Property (remembered; hidden with one property) → Check-in / Check-out (nights shown) → Unit
(only free units selectable, booked ones greyed) → Guest name, Phone (optional) → Booked through
(remembered) → **Total** and **Received now** (+ method; remembered) → live **Balance** → More details
(guests, notes) → **Save booking**. After saving: **Share voucher** · Open booking · Done.
Payment: choose booking (balance-due bookings first) → amount prefilled with the balance → Save.
Expense: amount → category → (property remembered) → Save.

### 3. Booking (`booking.png`)
Guest name large; reference · suite category · property; status.
Check-in — nights — check-out.
Money: booking amount, paid, **balance**; **Record payment** when something is due (owner/manager
also see commission and net under "Payments and history").
**Documents:** Booking voucher (**Share**, always current) · Invoice (**Create** / View).
Guest: phone with **WhatsApp** (click-to-chat), guests, source.
Edit (top right), Payments and history, Cancel/No-show at the very bottom.

### 4. Money (`money.png`)
Property filter; period (Today · Week · Month · Custom).
Summary: **Received**, **Balance due**, **Expenses**, **Net after commission**.
Needs attention: **Balances due** (oldest first; tap → booking → Record payment).
Records: **Payments received**, **Expenses**, **Invoices**, **Booking vouchers**; later **OTA payouts**
(Milestone 5, shown only when built). Each opens a plain list with search; voided entries
crossed out; void with reason (owner/manager).

### 5. Invoice and voucher (`invoice.png`)
A preview of the actual PDF, a fixed bar with **Download PDF** and **Share**.
- **Voucher:** your Livoraa Stays design; made from the current booking every time, so it is always
  up to date; no stored copy.
- **Invoice:** issued once with the next number of your series and frozen (a legal record);
  corrected only by cancelling with a reason and issuing a new one. Every figure (legal name,
  GSTIN, address, SAC, rates, CGST/SGST or IGST) comes from **GST and invoices** settings; until
  those are complete, **Create invoice** explains what is missing and makes nothing.
- **Sharing on iPhone:** Share opens the iOS share sheet with the PDF (WhatsApp, Mail, Files). This
  requires HTTPS; on the plain-HTTP home test setup the button reads **Open PDF** instead (iOS's PDF
  viewer has its own share button). Errors say what failed and offer **Try again**.

### 6. Calendar (`calendar.png`)
Month picker; a row of days (swipe for more); units grouped by property, each with who is in it
tonight or **Free · Book**, and a 7-day strip (booked / blocked / free). Tap a free day → New booking
with property, unit and date filled in. Hold a unit → Block dates. iPad/desktop: the full timeline
grid, wider cells.

### 7. Business and Properties (`business.png`)
Business name, your role. **Properties** (city, units, occupied tonight; tap → property: units with
suite category and capacity, address, check-in/out times, house rules, photos). **Business details**
(contact, Instagram, website, locations, tagline, logo, voucher photo). **GST and invoices**
(registration, legal name, address, GSTIN, tax treatment, number series). **Team**. **Channel
calendars** (iCal). **Account**, **Activity log**, **Sign out**.

## D. Common tasks, before → after (taps; typing not counted)

| Task | Today | Proposed |
|---|---|---|
| Booking with a deposit | booking form (7–8) **then** Record payment (4) | **+**, property*, unit, name, total, received, Save: **≤ 7**, one form |
| Record a payment | **+**, Record payment, booking, Save: 4 | from Today/Booking: booking row, Record payment, Save: **3**; from anywhere: **+**, Payment, booking, Save: 4 |
| Add an expense | **+**, Add expense, amount, category, Save: 5 | **+**, Expense, amount, category, Save: **5** (property remembered) |
| Share a voucher | not possible | after saving: **Share voucher**, WhatsApp: **2**; later: booking, Share: **2** |
| Download an invoice | not possible | booking, Invoice **Create**, confirm, Download: **4** first time; **2** afterwards |
| Block dates | **+**, Block dates, property, unit, dates, reason, Save | Calendar, hold unit, dates, Save: **4–5** |

\* skipped when there is one property or it is remembered. Target for the daily routine (2
bookings with deposits, 2 payments, 2 expenses, 1 voucher): **under 2 minutes** of tapping; measured
by a scripted test and by your own stopwatch on the iPhone.

## F. What changes in the code

### Frontend (redesign)
| Component | Action |
|---|---|
| `app/Shell.tsx`, `app/TabBar.tsx`, `app/nav.ts` | Rebuild: 4 places + **+**; sidebar on wide screens; remove top-bar property switcher |
| `features/overview/Overview.tsx` | Replace with Today |
| `features/quick/*` (QuickActions, QuickBooking, QuickPayment, QuickExpense) | Merge into one **New** sheet; keep their tested logic (remembered choices, duplicate checks, date rules) |
| `features/bookings/BookingForm.tsx` | Edit form restyled to match New (same field order) |
| `features/bookings/BookingDetail.tsx` | Rebuild as in screen 3; documents section |
| `features/bookings/Bookings.tsx` | Plain list grouped by day, search, segments (Upcoming · In-house · Past · Due) |
| `features/bookings/Calendar.tsx` | New phone layout (screen 6); keep grid for wide screens |
| `features/money/Money.tsx` | Rebuild as summary + lists (screen 4) |
| `features/properties/*`, `features/team/Team.tsx`, `features/auth/Settings.tsx`, `features/activity/Activity.tsx` | Move under Business; restyle as grouped lists; unit status/cleaning controls hidden |
| `ui/*` (Layout, Card, Table, Field, Chips, Button, Dialog) | New design foundation: grouped lists, type scale, sheet, segmented switch; Table no longer used on phones |
| New | Today, New sheet, Business, Documents (voucher/invoice preview + share), GST settings |

### Backend / API missing
| Need | API (no DB) | Database (additive) |
|---|---|---|
| Tonight's occupancy, free units | ✅ summary addition | — |
| Booking + amount received in one save | ✅ create booking and first payment in one transaction | — (4B tables) |
| Availability without cleaning statuses | ✅ figures from bookings and blocks | — (statuses kept, hidden) |
| Business details editable | ✅ new endpoints | ✅ contact, Instagram, website, locations, tagline, brand images |
| Suite category | ✅ | ✅ `units.category` (optional) |
| Voucher PDF | ✅ `GET /bookings/{id}/voucher.pdf` (ReportLab, fonts bundled) | — (made on demand) |
| GST settings | ✅ | ✅ registrations (legal name, address, state, GSTIN), tax treatment, number series |
| Invoices | ✅ issue, list, PDF, cancel; audited; owner/manager | ✅ `invoices` (frozen snapshot), series counters |
| Guest reuse ("enter once") | ✅ look up by phone while typing | ✅ `guests` (U4), backfilled from bookings |

## G. Phases (each keeps the app usable; each ends with tests at 360, 375, 390, 402, 440 px,
iPad and desktop, your iPhone check, and your approval before the next)

| # | Content | Acceptance | Tests |
|---|---|---|---|
| **P0** | Finish 4B: shortened iPhone check, migration plan, approval, migrate live | live at 0005; data unchanged; backup verified | existing suites; live fingerprint |
| **R1** | Design foundation + navigation shell (4 places, +, Business, sidebar); old screens still reachable inside the new shell | every existing feature reachable; no screen scrolls sideways; touch targets ≥ 44 pt | unit + browser suite updated; layout tests at all sizes |
| **R2** | Today + Tonight occupancy (API addition) | fits one iPhone 17 Pro Max screen on a normal day; figures equal Money's | figure tie-out tests; layout; role tests |
| **R3** | **New** sheet: booking with amount received (atomic API), payment, expense | booking with deposit ≤ 7 taps; no double save; balance correct | API transaction/duplicate/role tests; tap-count browser tests |
| **R4** | Booking page + **voucher PDF** + business details (migration 0006) | voucher matches your design (side-by-side sign-off); always current; Share/Download work on iPhone | PDF content tests (fields, ₹ format, long names); access/scope tests |
| **R5** | Money section rebuild (summary, due, payments, expenses, vouchers list) | totals tie exactly to entries for any period/property | tie-out tests; browser tests |
| **R6** | **GST settings + invoices** (migration 0007) | numbers sequential, never reused; frozen after issue; cancel keeps record; nothing generated without complete settings | numbering under concurrency; tax-split tests (CGST/SGST vs IGST, inclusive/exclusive); PDF tests; CA review before real use |
| **R7** | Calendar phone layout; Bookings list; Properties under Business | tap free day → booking prefilled; no cell under 44 pt on phones | browser tests |
| **R8** | Guests (U4): enter once, found by phone, stay history | returning guest filled from phone; nothing typed twice | migration backfill tests |

Every phase: full backend suite, frontend unit tests, browser suite at six sizes, no lost
features, live database untouched unless a migration is separately approved.

## H. Decisions needed

1. **Approve the navigation:** Today · Calendar · + · Bookings · Money, Business from your
   initials, no More tab, one **New** sheet for booking/payment/expense.
2. **Approve the screen designs** (`docs/redesign/`), or tell me what to change.
3. **Phase order** R1 → R8 as above (vouchers before invoices).
4. **Invoice/GST answers** (needed before R6, ideally with your CA): GST-registered? one GSTIN or
   one per state (Raipur — Chhattisgarh; Ujjain/Indore — Madhya Pradesh)? legal name and address;
   rates and whether prices include GST; number format and starting number; when to issue; who may
   issue; OTA bookings.
5. **Voucher assets** (before R4): logo and bedroom photo as separate files, or approve a
   typographic version.
6. **Phase 0 shortcut:** the current 26 iPhone checks test screens that this redesign replaces.
   Proposed: shorten to the checks that test data and money correctness (dates incl. past stays,
   overlaps, payments, duplicates, voids, expenses, totals, reception limits — about 12), then the
   migration plan. The rest is re-checked on the new screens.
