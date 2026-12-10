# Proposal: Mobile, Booking Vouchers and 2–3 Minute Daily Operations

**Status:** proposal only, awaiting owner approval. No code, schema or data has been changed.
**Date:** 2026-12-10. **Base:** commit `00f1609` (Milestones 1–3 built, owner review pending).

This proposal adds the owner's additional core requirements (mobile, vouchers, quick daily
operations) to the approved V1 plan. It keeps the existing data, sign-in, tenancy, PostgreSQL
schema and working screens. All database changes are **additive** (new tables, new nullable
columns). No resets, no rewrites, nothing removed.

---

## 1. What exists today (inspected)

| Area | Current state | Gap against the new requirements |
|---|---|---|
| PWA | `manifest.webmanifest` with one SVG icon, `display: standalone`. No service worker, no PNG icons, no `apple-touch-icon`, no iOS meta tags. | iPhone "Add to Home Screen" shows a screenshot instead of an icon; no app-shell caching; no install guidance. |
| Mobile navigation | Sidebar on desktop; below 900px a menu button opens a drawer. Dialogs become bottom sheets under 640px. 48px controls on touch screens. 16px inputs (no iOS zoom). | No bottom tab bar (PRD 3.1 asks for Home, Calendar, Bookings, Tasks, More). No Quick Actions. |
| Booking entry | `BookingForm.tsx`: dialog with check-in, check-out, property, unit, guest name, phone, guest count, source, total, notes. | Two date pickers; nothing remembered; no price prefill; no advance payment; after saving there is no next step such as sharing. |
| Booking reference | `number` per business, shown as `LV-1001`, unique by DB constraint. | Ready for vouchers. |
| Payments | Not built (Milestone 5). Booking has `total_amount` only. | Needed for payment status, the advance at booking and Quick Record Payment. |
| Expenses | Not built (Milestone 5). | Needed for Quick Add Expense. |
| Guests | Not built (Milestone 4). Guest name and phone live on the booking. | "Automatic guest history" needs guest records matched by phone. |
| Business identity | `businesses` has only `name`. Properties have address, caretaker phone, check-in/out times, logo, accent colour. | The voucher needs business contact details and an optional GSTIN. |
| PDF | Nothing yet. | Vouchers now; receipts and invoices later (PRD FR-F4) should use the same engine. |
| Dashboard | Overview: open bookings, today's arrivals/departures, occupancy from unit status, recent activity. | No money figures; no Quick Actions. |
| Browser tests | Headless Edge scripts run ad hoc (see DEV_LOG). Not committed, not WebKit. | No repeatable iPhone-size, tap-count or timing tests. |

### 1.1 Voucher template: important finding

The requirements say the owner will supply the template. The only voucher file found on this
computer is `C:\Users\parth\Downloads\Hotelier Voucher.pdf`. **It is not usable as LIVORAA's
template:**

- It is a **Goibibo "Host Voucher"**, a document the OTA sends to the property. It carries
  Goibibo, goTribe and MakeMyTrip branding, legal identifiers and contact details. Copying its
  look would imitate another company's document.
- It is written for the host, not the guest: commission, GST on commission, TDS/TCS and
  "payable to property".
- It contains a **real guest's name and booking numbers**. Per CLAUDE.md, it will not be copied
  into the repository or used as a test fixture.

It is still useful as a **field checklist** (data only, not design): booking ID, booked-on time,
booking status, payment status, booked via, OTA reference (PNR), check-in/out dates with times
and night count, guest count, room line, cancellation policy, amount breakdown.

**Needed from the owner:** the actual Livoraa Stays voucher template, ideally both the editable
source (Word/Canva/Figma/HTML) and a PDF of it filled with **made-up** data. Before writing any
PDF code, the field inventory (§4.2) will be completed against that file and sent back for
sign-off.

---

## 2. Scope check against the PRD

| Requirement | PRD position | Note |
|---|---|---|
| Mobile-first, installable PWA, bottom tabs | In scope (6.8, 3.1, 7) | Now made concrete with device targets and tests. |
| Booking voucher PDF | **New.** PRD has a WhatsApp confirmation (FR-C3) and per-payment receipts (FR-F4), not a voucher. | Treated as an approved scope addition. It will be recorded in DECISIONS.md once approved. It reuses the receipt/invoice PDF engine, so it is not wasted work. |
| Quick payment / expense | In scope (FR-F1, FR-F7), moved earlier | Only payments and expenses move earlier. GST invoices, final bills and OTA payouts stay in the finance milestone. |
| Dashboard money figures | In scope (3.2 Today strip) | Only the parts the new data supports. The full Control Centre stays in Milestone 9. |
| Offline mode | **Excluded** (PRD, DECISIONS) | The service worker caches the app's own files for speed only. It never stores bookings, guests or money. Offline use stays out. |
| Native apps | Excluded | PWA only. |

