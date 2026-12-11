# Milestone 4A — owner checks on a real iPhone

Automated tests ran in browsers on a Windows PC only. These checks need your iPhone 17 Pro Max.
Use made-up guest names. Write the result (✅ / ❌ plus a note) next to each line.

## Opening the app on your iPhone (home Wi-Fi, no HTTPS)

1. The PC and the iPhone must be on the **same Wi-Fi**.
2. On the PC, find its Wi-Fi address: in PowerShell run `ipconfig` and note **IPv4 Address** under
   your Wi-Fi adapter, for example `192.168.1.20`.
3. Create the file `frontend\.env.local` (it is never committed) containing one line:
   `DEV_HOST=0.0.0.0`
4. Start the database, API and app as usual (`docker compose up -d db`, `scripts\dev-backend.ps1`,
   `scripts\dev-frontend.ps1`). If the app was already running, stop it (Ctrl+C) and start it again.
   If Windows Firewall asks about Node.js, allow **Private networks** only.
5. On the iPhone, open **Safari** and go to `http://192.168.1.20:5173` (your own address).
6. Sign in with your normal LIVORAA login.

**Important:** this uses your **real local database**. Use made-up guest names, and cancel the test
bookings afterwards (booking page › Cancel). The app is reachable by any device on the same Wi-Fi
(sign-in still required), so do this only at home, and delete `frontend\.env.local` when finished.

**Without HTTPS some checks cannot pass yet.** Mark these as "needs HTTPS", not ❌:
- Step 2 may add a Home Screen icon, but iOS may treat it as a plain bookmark.
- Step 3 may still show Safari's address bar.
- Step 14 shows Safari's own "not connected" page, because the service worker only runs over HTTPS.

All other steps work over plain Wi-Fi.

## Checks

| # | Check | Expected | Result |
|---|---|---|---|
| 1 | Settings › Install on this phone | Shows the Share › Add to Home Screen steps and "440 × 956 points, 3× pixels" | |
| 2 | Add to Home Screen | Green "L" icon, name "LIVORAA" | |
| 3 | Open from the icon, sign in | Full screen, no Safari bar; bottom tabs Home, Calendar, +, Bookings, More | |
| 4 | Tab bar | Not hidden behind the home indicator; content scrolls behind it, last card fully reachable | |
| 5 | Tap + › Add booking | Full-screen form; **Save booking** visible at the bottom | |
| 6 | Tap into Guest name | Keyboard opens; Save booking still visible above the keyboard or reachable by scrolling | |
| 7 | Phone field | Number keypad appears | |
| 8 | Total field | Number keypad with a decimal point | |
| 9 | Make a booking with a stopwatch: + › Add booking › unit › name › Save | Under 45 seconds; note the time | |
| 10 | Make a second booking | Property and "Booked through" are remembered; first unit shows "Booked" | |
| 11 | Close the form | Home figures already show the new bookings | |
| 12 | Turn the phone sideways on the form | Still usable, nothing cut off | |
| 13 | Calendar tab, then tap a free day | The same quick form opens with that day | |
| 14 | Airplane mode, open the app | Opens and says "Cannot reach LIVORAA OS. Check your connection and try again."; no booking data shown | |

Please send back the results and the times from steps 9 and 10.

## Result — 2026-12-10 (reported by the owner)

- **Device:** iPhone 17 Pro Max, Safari, home Wi-Fi over plain HTTP. No HTTPS certificate installed.
- **All applicable checks passed.** Booking and mobile navigation were tested on the phone.
- **Outstanding, need HTTPS:** step 2 (Home Screen install as an app), step 3 (full screen without
  Safari's bar), step 14 (the app's own offline message).
- **Not recorded:** booking times for steps 9 and 10. The 45-second target is therefore
  **unconfirmed**, not passed. The screen size shown in step 1 was not reported, so 440 × 956 is
  still unconfirmed on the device.
