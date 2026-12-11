import { useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { useUnits } from '../../lib/hooks'
import { Dialog } from '../../ui/Dialog'
import { ErrorNote, Skeleton } from '../../ui/Layout'
import { BlockForm } from '../bookings/BookingForm'
import { QuickBooking } from './QuickBooking'
import { ACTIONS, QuickContext, useQuick, type QuickKind, type QuickPlace } from './context'
import { QuickExpense } from './QuickExpense'
import { QuickPayment } from './QuickPayment'
import { announceEntriesChanged } from './remember'

/** Holds the Quick Actions sheet and whichever quick form is open, for every screen. */
export function QuickHost({ children }: { children: ReactNode }) {
  const { can } = useWorkspace()
  const actions = ACTIONS.filter((a) => can(a.needs))
  const [shown, setShown] = useState<{ kind: QuickKind | 'menu'; place?: QuickPlace }>()
  const close = () => setShown(undefined)
  const open = (kind: QuickKind | 'menu', place?: QuickPlace) => setShown({ kind, place })
  return (
    <QuickContext value={{ actions, open }}>
      {children}
      {shown?.kind === 'menu' && (
        <Dialog title="Quick actions" onClose={close}>
          <ul className="quick-list">
            {actions.map(({ id, label, detail, icon: Icon }) => (
              <li key={id}>
                <button type="button" className="quick-item" onClick={() => open(id)}>
                  <span className="quick-icon">
                    <Icon size={22} aria-hidden="true" />
                  </span>
                  <span>
                    <strong className="block">{label}</strong>
                    <span className="hint">{detail}</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
      {shown?.kind === 'booking' && <QuickBooking place={shown.place} onClose={close} />}
      {shown?.kind === 'payment' && (
        <QuickPayment bookingId={shown.place?.bookingId} onClose={close} />
      )}
      {shown?.kind === 'expense' && <QuickExpense onClose={close} />}
      {shown?.kind === 'block' && <QuickBlock onClose={close} />}
    </QuickContext>
  )
}

function QuickBlock({ onClose }: { onClose: () => void }) {
  const { properties } = useWorkspace()
  const active = properties?.filter((p) => p.is_active)
  const units = useUnits(active?.map((p) => p.id))
  if (!active || !units.data) {
    return (
      <Dialog title="Block dates" onClose={onClose}>
        <ErrorNote text={units.error} />
        {!units.error && <Skeleton />}
      </Dialog>
    )
  }
  return (
    <BlockForm
      properties={active}
      units={units.data.filter((u) => u.is_active)}
      onClose={onClose}
      onSaved={() => {
        announceEntriesChanged()
        onClose()
      }}
    />
  )
}

/** The same actions as a row of buttons, for the top of Overview on every screen size. */
export function QuickRow() {
  const { actions, open } = useQuick()
  if (actions.length === 0) return null
  return (
    <nav className="quick-row" aria-label="Quick actions">
      {actions.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" className="quick-tile" onClick={() => open(id)}>
          <Icon size={22} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
