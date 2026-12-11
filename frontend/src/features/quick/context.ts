import { createContext, useContext } from 'react'
import { Ban, CalendarPlus, IndianRupee, ReceiptText, type LucideIcon } from 'lucide-react'
import type { Place } from '../bookings/BookingForm'

export type QuickKind = 'booking' | 'payment' | 'expense' | 'block'

/** Where a quick form starts: a calendar cell, or the booking a payment is for. */
export type QuickPlace = Place & { bookingId?: string }

export interface QuickAction {
  id: QuickKind
  label: string
  detail: string
  icon: LucideIcon
  needs: string
}

// View/share voucher (Milestone 4C) joins this list when it is built. Until then it is not shown.
export const ACTIONS: QuickAction[] = [
  {
    id: 'booking',
    label: 'Add booking',
    detail: 'Guest, unit and dates on one screen',
    icon: CalendarPlus,
    needs: 'booking.create',
  },
  {
    id: 'payment',
    label: 'Record payment',
    detail: 'Advance, balance or a channel payout',
    icon: IndianRupee,
    needs: 'payment.record',
  },
  {
    id: 'expense',
    label: 'Add expense',
    detail: 'Amount, category and property',
    icon: ReceiptText,
    needs: 'expense.manage',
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
  open: (kind: QuickKind | 'menu', place?: QuickPlace) => void
}

export const QuickContext = createContext<Quick>({ actions: [], open: () => undefined })
export const useQuick = () => useContext(QuickContext)
