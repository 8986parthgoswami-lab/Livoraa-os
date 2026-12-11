# Milestone 4C — booking voucher: owner's checks on a real phone

These checks cover what automated tests cannot: a real iPhone's PDF viewer, Files, the share sheet and
WhatsApp. Use made-up guests only. Write the result next to each step (✅ / ❌ and what you saw).

Before starting: migration 0006 must be on the database the app uses (see DEV_LOG). On the plain-HTTP
home Wi-Fi setup the iPhone **cannot** show its share sheet for files from a web page, so step 6 shows
**Open PDF** instead of **Share**; steps 6b and 7 need HTTPS (`docs/SETUP.md`, HTTPS dev mode).

| # | Step | Expected |
|---|------|----------|
| 1 | Settings › **Business details**: enter phone, Instagram, website, tagline, locations line; Save | "Business details saved." Reopening Settings shows the same values |
| 2 | Open a confirmed booking with an amount and a payment | A **Documents** section under Money, with **Booking voucher** and **Open voucher** |
| 3 | Tap **Open voucher** | Within a few seconds the voucher appears (one page): your brand, guest, dates, nights, amounts, status |
| 4 | Compare it with `docs/refrence/livoraa-voucher-template.webp.jpeg` | Same layout and feel (photo and drawn logo not included); note anything you want changed |
| 5 | Tap **Download PDF** | iPhone asks to download; the file `…-voucher-LV-….pdf` opens in Files and looks the same |
| 6 | On HTTP: tap **Open PDF** | The PDF opens in Safari's viewer; its share button offers WhatsApp |
| 6b | On HTTPS: tap **Share** | The share sheet opens straight away with the PDF; WhatsApp is listed |
| 7 | Send it to yourself on WhatsApp | WhatsApp shows a PDF document with the right name; it opens and reads correctly |
| 8 | Edit the booking's guest name or record another payment, then open the voucher again | The new name / amounts are shown |
| 9 | Clear one business detail (for example Instagram), open the voucher | That item is simply missing; nothing made up |
| 10 | Money › **Vouchers**: search the guest's name, then an LV number; choose check-in dates | The booking is found; cancelled bookings never appear |
| 11 | A cancelled booking | Documents says "Not available for a cancelled or no-show booking" |
| 12 | Sign in as reception (if you use it) and open a booking of its property | Voucher opens; Settings has no Business details |
| 13 | Installed app (Home Screen), if installed | Steps 3 and 5 also work inside the installed app |
