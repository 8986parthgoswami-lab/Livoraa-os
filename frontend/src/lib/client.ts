// Typed client for the LIVORAA OS API. The session lives in an HttpOnly cookie, never in JS.

export type Role = 'owner' | 'manager' | 'reception' | 'housekeeping'
export type UnitKind = 'room' | 'apartment_suite'
export type UnitStatus = 'vacant_ready' | 'occupied' | 'needs_cleaning' | 'cleaning' | 'blocked'

export interface Me {
  id: string
  full_name: string
  role: Role
  business_name: string
  capabilities: string[]
  must_change_password: boolean
}

/** Brand and contact details printed on booking vouchers. Empty ones are left off. */
export interface Business {
  name: string
  contact_phone: string | null
  contact_email: string | null
  website: string | null
  instagram: string | null
  tagline: string | null
  locations_line: string | null
}

export interface City {
  id: string
  name: string
  state: string
}

export interface Property {
  id: string
  name: string
  city_id: string
  timezone: string
  is_active: boolean
  address: string | null
  map_link: string | null
  caretaker_name: string | null
  caretaker_phone: string | null
  checkin_time: string | null
  checkout_time: string | null
  checkin_instructions: string | null
  house_rules: string | null
  accent_color: string | null
}

export interface Unit {
  id: string
  property_id: string
  name: string
  kind: UnitKind
  is_active: boolean
  capacity: number | null
  base_rate: string | null
  tax_rate: string | null
  amenities: string[]
  status: UnitStatus
  status_note: string | null
  status_changed_at: string
}

export interface Photo {
  id: string
  unit_id: string | null
  purpose: 'photo' | 'logo'
}

export interface Qr {
  url: string
  svg: string
  ready_to_print: boolean
}

export interface Member {
  id: string
  full_name: string
  role: Role
  email: string | null
  phone: string | null
  is_active: boolean
  property_ids: string[]
}

export interface MemberCreated {
  member: Member
  temporary_password: string
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  manager: 'Manager',
  reception: 'Reception',
  housekeeping: 'Housekeeping',
}

export interface AuditEntry {
  id: number
  action: string
  entity_type: string
  actor_name: string | null
  actor_role: Role | null
  /** What was changed, for example "Garden House · 101". */
  subject: string | null
  details: Record<string, unknown>
  /** Names for the record IDs that appear in details. */
  names: Record<string, string>
  created_at: string
}

export type BookingSource =
  | 'airbnb'
  | 'makemytrip'
  | 'booking_com'
  | 'agoda'
  | 'goibibo'
  | 'direct'
  | 'whatsapp'
  | 'phone'
  | 'other'
export type EntryStatus = 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled' | 'no_show'

/** Anything that takes dates: a booking, blocked dates, or an event from an outside calendar. */
export interface Entry {
  id: string
  property_id: string
  unit_id: string
  kind: 'booking' | 'block' | 'import'
  status: EntryStatus
  start_date: string
  /** The day the guest leaves; that night is free. */
  end_date: string
  reference: string | null
  guest_name: string | null
  guest_phone: string | null
  guests_count: number | null
  source: BookingSource | null
  total_amount: string | null
  notes: string | null
  reason: string | null
  overlapping: boolean
  alert: 'overlap' | 'removed_at_source' | 'dates_changed' | null
  alert_dismissed: boolean
  /** Bookings only: gross received and what is still due (null when no amount is set). */
  received?: string | null
  balance?: string | null
  /** When the entry was saved (UTC), apart from the stay dates. */
  created_at: string
}

export type PaymentKind = 'guest' | 'channel' | 'commission'
export type PayMode = 'upi' | 'cash' | 'card' | 'bank'
export type ExpenseCategory =
  'cleaning' | 'laundry' | 'utilities' | 'repairs' | 'supplies' | 'staff' | 'other'

export interface Payment {
  id: string
  booking_id: string
  booking_reference: string | null
  guest_name: string | null
  property_id: string
  kind: PaymentKind
  amount: string
  /** Commission a channel kept back. Null for people who may not see commissions. */
  deducted: string | null
  mode: PayMode
  party: string | null
  paid_on: string
  reference: string | null
  note: string | null
  recorded_by_name: string | null
  created_at: string
  voided_at: string | null
  voided_by_name: string | null
  void_reason: string | null
}

