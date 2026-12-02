import type { UnitKind, UnitStatus } from '../../lib/client'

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

/** The API sends money as exact text such as "2499.50". */
export const rupees = (amount: string) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(amount))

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
