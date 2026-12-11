import { useEffect, useState } from 'react'
import { ChevronRight, CircleCheck, IndianRupee, SearchX, TriangleAlert } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import {
  api,
  ApiError,
  newKey,
  type BookingMoney,
  type BookingsPage,
  type Entry,
  type PaymentKind,
  type PayMode,
} from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { bookingHref } from '../../lib/router'
import { Button } from '../../ui/Button'
import { Chips } from '../../ui/Chips'
import { Dialog } from '../../ui/Dialog'
import { SearchField, TextField } from '../../ui/Field'
import { EmptyState, ErrorNote, Skeleton } from '../../ui/Layout'
import { isDay, showDay, todayIn } from '../bookings/format'
import { channelOf, isAmount, minus, MODE_LABEL, plain } from '../money/format'
import { rupees } from '../properties/format'
import { announceMoneyChanged, recall, remember } from './remember'

/**
 * Quick Record Payment: pick the booking (those with a balance come first), then the amount is
 * already the balance. Four taps for the usual case: +, Record payment, the booking, Save.
 */
export function QuickPayment({ bookingId, onClose }: { bookingId?: string; onClose: () => void }) {
  const [chosen, setChosen] = useState(bookingId)
  return (
    <Dialog title="Record payment" variant="editor" onClose={onClose}>
      {chosen ? (
        <PaymentForm
          bookingId={chosen}
          onBack={bookingId ? undefined : () => setChosen(undefined)}
          onClose={onClose}
        />
      ) : (
        <PickBooking onPick={setChosen} />
      )}
    </Dialog>
  )
}

