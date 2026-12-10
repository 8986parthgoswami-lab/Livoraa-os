import type { BookingSource, Entry, EntryStatus } from '../../lib/client'
import type { Tone } from '../../ui/Layout'
import { count, indianPhoneProblem } from '../properties/format'

export const SOURCE_LABEL: Record<BookingSource, string> = {
  direct: 'Direct',
  whatsapp: 'WhatsApp',
  phone: 'Phone',
  airbnb: 'Airbnb',
  booking_com: 'Booking.com',
  makemytrip: 'MakeMyTrip',
  goibibo: 'Goibibo',
  agoda: 'Agoda',
  other: 'Other',
}

export const BOOKING_STATUS: Record<EntryStatus, string> = {
  confirmed: 'Confirmed',
  checked_in: 'Checked in',
  checked_out: 'Checked out',
  cancelled: 'Cancelled',
  no_show: 'No-show',
}

export const BOOKING_TONE: Record<EntryStatus, Tone> = {
  confirmed: 'success',
  checked_in: 'info',
  checked_out: 'neutral',
  cancelled: 'danger',
  no_show: 'warning',
}

// Hotel dates are calendar days such as "2026-12-03", never moments in time, so the arithmetic is
// done in UTC and no time zone can shift a day.
const utc = (day: string) => new Date(`${day}T00:00:00Z`)

export function addDays(day: string, n: number): string {
  const d = utc(day)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const nightsBetween = (start: string, end: string) =>
  Math.round((utc(end).getTime() - utc(start).getTime()) / 86_400_000)

export const isDay = (text: string) =>
  /^20\d{2}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(utc(text).getTime())

/** Today's date where the property is. */
export const todayIn = (timezone: string, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)

export const showDay = (day: string, options: Intl.DateTimeFormatOptions = {}) =>
  utc(day).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...options,
    timeZone: 'UTC',
  })

export const showNights = (e: { start_date: string; end_date: string }) =>
  count(nightsBetween(e.start_date, e.end_date), 'night')

export const showDates = (e: { start_date: string; end_date: string }) =>
  `${showDay(e.start_date)} – ${showDay(e.end_date)}`

export function entryTitle(e: Entry): string {
  if (e.kind === 'booking') return e.guest_name ?? 'Booking'
  if (e.kind === 'block') return e.reason ?? 'Blocked'
  return `${SOURCE_LABEL[e.source ?? 'other']} calendar`
}

/** The color group of a calendar bar. Text always says the same thing. */
export function barTone(e: Entry): string {
  if (e.kind === 'block') return 'block'
  if (e.source === 'airbnb') return 'airbnb'
  if (e.source === 'direct' || e.source === 'whatsapp' || e.source === 'phone') return 'direct'
  return e.source === 'other' ? 'other' : 'ota'
}

/** Guests may come from abroad, so any number with a country code is fine. */
export function guestPhoneProblem(text: string): string {
  return /^\+[1-9]\d{7,14}$/.test(text.replace(/[\s\-()]/g, '')) ? '' : indianPhoneProblem(text)
}
