import type { UnitKind, UnitStatus } from '../../lib/client'
import type { Tone } from '../../ui/Layout'

export const KIND_LABEL: Record<UnitKind, string> = {
  room: 'Room',
  apartment_suite: 'Apartment / Suite',
}

export const STATUS_LABEL: Record<UnitStatus, string> = {
  vacant_ready: 'Vacant – Ready',
  occupied: 'Occupied',
  needs_cleaning: 'Needs Cleaning',
  cleaning: 'Cleaning',
  blocked: 'Blocked',
}

export const STATUS_TONE: Record<UnitStatus, Tone> = {
  vacant_ready: 'success',
  occupied: 'info',
  needs_cleaning: 'warning',
  cleaning: 'warning',
  blocked: 'danger',
}

export const options = <K extends string>(labels: Record<K, string>) =>
  Object.entries(labels) as [K, string][]

export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The API sends money as exact text such as "2499.50". */
export const rupees = (amount: string) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(amount))

/**
 * What is wrong with an Indian phone number, or an empty string. Stays within what the API accepts:
 * a mobile number with or without +91, or a landline with +91.
 */
export function indianPhoneProblem(text: string): string {
  const digits = text.replace(/[\s\-()]/g, '')
  if (digits === '' || /^(0?[6-9]\d{9}|\+91[2-9]\d{9})$/.test(digits)) return ''
  return 'Enter a 10-digit Indian mobile number, or +91 and the area code for a landline.'
}

/** Only the fields that differ, with empty text sent as null, so saves never undo others' edits. */
export function changedFields(
  before: Record<string, unknown>,
  after: Record<string, string>,
): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const [key, text] of Object.entries(after)) {
    const value = text.trim() === '' ? null : text.trim()
    if (value !== (before[key] ?? null)) out[key] = value
  }
  return out
}
