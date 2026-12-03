import { useState } from 'react'
import { Pencil, SearchX, UserX, X } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { api, type AuditEntry, type Entry } from '../../lib/client'
import { useAction, useLoad, useUnits } from '../../lib/hooks'
import { unitHref } from '../../lib/router'
import { Button } from '../../ui/Button'
import { ConfirmButton, Dialog } from '../../ui/Dialog'
import { TextField } from '../../ui/Field'
import { Badge, Card, EmptyState, ErrorNote, Fact, PageHeader, Skeleton } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { actionLabel, changesIn, formatTime } from '../activity/describe'
import { rupees } from '../properties/format'
import { BookingForm } from './BookingForm'
import {
  BOOKING_STATUS,
  BOOKING_TONE,
  showDates,
  showDay,
  showNights,
  SOURCE_LABEL,
  todayIn,
} from './format'

export function BookingDetail({ id }: { id: string }) {
  const { can, properties } = useWorkspace()
  const booking = useLoad<Entry>(`/bookings/${encodeURIComponent(id)}`)
  const history = useLoad<AuditEntry[]>(`/bookings/${encodeURIComponent(id)}/history`)
  const units = useUnits(properties?.map((p) => p.id))
  const [open, setOpen] = useState<'edit' | 'cancel'>()
  const { busy, error, run } = useAction()
  const toast = useToast()
  const e = booking.data

  if (!e) {
    return (
      <Card>
        {booking.error ? (
          <EmptyState
            icon={SearchX}
            title="This booking could not be opened"
            action={
              <a className="btn btn-secondary" href="#/bookings">
                All bookings
              </a>
            }
          >
            {booking.error}
          </EmptyState>
        ) : (
          <Skeleton />
        )}
      </Card>
    )
  }

  const property = properties?.find((p) => p.id === e.property_id)
  const unit = units.data?.find((u) => u.id === e.unit_id)
  const open_ = e.status === 'confirmed' || e.status === 'checked_in'
  const manage = can('booking.manage') && e.status === 'confirmed'
  const reload = () => {
    setOpen(undefined)
    booking.reload()
    history.reload()
  }
  return (
    <>
      <PageHeader
        title={e.guest_name ?? 'Booking'}
        subtitle={`${e.reference} · ${showDates(e)} · ${showNights(e)}`}
        badge={<Badge tone={BOOKING_TONE[e.status]}>{BOOKING_STATUS[e.status]}</Badge>}
      >
        {manage && (
          <Button icon={X} className="btn-danger-text" onClick={() => setOpen('cancel')}>
            Cancel booking
          </Button>
        )}
        {manage && property && e.start_date <= todayIn(property.timezone) && (
          <ConfirmButton
            label="No-show"
            icon={UserX}
            title="Mark as no-show?"
            body="Use this when the guest never arrived. The dates become free, and this cannot be undone."
            confirmLabel="Mark as no-show"
            danger
            disabled={busy}
            onConfirm={() =>
              void run(async () => {
                await api('POST', `/bookings/${e.id}/no-show`)
                toast('Marked as no-show.')
                reload()
              })
            }
          />
        )}
        {open_ && can('booking.create') && (
          <Button
            variant="primary"
            icon={Pencil}
            disabled={!units.data}
            onClick={() => setOpen('edit')}
          >
            Edit
          </Button>
        )}
      </PageHeader>
      <ErrorNote text={error ?? units.error} />
      <Card title="Details">
        <dl className="facts facts-row">
          <Fact label="Check-in">
            {showDay(e.start_date, { weekday: 'short' })}
            {property?.checkin_time && `, from ${property.checkin_time.slice(0, 5)}`}
          </Fact>
          <Fact label="Check-out">
            {showDay(e.end_date, { weekday: 'short' })}
            {property?.checkout_time && `, by ${property.checkout_time.slice(0, 5)}`}
          </Fact>
          <Fact label="Property">{property?.name}</Fact>
          <Fact label="Unit">
            {unit && <a href={unitHref(e.property_id, e.unit_id)}>{unit.name}</a>}
          </Fact>
          <Fact label="Guests">{e.guests_count}</Fact>
          <Fact label="Phone">
            {e.guest_phone && <a href={`tel:${e.guest_phone}`}>{e.guest_phone}</a>}
          </Fact>
          <Fact label="Booked through">{SOURCE_LABEL[e.source ?? 'other']}</Fact>
          <Fact label="Total">{e.total_amount && rupees(e.total_amount)}</Fact>
          <Fact label="Reason for cancelling">{e.reason}</Fact>
        </dl>
        {e.notes && (
          <div>
            <h3>Notes</h3>
            <p className="preserve">{e.notes}</p>
          </div>
        )}
      </Card>
      <Card title="History">
        <ErrorNote text={history.error} />
        {!history.data && !history.error && <Skeleton />}
        <ul className="list">
          {history.data?.map((r) => (
            <li key={r.id}>
              <span className="block">{actionLabel(r.action)}</span>
              {changesIn({ ...r, names: {} }).map((c) => (
                <span key={c.label} className="block secondary">
                  {c.label}: {c.before !== undefined && `${c.before} → `}
                  {c.after ?? 'changed'}
                </span>
              ))}
              <span className="hint">
                {r.actor_name ?? 'System'} · {formatTime(r.created_at)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {open === 'edit' && properties && units.data && (
        <BookingForm
          properties={properties}
          units={units.data}
          entry={e}
          onClose={() => setOpen(undefined)}
          onSaved={reload}
        />
      )}
      {open === 'cancel' && (
        <CancelDialog id={e.id} onClose={() => setOpen(undefined)} onDone={reload} />
      )}
    </>
  )
}

function CancelDialog({
  id,
  onClose,
  onDone,
}: {
  id: string
  onClose: () => void
  onDone: () => void
}) {
  const [reason, setReason] = useState('')
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <Dialog title="Cancel this booking?" onClose={onClose}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            await api('POST', `/bookings/${id}/cancel`, { reason: reason.trim() || null })
            toast('Booking cancelled.')
            onDone()
          })
        }}
      >
        <p className="secondary">
          The dates become free. The booking stays in the list under Cancelled, and this cannot be
          undone.
        </p>
        <TextField label="Reason (optional)" value={reason} onChange={setReason} maxLength={500} />
        <ErrorNote text={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Keep booking</Button>
          <Button type="submit" variant="danger" busy={busy}>
            Cancel booking
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
