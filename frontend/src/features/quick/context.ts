import { createContext, useContext } from 'react'
import { Ban, CalendarPlus, type LucideIcon } from 'lucide-react'
import type { Place } from '../bookings/BookingForm'

export type QuickKind = 'booking' | 'block'

export interface QuickAction {
  id: QuickKind
  label: string
  detail: string
  icon: LucideIcon
  needs: string
}

// Record payment, Add expense (Milestone 4B) and View/share voucher (4C) join this list when they
// are built. Until then they are not shown at all.
export const ACTIONS: QuickAction[] = [
  {
    id: 'booking',
    label: 'Add booking',
    detail: 'Guest, unit and dates on one screen',
    icon: CalendarPlus,
    needs: 'booking.create',
  },
  {
    id: 'block',
    label: 'Block dates',
    detail: 'Repairs, owner stay or other reasons',
    icon: Ban,
    needs: 'booking.manage',
  },
]

export interface Quick {
  /** The actions this person may use. */
  actions: QuickAction[]
  open: (kind: QuickKind | 'menu', place?: Place) => void
}

export const QuickContext = createContext<Quick>({ actions: [], open: () => undefined })
export const useQuick = () => useContext(QuickContext)
