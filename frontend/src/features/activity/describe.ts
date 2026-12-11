import {
  ROLE_LABEL,
  type AuditEntry,
  type BookingSource,
  type EntryStatus,
  type Role,
  type UnitKind,
  type UnitStatus,
} from '../../lib/client'
import { BOOKING_STATUS, showDay, SOURCE_LABEL } from '../bookings/format'
import { KIND_LABEL, STATUS_LABEL, rupees } from '../properties/format'

const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.login_failed': 'Failed sign-in attempt',
  'auth.password_changed': 'Changed their password',
  'business.created': 'Business created',
  'business.updated': 'Updated the business details',
  'voucher.generated': 'Opened the booking voucher',
  'city.created': 'Added a city',
  'city.updated': 'Updated a city',
  'property.created': 'Added a property',
  'property.updated': 'Updated a property',
  'unit.created': 'Added a unit',
  'unit.updated': 'Updated a unit',
  'unit.status_changed': 'Changed a unit’s status',
  'unit.qr_replaced': 'Replaced a QR code',
  'photo.added': 'Added a photo or logo',
  'photo.deleted': 'Deleted a photo',
  'team.member_added': 'Added a team member',
  'team.member_updated': 'Updated a team member',
  'booking.created': 'Added a booking',
  'booking.updated': 'Updated a booking',
  'booking.cancelled': 'Cancelled a booking',
  'booking.no_show': 'Marked a booking as no-show',
  'booking.alert': 'Outside calendar no longer matches a booking',
  'block.created': 'Blocked dates',
  'block.updated': 'Changed blocked dates',
  'block.cancelled': 'Unblocked dates',
  'import.added': 'Outside calendar took dates',
  'import.changed': 'Outside calendar changed dates',
  'import.removed': 'Outside calendar freed dates',
  'import.conflict': 'Double booking found',
  'conflict.dismissed': 'Hid a calendar alert',
  'ical.feed_added': 'Added an outside calendar',
  'ical.feed_removed': 'Removed an outside calendar',
  'ical.link_replaced': 'Replaced a calendar link',
  'team.password_reset': 'Reset a team member’s password',
}

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

export const actionLabel = (action: string) => ACTION_LABEL[action] ?? action

export interface Change {
  label: string
  /** Missing for a newly added record, which has no old value. */
  before?: string
  /** Missing when only the fact of the change is recorded (private details). */
  after?: string
}

const FIELD_LABEL: Record<string, string> = {
  name: 'Name',
  full_name: 'Name',
  state: 'State',
  city_id: 'City',
  timezone: 'Time zone',
  is_active: 'Active',
  address: 'Address',
  map_link: 'Map link',
  caretaker_name: 'Caretaker name',
  caretaker_phone: 'Caretaker phone',
  checkin_time: 'Check-in from',
  checkout_time: 'Check-out by',
  checkin_instructions: 'Check-in instructions',
  house_rules: 'House rules',
  accent_color: 'Brand color',
  kind: 'Type',
  capacity: 'Number of guests',
  base_rate: 'Price per night',
  tax_rate: 'Tax rate',
  amenities: 'Amenities',
  status: 'Status',
  note: 'Status note',
  role: 'Role',
  email: 'Email',
  phone: 'Phone',
  property_ids: 'Properties',
  start_date: 'From',
  end_date: 'Until',
  guest_name: 'Guest name',
  guest_phone: 'Guest phone',
  guests_count: 'Number of guests',
  booking_source: 'Booked through',
  source: 'Booked through',
  total_amount: 'Total',
  notes: 'Notes',
  moved: 'Unit',
  reason: 'Reason',
  alert: 'Alert',
  dates: 'Dates',
  contact_phone: 'Phone',
  contact_email: 'Email',
  website: 'Website',
  instagram: 'Instagram',
  tagline: 'Tagline',
  locations_line: 'Locations line',
}

