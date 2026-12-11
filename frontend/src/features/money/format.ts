import type { BookingSource, ExpenseCategory, PayMode, PaymentKind } from '../../lib/client'
import { SOURCE_LABEL } from '../bookings/format'

export const MODE_LABEL: Record<PayMode, string> = {
  upi: 'UPI',
  cash: 'Cash',
  card: 'Card',
  bank: 'Bank transfer',
}

export const KIND_LABEL: Record<PaymentKind, string> = {
  guest: 'From guest',
  channel: 'Channel payout',
  commission: 'Commission paid',
}

// Operating costs only. Commissions are recorded on bookings, so they are never counted twice.
export const CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  cleaning: 'Cleaning',
  laundry: 'Laundry',
  utilities: 'Utilities',
  repairs: 'Repairs',
  supplies: 'Supplies',
  staff: 'Staff',
  other: 'Other',
}

const CHANNELS: BookingSource[] = ['airbnb', 'makemytrip', 'booking_com', 'agoda', 'goibibo']

/** The channel that collects for this booking, if any: "Airbnb". */
export const channelOf = (source: BookingSource | null) =>
  source && CHANNELS.includes(source) ? SOURCE_LABEL[source] : undefined

/** Rupee text with two decimals, done in paise so no float noise creeps in. */
export function minus(a: string, b: string): string {
  return ((Math.round(Number(a) * 100) - Math.round(Number(b) * 100)) / 100).toFixed(2)
}

/** "2500.00" becomes "2500" for a form field, "2500.50" stays. */
export const plain = (amount: string) => amount.replace(/\.00$/, '')

/** Is this a usable rupee amount (more than zero, at most two decimals)? */
export const isAmount = (text: string) =>
  /^\d{1,8}(\.\d{1,2})?$/.test(text.trim()) && Number(text) > 0