---

## 3. Mobile-first and PWA design

### 3.1 Layout by width

| Width | Navigation | Primary actions |
|---|---|---|
| < 768px (phones, upright) | **Bottom tab bar**, fixed, respects `safe-area-inset-bottom`. Top bar holds the property switcher and the account menu. | Sticky bottom bar on forms and detail screens, above the tab bar. On form screens the tab bar hides. |
| 768–1099px (tablets, phones sideways) | Bottom bar on portrait tablets; collapsed icon sidebar in landscape. | Sticky footer inside sheets and dialogs. |
| ≥ 1100px (desktop) | Existing sidebar (unchanged). | Quick Actions as a button row on Overview plus a `+ New` button in the top bar. |

**Bottom tabs (owner and manager):** Home · Calendar · **[+]** · Bookings · More.
PRD 3.1 lists Tasks; it joins when the Tasks milestone builds it, under the rule "menu shows
only screens that exist". The centre **+** opens Quick Actions.
**Reception** (PRD 3.4): Today · Calendar · **[+]** · Bookings · More. Guests and Payments join
when they are built.
**Housekeeping:** unchanged simple screen, no tab bar.

### 3.2 Mobile rules (checked in tests)
- No sideways page scrolling at 360px and up. Wide tables become card lists below 768px.
- Touch targets at least 48×48px with at least 8px between them. Body text 16px; inputs 16px
  (stops iOS zoom).
- Right keyboard per field: `inputmode="numeric"` for amounts, `type="tel"` for phones,
  `autocomplete` set, `enterkeyhint="next"`/`"done"`.
- Primary actions sit in the bottom third of the screen for one-handed use. The sticky Save bar
  stays visible above the iOS keyboard (`visualViewport` handling, tested on device).
- Uses `100dvh`, not `100vh` (iOS Safari toolbar). Safe-area padding for the notch, Dynamic
  Island and home indicator.
- Restrained motion; `prefers-reduced-motion` respected.

### 3.3 PWA installation
- **Icons:** PNG 180×180 `apple-touch-icon`, plus 192, 512 and 512 maskable in the manifest,
  drawn from the existing brand mark. If there is a Livoraa logo file, the owner should supply it.
- **iOS tags:** `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` ("LIVORAA"),
  `apple-mobile-web-app-status-bar-style`, `viewport-fit=cover`. Manifest gets `id`, `scope`
  and `orientation: any`.
- **Service worker:** small, hand-written (no new package). It precaches the built app files
  under a versioned cache. **`/api/*` is never cached** (private data; offline mode is
  excluded). When a new version is ready, an "Update available, tap to refresh" banner appears.
- **Install help:** Settings › "Install on this phone". It shows the iPhone steps (Safari ›
  Share › Add to Home Screen) and uses the Android/Chrome install prompt where the browser
  offers one. The help is hidden once running installed (`display-mode: standalone`).

### 3.4 iOS limitations (to be documented in SETUP.md and confirmed on a real iPhone)
1. **No install button on iPhone.** Installing is manual (Safari › Share › Add to Home Screen).
   Since iOS 16.4 this also works from some other browsers; Safari is the supported path.
2. **Separate sign-in.** The Home Screen app does not share cookies with Safari, so staff sign
   in once more after installing. Sessions still end after 72 idle hours or 14 days.
3. **HTTPS is required** for the service worker and for file sharing. A plain
   `http://192.168.x.x` address on the home Wi-Fi will **not** allow real iPhone testing of
   install and share (see §7.3).
4. **Sharing a file must start straight from a tap.** iOS refuses `navigator.share` if the tap
   first waits on a slow download. The app therefore downloads the voucher PDF when the voucher
   screen opens, before the Share tap.
5. iOS can clear cached app files of an unused Home Screen app. This only means a slower first
   load; no data is lost because none is stored on the phone.
6. Push notifications (iOS 16.4+, installed only) are not part of this work.

