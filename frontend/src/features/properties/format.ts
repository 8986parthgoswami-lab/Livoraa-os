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
