/**
 * Choices remembered on this device, per person, so the next entry starts where the last one
 * ended. Only conveniences: never guest details or money. Blocked storage just means no defaults.
 */
export interface Remembered {
  propertyId?: string
  unitId?: string
  source?: string
  /** How money was last paid or received (a method, never an amount). */
  payMode?: string
  expenseMode?: string
  expensePropertyId?: string
}

const key = (userId: string) => `livoraa:quick:${userId}`

export function recall(userId: string): Remembered {
  try {
    const raw = localStorage.getItem(key(userId))
    const value: unknown = raw ? JSON.parse(raw) : {}
    if (!value || typeof value !== 'object') return {}
    const text = (v: unknown) => (typeof v === 'string' ? v : undefined)
    const r = value as Record<string, unknown>
    return {
      propertyId: text(r.propertyId),
      unitId: text(r.unitId),
      source: text(r.source),
      payMode: text(r.payMode),
      expenseMode: text(r.expenseMode),
      expensePropertyId: text(r.expensePropertyId),
    }
  } catch {
    return {}
  }
}

export function remember(userId: string, choices: Remembered) {
  try {
    localStorage.setItem(key(userId), JSON.stringify({ ...recall(userId), ...choices }))
  } catch {
    // Storage blocked (private browsing): the next entry simply starts without defaults.
  }
}

/** Bookings, blocks or other dated entries changed: screens showing them load again. */
export const ENTRIES_CHANGED = 'livoraa:entries-changed'
export const announceEntriesChanged = () => window.dispatchEvent(new Event(ENTRIES_CHANGED))

/** A payment or expense was saved or voided: money figures load again. */
export const MONEY_CHANGED = 'livoraa:money-changed'
export const announceMoneyChanged = () => window.dispatchEvent(new Event(MONEY_CHANGED))
