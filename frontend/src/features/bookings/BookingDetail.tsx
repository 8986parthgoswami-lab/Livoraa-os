import { useState } from 'react'
import { Ban, FileText, History, IndianRupee, Pencil, SearchX, UserX, X } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { api, type AuditEntry, type BookingMoney, type Entry, type Payment } from '../../lib/client'
import { useAction, useLoad, useReloadOn, useUnits } from '../../lib/hooks'
import { useQuick } from '../quick/context'
import { MONEY_CHANGED } from '../quick/remember'
import { VoidDialog } from '../money/Money'
import { VoucherSheet } from '../documents/VoucherSheet'
import { KIND_LABEL, MODE_LABEL } from '../money/format'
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
  lateEntry,
  showDates,
  showMoment,
  showDay,
  showNights,
  SOURCE_LABEL,
  todayIn,
} from './format'

export function BookingDetail({ id }: { id: string }) {
  const { can, properties } = useWorkspace()
  const booking = useLoad<Entry>(`/bookings/${encodeURIComponent(id)}`)
  const history = useLoad<AuditEntry[]>(`/bookings/${encodeURIComponent(id)}/history`)
  const money = useLoad<BookingMoney>(`/bookings/${encodeURIComponent(id)}/money`)
  const reloadMoney = () => {
    money.reload()
    history.reload()
  }
  useReloadOn(MONEY_CHANGED, reloadMoney)
  const quick = useQuick()
  const units = useUnits(properties?.map((p) => p.id))
  const [open, setOpen] = useState<'edit' | 'cancel' | 'voucher'>()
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
    money.reload()
  }
  const late = lateEntry(e, property?.timezone ?? 'Asia/Kolkata')
  return (
    <>
      <PageHeader
        title={e.guest_name ?? 'Booking'}
        subtitle={`${e.reference} · ${showDates(e)} · ${showNights(e)}`}
        badge={<Badge tone={BOOKING_TONE[e.status]}>{BOOKING_STATUS[e.status]}</Badge>}
      >
        {can('payment.record') && (
          <Button icon={IndianRupee} onClick={() => quick.open('payment', { bookingId: e.id })}>
            Record payment
          </Button>
        )}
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
      {late && (
        <p className="note note-late">
          <History size={16} aria-hidden="true" />
          <span>{late}</span>
        </p>
      )}
      <MoneyCard money={money.data} error={money.error} />
      <Card title="Documents">
        <div className="money-row doc-row">
          <div>
            <strong className="block">Booking voucher</strong>
            <span className="hint">
              {e.status === 'cancelled' || e.status === 'no_show'
                ? 'Not available for a cancelled or no-show booking'
                : 'PDF made from the current booking details'}
            </span>
          </div>
          {e.status !== 'cancelled' && e.status !== 'no_show' && (
            <Button icon={FileText} onClick={() => setOpen('voucher')}>
              Open voucher
            </Button>
          )}
        </div>
      </Card>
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
          <Fact label="Entered">
            {showMoment(e.created_at, property?.timezone ?? 'Asia/Kolkata')}
          </Fact>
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
      {open === 'voucher' && (
        <VoucherSheet
          booking={e}
          onClose={() => {
            setOpen(undefined)
            history.reload()
          }}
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

/** Booking amount, what was received and what is due, kept apart (docs/DECISIONS.md, 4B). */
function MoneyCard({ money, error }: { money?: BookingMoney; error?: string }) {
  const { can } = useWorkspace()
  const [voiding, setVoiding] = useState<Payment>()
  if (!money) {
    return (
      <Card title="Money">
        <ErrorNote text={error} />
        {!error && <Skeleton rows={2} />}
      </Card>
    )
  }
  const due = money.balance !== null && Number(money.balance) > 0
  const over = money.balance !== null && Number(money.balance) < 0
  return (
    <Card title="Money">
      <dl className="money-sum">
        <div>
          <dt>Booking amount</dt>
          <dd>{money.total ? rupees(money.total) : 'Not set'}</dd>
        </div>
        <div>
          <dt>Received</dt>
          <dd>{rupees(money.received)}</dd>
        </div>
        <div>
          <dt>{over ? 'Received too much' : 'Balance'}</dt>
          <dd className={due ? 'due' : ''}>
            {money.balance === null
              ? '—'
              : over
                ? rupees(money.balance.replace('-', ''))
                : due
                  ? rupees(money.balance)
                  : 'Paid in full'}
          </dd>
        </div>
        {money.commission !== null && (
          <div>
            <dt>Commission</dt>
            <dd>{rupees(money.commission)}</dd>
          </div>
        )}
        {money.net !== null && (
          <div>
            <dt>Net to you</dt>
            <dd>{rupees(money.net)}</dd>
          </div>
        )}
      </dl>
      {money.payments.length > 0 && (
        <ul className="list money-list">
          {money.payments.map((p) => (
            <li key={p.id} className={p.voided_at ? 'voided' : ''}>
              <div className="money-row">
                <div>
                  <strong className="block">
                    {p.kind === 'commission' ? '− ' : ''}
                    {rupees(p.amount)}
                    {p.deducted && Number(p.deducted) > 0 && (
                      <span className="hint"> + {rupees(p.deducted)} kept by the channel</span>
                    )}
                  </strong>
                  <span className="block secondary">
                    {KIND_LABEL[p.kind]}
                    {p.party && ` · ${p.party}`} · {MODE_LABEL[p.mode]}
                    {p.reference && ` · Ref ${p.reference}`}
                  </span>
                  <span className="hint block">
                    Paid {showDay(p.paid_on)} · recorded by {p.recorded_by_name ?? '—'}
                  </span>
                  {p.voided_at && (
                    <span className="block field-error">
                      Voided by {p.voided_by_name}: {p.void_reason}
                    </span>
                  )}
                </div>
                {can('payment.manage') && !p.voided_at && (
                  <Button className="btn-small" icon={Ban} onClick={() => setVoiding(p)}>
                    Void
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {voiding && (
        <VoidDialog
          what={rupees(voiding.amount)}
          path={`/payments/${voiding.id}/void`}
          onClose={() => setVoiding(undefined)}
        />
      )}
    </Card>
  )
}
