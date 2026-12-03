import {
  ROLE_LABEL,
  type AuditEntry,
  type Role,
  type UnitKind,
  type UnitStatus,
} from '../../lib/client'
import { KIND_LABEL, STATUS_LABEL, rupees } from '../properties/format'

const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.login_failed': 'Failed sign-in attempt',
  'auth.password_changed': 'Changed their password',
  'business.created': 'Business created',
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
}

function show(field: string, value: unknown, names: Record<string, string>): string {
  if (value === null || value === undefined || value === '') return 'Not set'
  if (Array.isArray(value)) {
    return value.length ? value.map((v) => names[String(v)] ?? String(v)).join(', ') : 'None'
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  const text = String(value)
  switch (field) {
    case 'base_rate':
      return rupees(text)
    case 'tax_rate':
      return `${Number(text)}%`
    case 'status':
      return STATUS_LABEL[text as UnitStatus] ?? text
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

const ADDED = new Set(['city.created', 'property.created', 'unit.created', 'team.member_added'])
const EDITED = new Set([
  'city.updated',
  'property.updated',
  'unit.updated',
  'unit.status_changed',
  'team.member_updated',
])

export function changesIn(entry: AuditEntry): Change[] {
  const { action, details, names } = entry
  if (action === 'photo.added' || action === 'photo.deleted') {
    const kind = details.purpose === 'logo' ? 'Logo' : 'Photo'
    return [{ label: 'Type', after: details.replaced ? `${kind} (replaced the old one)` : kind }]
  }
  const fields = Object.entries(details).filter(([field]) => field in FIELD_LABEL)
  if (ADDED.has(action)) {
    return fields
      .filter(([, value]) => value !== null && !(Array.isArray(value) && !value.length))
      .map(([field, value]) => ({ label: FIELD_LABEL[field], after: show(field, value, names) }))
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