function PickBooking({ onPick }: { onPick: (id: string) => void }) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
  const list = useLoad<BookingsPage>(
    query ? `/bookings?q=${encodeURIComponent(query)}` : '/bookings?tab=due',
  )
  const { properties } = useWorkspace()
  return (
    <div className="editor-scroll quick">
      <SearchField label="Search name, phone or LV number" value={search} onChange={setSearch} />
      <p className="hint">{query ? 'Every booking that matches' : 'Bookings with a balance due'}</p>
      <ErrorNote text={list.error} />
      {!list.data && !list.error && <Skeleton />}
      {list.data?.bookings.length === 0 && (
        <EmptyState icon={SearchX} title={query ? 'No bookings match' : 'Nothing is due'}>
          {query
            ? 'The search looks through every booking.'
            : 'Search for the booking to record a payment on it.'}
        </EmptyState>
      )}
      <ul className="quick-list">
        {list.data?.bookings.map((e) => (
          <li key={e.id}>
            <button type="button" className="quick-item" onClick={() => onPick(e.id)}>
              <span>
                <strong className="block">{e.guest_name}</strong>
                <span className="hint block">
                  {e.reference} · {properties?.find((p) => p.id === e.property_id)?.name} ·{' '}
                  {showDay(e.start_date, { year: undefined })}
                </span>
              </span>
              {e.balance && Number(e.balance) > 0 && (
                <span className="due">Due {rupees(e.balance)}</span>
              )}
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function PaymentForm({
  bookingId,
  onBack,
  onClose,
}: {
  bookingId: string
  onBack?: () => void
  onClose: () => void
}) {
  const booking = useLoad<Entry>(`/bookings/${encodeURIComponent(bookingId)}`)
  const money = useLoad<BookingMoney>(`/bookings/${encodeURIComponent(bookingId)}/money`)
  if (!booking.data || !money.data) {
    return (
      <div className="editor-scroll">
        <ErrorNote text={booking.error ?? money.error} />
        {!booking.error && !money.error && <Skeleton />}
      </div>
    )
  }
  return <Form entry={booking.data} money={money.data} onBack={onBack} onClose={onClose} />
}

function Form({
  entry,
  money,
  onBack,
  onClose,
}: {
  entry: Entry
  money: BookingMoney
  onBack?: () => void
  onClose: () => void
}) {
  const { me, can, properties } = useWorkspace()
  const property = properties?.find((p) => p.id === entry.property_id)
  const today = todayIn(property?.timezone ?? 'Asia/Kolkata')
  const [memory] = useState(() => recall(me.id))
  const [key] = useState(newKey)
  const channel = channelOf(entry.source)
  const due = money.balance !== null && Number(money.balance) > 0 ? money.balance : null

  const [kind, setKind] = useState<PaymentKind>('guest')
  const [amountTyped, setAmountTyped] = useState<string>()
  const amount = amountTyped ?? (kind !== 'commission' && due ? plain(due) : '')
  // A channel pays less than the guest paid it; what it kept is its commission.
  const [keptTyped, setKeptTyped] = useState<string>()
  const suggestedKept =
    kind === 'channel' && due && isAmount(amount) && Number(amount) < Number(due)
      ? plain(minus(due, amount))
      : '0'
  const kept = keptTyped ?? suggestedKept
  const [partyTyped, setPartyTyped] = useState<string>()
  const party = partyTyped ?? channel ?? ''
  const remembered = memory.payMode && memory.payMode in MODE_LABEL ? memory.payMode : 'upi'
  const [modeTyped, setModeTyped] = useState<PayMode>()
  const mode = modeTyped ?? (kind === 'guest' ? (remembered as PayMode) : 'bank')
  const [paidOn, setPaidOn] = useState(today)
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [twin, setTwin] = useState<string>()
  const [saved, setSaved] = useState<BookingMoney>()
  const { busy, error, run } = useAction()

  const save = (allowDuplicate = false) =>
    run(async () => {
      const body: Record<string, unknown> = {
        kind,
        amount: amount.trim(),
        mode,
        paid_on: paidOn,
        client_key: key,
        allow_duplicate: allowDuplicate,
      }
      if (kind === 'channel') body.deducted = kept.trim() || '0'
      if (kind !== 'guest' && party.trim()) body.party = party.trim()
      if (reference.trim()) body.reference = reference.trim()
      if (note.trim()) body.note = note.trim()
      try {
        const out = await api<BookingMoney>('POST', `/bookings/${entry.id}/payments`, body)
        if (kind === 'guest') remember(me.id, { payMode: mode })
        announceMoneyChanged()
        setTwin(undefined)
        setSaved(out)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'possible_duplicate') {
          setTwin(e.message)
          return
        }
        throw e
      }
    })

  if (saved) {
    return (
      <div className="editor">
        <div className="editor-scroll quick-done" role="status">
          <CircleCheck size={40} className="quick-done-icon" aria-hidden="true" />
          <h3>
            {rupees(amount)} recorded for {entry.reference}
          </h3>
          <dl className="facts">
            <div>
              <dt>Guest</dt>
              <dd>{entry.guest_name}</dd>
            </div>
            <div>
              <dt>Received so far</dt>
              <dd>{rupees(saved.received)}</dd>
            </div>
            {saved.balance !== null && (
              <div>
                <dt>Balance</dt>
                <dd>{Number(saved.balance) > 0 ? rupees(saved.balance) : 'Paid in full'}</dd>
              </div>
            )}
          </dl>
        </div>
        <div className="editor-foot">
          <div className="editor-buttons">
            <Button onClick={onClose}>Close</Button>
            <a className="btn btn-primary" href={bookingHref(entry.id)} onClick={() => onClose()}>
              Open booking
            </a>
          </div>
        </div>
      </div>
    )
  }

  const kinds: PaymentKind[] = can('payment.manage') ? ['guest', 'channel', 'commission'] : []
  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="editor-scroll quick">
        <div className="money-head">
          <div>
            <strong className="block">{entry.guest_name}</strong>
            <span className="hint">
              {entry.reference} · {property?.name} ·{' '}
              {showDay(entry.start_date, { year: undefined })}
            </span>
          </div>
          {onBack && (
            <Button className="btn-small" onClick={onBack}>
              Change
            </Button>
          )}
        </div>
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
            <dt>Balance</dt>
            <dd className={due ? 'due' : ''}>
              {money.balance === null ? '—' : due ? rupees(due) : 'Paid in full'}
            </dd>
          </div>
        </dl>
        {kinds.length > 0 && (
          <Chips
            label="What is it?"
            value={kind}
            onChange={(v) => {
              setKind(v as PaymentKind)
              setAmountTyped(undefined)
              setKeptTyped(undefined)
              setModeTyped(undefined)
            }}
            chips={[
              { value: 'guest', label: 'From guest' },
              { value: 'channel', label: channel ? `Payout from ${channel}` : 'Channel payout' },
              { value: 'commission', label: 'Commission paid' },
            ]}
          />
        )}
        <TextField
          label={
            kind === 'channel'
              ? 'Amount received in ₹'
              : kind === 'commission'
                ? 'Commission paid in ₹'
                : 'Amount in ₹'
          }
          value={amount}
          onChange={setAmountTyped}
          inputMode="decimal"
          enterKeyHint="done"
          check={(v) => (isAmount(v) ? '' : 'Enter an amount, such as 1500.')}
          hint={
            amountTyped === undefined && due && kind !== 'commission'
              ? 'The balance due.'
              : undefined
          }
          required
        />
        {kind === 'channel' && (
          <TextField
            label="Commission kept back by the channel in ₹"
            value={kept}
            onChange={setKeptTyped}
            inputMode="decimal"
            check={(v) =>
              v.trim() === '' || v.trim() === '0' || isAmount(v) ? '' : 'Enter an amount.'
            }
            hint="Received plus commission is what the guest paid the channel."
          />
        )}
        {kind !== 'guest' && (
          <TextField
            label={kind === 'channel' ? 'Paid by' : 'Paid to'}
            value={party}
            onChange={setPartyTyped}
            maxLength={80}
            placeholder={kind === 'channel' ? 'Airbnb, MakeMyTrip…' : 'Agent or channel'}
            required
          />
        )}
        <Chips
          label="Method"
          value={mode}
          onChange={(v) => setModeTyped(v as PayMode)}
          chips={Object.entries(MODE_LABEL).map(([value, label]) => ({ value, label }))}
        />
        <TextField
          label="Date paid"
          type="date"
          value={paidOn}
          onChange={setPaidOn}
          max={today}
          check={(v) =>
            !isDay(v) ? 'Choose a date.' : v > today ? 'The date cannot be in the future.' : ''
          }
          required
        />
        <details className="more">
          <summary>More details</summary>
          <div className="more-body">
            <TextField
              label="UPI or bank reference (optional)"
              value={reference}
              onChange={setReference}
              maxLength={80}
              autoComplete="off"
            />
            <TextField
              label="Note (optional)"
              value={note}
              onChange={setNote}
              maxLength={200}
              hint="Do not write ID numbers here."
            />
          </div>
        </details>
      </div>
      <div className="editor-foot">
        {twin && (
          <div className="note note-warn" role="alert">
            <TriangleAlert size={16} aria-hidden="true" />
            <span>
              {twin} Is this a second payment?
              <Button className="btn-small" busy={busy} onClick={() => void save(true)}>
                Yes, record it
              </Button>
            </span>
          </div>
        )}
        <ErrorNote text={error} />
        <div className="editor-buttons">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={IndianRupee} busy={busy}>
            Save payment
          </Button>
        </div>
      </div>
    </form>
  )
}