const ALERT_LABEL: Record<string, string> = {
  overlap: 'Double booking',
  removed_at_source: 'Removed from the outside calendar',
  dates_changed: 'Dates changed in the outside calendar',
}

function show(field: string, value: unknown, names: Record<string, string>): string {
  if (value === null || value === undefined || value === '') return 'Not set'
  if (Array.isArray(value)) {
    return value.length ? value.map((v) => names[String(v)] ?? String(v)).join(', ') : 'None'
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  const text = String(value)
  switch (field) {
    case 'start_date':
    case 'end_date':
      return showDay(text)
    case 'source':
    case 'booking_source':
      return SOURCE_LABEL[text as BookingSource] ?? text
    case 'alert':
      return ALERT_LABEL[text] ?? text
    case 'total_amount':
    case 'base_rate':
      return rupees(text)
    case 'tax_rate':
      return `${Number(text)}%`
    case 'status':
      return STATUS_LABEL[text as UnitStatus] ?? BOOKING_STATUS[text as EntryStatus] ?? text
    case 'kind':
      return KIND_LABEL[text as UnitKind] ?? text
    case 'role':
      return ROLE_LABEL[text as Role] ?? text
    case 'checkin_time':
    case 'checkout_time':
      return text.slice(0, 5)
    default:
      return names[text] ?? text
  }
}

const ADDED = new Set([
  'city.created',
  'property.created',
  'unit.created',
  'team.member_added',
  'booking.created',
  'booking.alert',
  'block.created',
  'conflict.dismissed',
  'ical.feed_added',
  'ical.feed_removed',
])
const SYNCED = new Set(['import.added', 'import.changed', 'import.removed', 'import.conflict'])
const CLOSED = new Set(['booking.cancelled', 'booking.no_show', 'block.cancelled'])
const EDITED = new Set([
  'business.updated',
  'city.updated',
  'property.updated',
  'unit.updated',
  'unit.status_changed',
  'team.member_updated',
  'booking.updated',
  'block.updated',
])

// The database returns fields in its own order; dates read best first, "From" before "Until".
const DATES = ['end_date', 'start_date']

export function changesIn(entry: AuditEntry): Change[] {
  const { action, details, names } = entry
  if (action === 'photo.added' || action === 'photo.deleted') {
    const kind = details.purpose === 'logo' ? 'Logo' : 'Photo'
    return [{ label: 'Type', after: details.replaced ? `${kind} (replaced the old one)` : kind }]
  }
  const fields = Object.entries(details).filter(
    // A status change's source says how it was made, not where a booking came from.
    ([field]) => field in FIELD_LABEL && !(field === 'source' && action === 'unit.status_changed'),
  )
  if (ADDED.has(action)) {
    return fields
      .sort(([a], [b]) => DATES.indexOf(b) - DATES.indexOf(a))
      .filter(([, value]) => value !== null && !(Array.isArray(value) && !value.length))
      .map(([field, value]) => ({ label: FIELD_LABEL[field], after: show(field, value, names) }))
  }
  if (SYNCED.has(action)) {
    const days = Array.isArray(details.dates) ? details.dates.map((d) => showDay(String(d))) : []
    const pairs = [days.slice(0, 2), days.slice(2)]
      .filter((p) => p.length)
      .map((p) => p.join(' – '))
    return [
      { label: 'Calendar', after: show('source', details.booking_source, names) },
      { label: 'Dates', before: pairs.length > 1 ? pairs[0] : undefined, after: pairs.at(-1) },
    ]
  }
  if (CLOSED.has(action)) {
    return typeof details.reason === 'string' ? [{ label: 'Reason', after: details.reason }] : []
  }
  if (!EDITED.has(action)) return []
  return fields.flatMap(([field, value]) => {
    const label = FIELD_LABEL[field]
    if (!Array.isArray(value) || value.length !== 2) return [{ label }]
    const before = show(field, value[0], names)
    const after = show(field, value[1], names)
    return before === after ? [] : [{ label, before, after }]
  })
}