---

## 4. Automatic booking vouchers

### 4.1 Behaviour
1. A booking is saved as **Confirmed**. In the same request, after the booking is committed,
   voucher version 1 is generated and stored. **A voucher failure never blocks or undoes the
   booking.** The booking shows "Voucher not ready, retry" and the error is logged without
   guest details.
2. **Regenerated** when a printed field changes: dates, unit, guest name, phone or count,
   source, total, OTA reference, or payment status (a payment recorded or voided).
   Property/business contact changes mark the vouchers of **upcoming** bookings as outdated;
   each is rebuilt the next time it is opened or shared. No mass rebuild.
3. **Cancelled or no-show:** a final version is made with the status shown as Cancelled, if
   the template has a status field.
4. **Versions are kept**, never overwritten: v1, v2, v3… Each records its reason ("dates
   changed"), who and when, plus a snapshot of the printed data. The activity log gets one
   entry per version, using the existing privacy rules (guest name and phone recorded as
   "changed" only). The booking and its history are untouched.
5. Generation is reproducible: the same snapshot always gives the same PDF, which tests rely on.

### 4.2 Voucher data (draft, to be checked against the owner's template)
| Field | Source | Exists? |
|---|---|---|
| Booking reference | `calendar_entries.number` → `LV-1001` | ✅ (unique per business, DB-enforced) |
| Business name, phone, email, GSTIN | `businesses` | name only → **add nullable columns** |
| Property name, address, map link, logo, caretaker phone | `properties` | ✅ |
| Check-in/out date and time, nights | booking dates + property times, in property local time | ✅ |
| Guest name, phone, guest count | booking (later the linked guest) | ✅ |
| Unit name and type | `units` | ✅ |
| Booked via, OTA reference | `source` ✅; OTA reference → **new optional column** | partly |
| Booked on | `created_at` shown in property local time | ✅ |
| Total, received, balance, payment status | booking total + **payments** | needs payments |
| Cancellation policy, house rules | property text | rules ✅; policy → **new optional column** |
| GST lines | only when business GST is enabled and configured (finance milestone); otherwise not printed | later |

**Payment status rules:** Paid in full / Part paid (₹X received, ₹Y due) / Not paid. OTA
bookings get an owner-chosen label such as "Prepaid via Airbnb" (open decision D6).
**A voucher is not a tax invoice.** If the template has room for it, this is stated on it;
wording to be approved by the owner.

### 4.3 PDF engine (server-side, recommended)
Server-side, so every phone gets the same file, a copy of what was shared is kept, and the
same engine later makes receipts and invoices (FR-F4).

- If the template is a **fixed PDF page with empty areas**: draw the data onto the original
  page using `pypdf` and `reportlab` (both free, BSD). The design is then identical by
  construction.
- If the template is an **editable design** (Word/Canva/HTML): rebuild the layout exactly with
  `reportlab`, with bundled fonts and the owner's colours, checked by a side-by-side visual
  comparison the owner signs off.
- Pick one after seeing the template. WeasyPrint is not recommended: it needs native GTK
  libraries that are hard to install on the Windows development machine.
- Long names, addresses and policies are tested to wrap or shrink within their boxes, never
  overflowing. ₹ amounts use Indian grouping (₹1,23,456.00).
- Hindi on the voucher is **not** included (PRD needs Hindi for messages). The reportlab
  library does not lay out Devanagari correctly, so Hindi would need a different approach.

### 4.4 Storage and access
- PDFs are stored privately like photos (local disk in development; production storage is still
  an open decision), keyed by business/booking/version.
- They are served only through a signed-in, property-scoped endpoint (`404` when out of scope),
  with `Cache-Control: no-store`.
- **Roles:** owner, manager and reception can view and share the latest version. Only owner
  and manager see older versions. Housekeeping has no access.

### 4.5 Preview and sharing
- **Preview:** the PDF opens in a page in the app (iOS shows it natively). The phone layout has
  a sticky bar with **Share** · **WhatsApp** · **Download**.
- **Share (iPhone, Android):** `navigator.share({ files: [voucher.pdf] })` opens the system
  share sheet with WhatsApp, Mail, Files and more. The PDF is downloaded beforehand (iOS
  limitation 4).
- **WhatsApp button:** on phones it uses the same file share (WhatsApp appears in the sheet).
  Where file sharing is not supported (most desktop browsers), the PDF is downloaded and
  WhatsApp opens with a ready-made message to the guest's number
  (`https://wa.me/91XXXXXXXXXX?text=…`). The owner then attaches the file. Click-to-chat cannot
  attach a file; this is a WhatsApp limit, not a bug.
- **Not proposed by default:** a public "view voucher" link for guests. It would put guest data
  behind a link that can be forwarded. If wanted (decision D4): unguessable token, expiry of a
  few days, rate-limited, logged, and the owner can revoke it.

---

## 5. Quick Actions and 2–3 minute daily operations

### 5.1 Quick Actions
Reached from the **centre + tab** on phones and from a **button row at the top of Overview** on
every size. Five actions, each a single bottom sheet (phone) or dialog (desktop) with one sticky
Save button:

| Action | Opens with | Done when |
|---|---|---|
| Add booking | §5.2 | booking saved → voucher screen with Share |
| Record payment | pick a booking (arriving today / in-house / due first; search by name, phone, LV number) | payment saved → booking balance and voucher updated |
| Add expense | amount field focused | expense saved → toast, back to Overview |
| View/share voucher | the same booking picker, newest first | share sheet opened |
| Block dates | unit, dates, reason chips | dates blocked |

Actions a role may not do are hidden (and still refused by the API).

### 5.2 Quick Add Booking (one screen, one hand)
Required: **unit, check-in, nights, guest name, source.** Everything else is prefilled or
optional.
- **Property and unit:** remembers the last one used on this device. Chips show only units
  **free** for the chosen dates (existing availability API). If only one is free, it is
  preselected.
- **Dates:** check-in chips *Today · Tomorrow · Pick date*, then a **nights stepper**
  (default 1). This replaces the second date picker; check-out is shown, not typed.
- **Guest:** name, then phone (numeric keypad, Indian format check). Once Guests exist, a phone
  number already on file fills in the name and shows "returning guest, 3 stays".
- **Booked via:** source chips, last used first.
- **Total:** prefilled as unit rate × nights; editable. Never guessed when the unit has no rate.
- **Advance received (optional):** amount + mode chips (UPI, cash, card, bank; last used
  first). Saved as a real payment record in the **same database transaction** as the booking.
- **More details** (folded): guest count (default 2, capped at unit capacity), OTA reference,
  notes.
- **After saving:** a success screen with the voucher preview and **Share on WhatsApp** as the
  main button. Booking, payment, calendar, availability, guest history, voucher and Overview
  figures all update from that one save, so nothing is typed twice.
- Overlap is still refused by the database. The error names the clash and offers the free
  units.

**Remembered choices** (property, unit, source, payment mode, expense category) are kept in
this device's browser storage, wrapped so that blocked storage just means no defaults. They are
conveniences, not data.

### 5.3 Quick Record Payment and Quick Add Expense
- **Payment:** booking → amount (**prefilled with the balance**) → mode (remembered) → Save.
  Date defaults to today (property local time); reference optional. Records who recorded it
  (FR-F1). Voiding instead of deleting (PRD 8.2 soft delete), owner/manager, with a reason,
  logged.
- **Expense:** amount (focused) → category chips (recent first) → property (remembered) → Save.
  Date defaults to today; note and **bill photo** (`capture` opens the camera) are optional.
  Bill photos are stored privately and re-encoded (location removed) like existing photos.

### 5.4 Overview (all properties) additions
Quick Actions row; Today strip with real figures: arrivals, departures, vacant tonight,
**collected today**, **pending balances**, **spent today**. Each card is tappable (PRD 3.2).
Money figures are shown only to roles allowed to see finance. Totals respect property scope.
One summary request replaces the current one-request-per-property loading on this screen.

### 5.5 Data model changes (additive only)
| Change | Detail |
|---|---|
| `payments` (new table) | business, property, booking (composite same-business FKs, as in M1), amount > 0, mode, paid_on (local date), reference, recorded_by, created_at, voided_at/by/reason. |
| `expenses` (new table) | business, property, category, amount > 0, spent_on, note, bill photo key, created_by, voided_at/by/reason. |
| `booking_vouchers` (new table) | business, booking, version (unique per booking), reason, data snapshot (JSON), file key, SHA-256, created_by, created_at, stale flag. |
| `businesses` + nullable columns | contact phone, contact email, legal name, GSTIN (GST stays off until configured). |
| `properties` + nullable column | cancellation policy text. |
| `calendar_entries` + nullable column | OTA reference (e.g. PNR). |
| Guests | as already planned in Milestone 4 (phone match, stay history). |

Every migration is backed up first, the backup is restored and compared, then the migration is
applied, as was done for Migration 0004. Existing rows are unchanged.

### 5.6 Permissions (confirm; the PRD table is hard to read in places)
| Action | Owner | Manager | Reception | Housekeeping |
|---|---|---|---|---|
| Quick Add Booking | ✅ | ✅ assigned | ✅ (PRD 5.1) | ❌ |
| Record payment / advance | ✅ | ✅ assigned | **? (D3)** PRD 5.1 says reception records the advance | ❌ |
| Void payment | ✅ | ✅ assigned | ❌ | ❌ |
| Add expense | ✅ | **? (D3)** | ❌ | ❌ |
| View/share voucher | ✅ | ✅ assigned | ✅ assigned | ❌ |
| Block dates | ✅ | ✅ | ❌ (current rule) | ❌ |
| Money on Overview | ✅ | ✅ assigned | ❌ | ❌ |

---

## 6. Updated milestone sequence

The current next step is Milestone 4 (Guests). Proposed order: put the daily-workflow pieces
first and keep everything else as planned.

| # | Milestone | Contents | Acceptance |
|---|---|---|---|
| ✅ | 1–3 | Built. Owner review of M3 pending. | — |
| **4A** | **Mobile shell, PWA, Quick Add Booking** | Bottom tabs, Quick Actions sheet (Add booking, View/share voucher†, Block dates), new Quick Add Booking, sticky action bars, PNG icons, iOS meta tags, service worker, install help, HTTPS device testing, Playwright test suite. Frontend almost entirely; **no migration**. | Booking in ≤ 8 taps (not counting typing) at 360–440px; no sideways scrolling; installs on the owner's iPhone. |
| **4B** | **Payments, expenses and today's money** (from M5: FR-F1, F2, F7) | `payments`, `expenses`, advance at booking, Quick Record Payment, Quick Add Expense, balance on bookings, Overview money cards, void with reason. | Payment ≤ 4 taps, expense ≤ 5 taps; totals tie exactly to records; no double counting (DECISIONS finance rules). |
| **4C** | **Booking vouchers** (needs template) | Template inventory and sign-off first, then the PDF engine, versions, preview, share sheet, WhatsApp fallback, regeneration, audit. | Voucher matches the signed-off template; v2 after an edit, v1 kept; share works on a real iPhone. |
| **4D** | **Guests and stay workflow** (old M4) | Unchanged: guest matching by phone, history, notes, ID upload, check-in/out, unit status. Quick Add Booking gains phone lookup. | Old M4 acceptance, plus the **full daily routine ≤ 3 min** (§7.2). |
| 5 | Finance (rest) | Receipts (same PDF engine), extras, final bill, GST invoices, summary, OTA payouts. CA review. | As before. |
| 6–10 | Unchanged | Staff ops, communication, QR portal, Control Centre and reports, hardening. | As before. |

† Until 4C, "View/share voucher" is hidden rather than shown as a placeholder.

**Trade-off:** check-in/check-out and ID upload move later by three short milestones. 4C can
start as soon as the template arrives; if it is late, 4D can go first.

---

## 7. Tests: performance and usability

### 7.1 Viewports
| Device | CSS viewport | Notes |
|---|---|---|
| Small Android | 360×800 | minimum supported width |
| iPhone SE (3rd gen) | 375×667 | short screen, no Dynamic Island |
| iPhone 15/16 | 393×852 | |
| iPhone 17 | 402×874 | **to confirm** on a device |
| **iPhone 17 Pro Max** | **440×956** | **to confirm** on the owner's phone (Settings › Install shows the measured size) |
| iPad (portrait/landscape) | 768×1024 / 1024×768 | |
| Desktop | 1440×900, 1920×1080 | |
Each phone size is also tested sideways and with the on-screen keyboard open (the sticky bar
must stay visible).

### 7.2 Workflow acceptance tests
Automated in **Playwright** against the test database with fake data, in WebKit (closest to
Safari) and Chromium, at every phone size above plus desktop. Each test counts taps (every
click/tap step in the script = the minimum taps a person needs) and fails above budget.

| # | Workflow | Tap budget (excluding typing) | Human time target |
|---|---|---|---|
| T1 | New direct booking with UPI advance, from Overview, then share voucher | ≤ 10 (booking ≤ 8, share ≤ 2) | ≤ 45 s |
| T2 | Record payment for a booking with a balance | ≤ 4 | ≤ 15 s |
| T3 | Generate and share voucher for an existing booking | ≤ 3 in-app | ≤ 10 s |
| T4 | Edit booking dates → voucher v2 created, v1 kept, log entry | ≤ 6 | ≤ 30 s |
| T5 | Add expense with category, no photo | ≤ 5 | ≤ 20 s |
| T6 | Open app → all-property figures visible | 0 after launch | first screen < 3 s on simulated 4G |
| T7 | **Daily routine:** 2 bookings (1 direct with advance, 1 OTA), 2 vouchers shared, 2 payments, 2 expenses, check Overview | sum of above | **≤ 3 min** |

Also checked in each run: no sideways scrolling, every tappable thing ≥ 48px, contrast, focus
order, no outside network requests, and that each saved record appears on the calendar, booking,
Overview and log without a reload.

**Speed:** Lighthouse mobile run (local, simulated 4G and slow CPU) on Overview, Calendar and
Quick Add. Bundle size budget with screens split so each loads on first use (`React.lazy`).
Target from PRD 6.8: main screens < 3 s on 4G.

**Human timing (the real acceptance):** the owner runs T1–T7 on the iPhone 17 Pro Max, after
one practice run, using a stopwatch and a checklist that will be added to `docs/`. Machine
timings only catch slowdowns and do not replace this.

### 7.3 Real iPhone testing needs HTTPS (decision D5)
- **Recommended:** a local certificate (`mkcert`, free) installed once on the iPhone, the dev
  server on HTTPS on the home Wi-Fi, test database with fake data only. Nothing leaves the
  local network.
- Alternatives: a free tunnel service (sends traffic through a third party) or an early
  staging deployment (hosting is still undecided). Both need explicit approval.
- Playwright WebKit on Windows is **not** iPhone Safari. Results will be reported separately as
  "WebKit emulation" and "real iPhone"; only the second counts as verified on iPhone.

---

## 8. New dependencies (all free, need approval)
| Package | Where | Licence | Why |
|---|---|---|---|
| `reportlab` | backend | BSD | PDF drawing |
| `pypdf` | backend | BSD | only if the template is a fixed PDF |
| `@playwright/test` (+ WebKit/Chromium browsers, downloaded from Microsoft's CDN) | frontend dev | Apache-2.0 | device tests, tap counts |
| `mkcert` | dev machine tool | BSD | HTTPS for real-iPhone testing |
| Lighthouse (run with `npx`, not added to the project) | dev only | Apache-2.0 | speed checks |

No paid services. The WhatsApp API stays unused; click-to-chat and the share sheet are used.

---

## 9. Owner decisions needed
- **D1. Voucher template.** Confirm that `Hotelier Voucher.pdf` (Goibibo host voucher) is
  **not** the template, and send the Livoraa Stays template, ideally editable source + PDF with
  made-up data. Milestone 4C cannot start without it.
- **D2. Milestone order.** Approve 4A → 4B → 4C → 4D (§6), or keep Guests first.
- **D3. Permissions.** Can reception record payments (PRD 5.1 suggests yes)? Can managers add
  expenses?
- **D4. Guest voucher link.** Share the PDF file only (recommended), or also a public
  expiring link?
- **D5. iPhone testing.** `mkcert` on the home network (recommended), a tunnel, or staging?
- **D6. OTA payment wording** on vouchers (e.g. "Prepaid via Airbnb") and expense categories
  (proposed: Cleaning, Laundry, Utilities, Repairs, Supplies, Staff, Commission, Other).
- **D7. Dependencies** in §8.
- **D8. Business details** for the voucher (contact phone, email, legal name, GSTIN if any).
  These will be entered in Settings, not seeded.

## 10. Risks and limits
- Voucher fidelity depends on the template's format; a scanned image template would have to be
  rebuilt by hand.
- iOS behaviour (share sheet, keyboard, standalone sign-in) can change between iOS versions.
  It is verified only on the owner's device and iOS version.
- "2–3 minutes" depends on typing speed and network. Tap budgets are guaranteed by tests; time
  is confirmed by the owner's timed runs.
- Production storage and hosting are still undecided. Vouchers and bill photos use local
  private storage until then.