export interface BookingMoney {
  total: string | null
  received: string
  balance: string | null
  commission: string | null
  net: string | null
  payments: Payment[]
}

export interface PaymentsPage {
  payments: Payment[]
  gross: string
  commission: string
  net: string
  more: boolean
}

export interface Expense {
  id: string
  property_id: string
  category: ExpenseCategory
  amount: string
  mode: PayMode
  spent_on: string
  note: string | null
  created_by_name: string | null
  created_at: string
  voided_at: string | null
  voided_by_name: string | null
  void_reason: string | null
}

export interface ExpensesPage {
  expenses: Expense[]
  total: string
  more: boolean
}

export interface MoneyToday {
  properties: {
    property_id: string
    day: string
    money_in: string
    spent: string
    due: string
    due_count: number
  }[]
  money_in: string
  spent: string
  due: string
  due_count: number
}

export interface CalendarPage {
  start: string
  end: string
  entries: Entry[]
}

export interface BookingsPage {
  bookings: Entry[]
  more: boolean
}

export interface BookingsSummary {
  arrivals: Entry[]
  departures: Entry[]
  open_bookings: number
}

export interface CalendarAlert {
  entry: Entry
  clashes: Entry[]
  external_start: string | null
  external_end: string | null
}

export interface Feed {
  id: string
  source: BookingSource
  host: string
  last_attempt_at: string | null
  last_success_at: string | null
  last_error: string | null
}

export interface UnitIcal {
  export_url: string
  reachable: boolean
  sync_minutes: number
  feeds: Feed[]
}

export class ApiError extends Error {
  readonly status: number
  /** A machine-readable reason, such as "possible_duplicate". */
  readonly code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const TIMEOUT_MS = 15000
const UPLOAD_TIMEOUT_MS = 120000
export const SIGNED_OUT = 'livoraa:signed-out'

function messageFrom(body: unknown): string {
  const detail =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>).detail : null
  if (typeof detail === 'string') return detail
  if (typeof detail === 'object' && detail !== null && 'message' in detail) {
    return String(detail.message)
  }
  if (Array.isArray(detail)) {
    const first: unknown = detail[0]
    if (typeof first === 'object' && first !== null && 'msg' in first) {
      return String(first.msg).replace(/^Value error, /, '')
    }
  }
  return 'Something went wrong. Please try again.'
}

function codeFrom(body: unknown): string | undefined {
  const detail =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>).detail : null
  return typeof detail === 'object' && detail !== null && 'code' in detail
    ? String(detail.code)
    : undefined
}

/**
 * A random ID made once per form, so the server saves a resent form only once. Works over plain
 * HTTP too, where iPhone Safari has no crypto.randomUUID.
 */
export function newKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  return send<T>(method, path, {
    type: body === undefined ? undefined : 'application/json',
    body: body === undefined ? undefined : JSON.stringify(body),
    timeout: TIMEOUT_MS,
  })
}

/** Send a picture as the raw request body. */
export async function upload(path: string, file: File): Promise<void> {
  await send('POST', path, {
    type: 'application/octet-stream',
    body: file,
    timeout: UPLOAD_TIMEOUT_MS,
  })
}

async function send<T>(
  method: string,
  path: string,
  content: { type?: string; body?: BodyInit; timeout: number },
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Livoraa-Request': '1',
        ...(content.type ? { 'Content-Type': content.type } : {}),
      },
      body: content.body,
      signal: AbortSignal.timeout(content.timeout),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach LIVORAA OS. Check your connection and try again.')
  }
  const data: unknown = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) {
    // Session ended elsewhere (expired, revoked): return to the sign-in screen.
    if (res.status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new Event(SIGNED_OUT))
    }
    throw new ApiError(res.status, messageFrom(data), codeFrom(data))
  }
  return data as T
}

const FILE_TIMEOUT_MS = 30000

/** A generated file, such as a voucher PDF, with the name the server gave it. */
export async function getFile(path: string): Promise<File> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { 'X-Livoraa-Request': '1' },
      signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach LIVORAA OS. Check your connection and try again.')
  }
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null)
    if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT))
    throw new ApiError(res.status, messageFrom(data), codeFrom(data))
  }
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'document.pdf'
  // The type comes from the server's header: share targets such as WhatsApp need it to be exact.
  const type = res.headers.get('Content-Type')?.split(';')[0] ?? 'application/octet-stream'
  return new File([await res.blob()], name, { type })
}

export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.'
}
