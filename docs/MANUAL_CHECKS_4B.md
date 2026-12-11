# Milestone 4B and past stays — owner checks on a real iPhone

The automated browser tests run on a Windows PC. Playwright's WebKit there has **no date picker**
(the date field falls back to typing), so the iPhone's own date picker can only be checked here.
Use made-up guest names, on your home Wi-Fi as for 4A (docs/MANUAL_CHECKS_4A.md, "Opening the app
on your iPhone"). Write ✅ / ❌ and a note next to each line, and time steps marked ⏱.

**Important:** these checks need the 4B database update on the database you test against. Until
the owner approves applying it to the live database, run them against a copy (see the 4B report).

## Rehearsal copy (2026-12-11)
- `livoraa_os_rehearsal` = restore of `backups/livoraa_os-20261210-191235.dump` (verified identical
  to live, row by row) with migration 0005 applied. The live database stays at 0004.
- iPhone: Safari › `http://<PC Wi-Fi address>:5174` (port **5174** = rehearsal; the live app is on
  5173 and only on the PC). Sign in with your usual login: the copy has the same accounts.
- The copy holds the live entries: leave them alone and add only made-up test bookings. To test
  reception, add a made-up reception person under Team in the copy.
- If the PC restarts, start the copy again in two PowerShell windows, from the repo root:

```powershell
# Window 1: API on 8001, rehearsal database only
# Reads backend\.env, switches the database to the copy, checks what the app itself will use,
# and aborts unless that is livoraa_os_rehearsal. (DATABASE_URL lives in backend\.env only.)
Set-Location 'C:\Users\parth\Downloads\LIVORAA-OS-Claude-Code-Starter (4)\livoraa-os-starter\backend'; $line = Get-Content .env | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1; if (-not $line) { throw 'DATABASE_URL not found in backend\.env - aborting' }; $url = ($line -replace '^\s*DATABASE_URL\s*=\s*', '').Trim().Trim('"', "'"); $env:DATABASE_URL = $url -replace '/livoraa_os(\?|$)', '/livoraa_os_rehearsal$1'; $db = "$(.\.venv\Scripts\python.exe -c 'from app.core.config import get_settings; print(get_settings().database_url.path)')".Trim(); if ($db -ne '/livoraa_os_rehearsal') { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue; throw "Effective database is '$db', not /livoraa_os_rehearsal - aborting" }; Write-Host "Effective database: $db"; .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

```powershell
# Window 2: the built app on 5174, on Wi-Fi
cd frontend
pnpm build
$env:VITE_API_PROXY_TARGET = 'http://127.0.0.1:8001'
pnpm exec vite preview --host 0.0.0.0 --port 5174 --strictPort
```

## Past stays and the date picker

| # | Check | Expected | Result |
|---|---|---|---|
| 1 | + › Add booking | **Check-in** shows today's date, **Check-out** tomorrow's; neither field is blank or squashed | |
| 2 | Tap Check-in | The iPhone date picker opens | |
| 3 | In the picker, go back about 10 days and choose a day | Check-in shows that day; Check-out moves with it (same number of nights) | |
| 4 | Tap Check-out and choose a different later day | Check-out shows it; Nights updates | |
| 5 | Look under the dates | Green note "Past stay — entered late…" | |
| 6 | Choose a unit, type a name, Save | Booking saved; the success screen says "Past stay — entered late" | |
| 7 | Open the booking | Shows the stay dates, the note, and **Entered** with today's date and time | |
| 8 | Bookings › Upcoming, then Completed | Not in Upcoming; listed under Completed with the label | |
| 9 | Add booking again with the same unit and dates | That unit shows **Booked** and cannot be chosen; the past-stay note is separate | |
| 10 | Set Check-out before Check-in, Save | "Check-out must be after check-in." Nothing is saved | |
| 11 | Edit the past booking, change both dates, Save | New dates shown | |
| 12 | Turn the phone sideways on the form | Both date fields still usable | |

## Payments

| # | Check | Expected | Result |
|---|---|---|---|
| 13 | Make a booking with a total of ₹5,000 | Saved | |
| 14 | ⏱ + › Record payment › the booking › change amount to 2000 › Save | Saved; balance ₹3,000 | |
| 15 | The amount field | Number keypad with a decimal point | |
| 16 | ⏱ Record payment again, same booking, keep ₹3,000, Save | "Paid in full" | |
| 17 | Record ₹3,000 again on another booking, twice | Second time asks "Is this a second payment?" before saving | |
| 18 | Booking page › Money | Booking amount, Received, Balance, Commission, Net to you; each payment with who recorded it | |
| 19 | Void one payment with a reason | Crossed out with your name and reason; totals go down | |
| 20 | Airbnb booking: Record payment › Payout from Airbnb › received 4250 | Commission kept back fills in 750; saved | |

## Expenses and Overview

| # | Check | Expected | Result |
|---|---|---|---|
| 21 | ⏱ + › Add expense › 450 › Laundry › (property) › Save | "Expense of ₹450.00 added." | |
| 22 | Add another expense | The property and method are already chosen | |
| 23 | Home | Money in today, Spent today and Balances due show the right figures | |
| 24 | Tap Balances due | Bookings, Balance due tab | |
| 25 | More › Money | Payments and Expenses with totals that match the entries | |
| 26 | Sign in as reception (if you have a test login) | Record payment works; no Add expense, no Money, no commission | |

Please send back the results and the times for 14, 16 and 21.
