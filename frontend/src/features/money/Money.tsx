import { useEffect, useState } from 'react'
import { Ban, FileText, IndianRupee, ReceiptText, Wallet } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import {
  api,
  type BookingsPage,
  type Entry,
  type Expense,
  type ExpensesPage,
  type Payment,
  type PaymentsPage,
} from '../../lib/client'
import { useAction, useLoad, useReloadOn } from '../../lib/hooks'
import { bookingHref } from '../../lib/router'
import { Button } from '../../ui/Button'
import { Chips } from '../../ui/Chips'
import { Dialog } from '../../ui/Dialog'
import { SearchField, SelectField, TextField } from '../../ui/Field'
import { Card, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { addDays, showDates, showDay, todayIn } from '../bookings/format'
import { VoucherSheet } from '../documents/VoucherSheet'
import { useQuick } from '../quick/context'
import { announceMoneyChanged, MONEY_CHANGED } from '../quick/remember'
import { rupees } from '../properties/format'
import { CATEGORY_LABEL, KIND_LABEL, MODE_LABEL } from './format'

type Period = 'today' | 'week' | 'month'

/** Payments and expenses for a period. Totals come from the server and cover every entry shown. */
export function Money() {
  const { can, properties } = useWorkspace()
  const quick = useQuick()
  const [tab, setTab] = useState<'payments' | 'expenses' | 'vouchers'>('payments')
  const [period, setPeriod] = useState<Period>('today')
  const [propertyId, setPropertyId] = useState('')
  const today = todayIn(properties?.[0]?.timezone ?? 'Asia/Kolkata')
  const start =
    period === 'today' ? today : period === 'week' ? addDays(today, -6) : `${today.slice(0, 8)}01`
  const params = new URLSearchParams({ start, end: today })
  if (propertyId) params.set('property_id', propertyId)

  return (
    <>
      <PageHeader
        title="Money"
        subtitle="Payments received and expenses, by the day they happened, and booking vouchers."
      >
        {can('payment.record') && (
          <Button icon={IndianRupee} onClick={() => quick.open('payment')}>
            Record payment
          </Button>
        )}
        {can('expense.manage') && (
          <Button variant="primary" icon={ReceiptText} onClick={() => quick.open('expense')}>
            Add expense
          </Button>
        )}
      </PageHeader>
      <div className="tabs" role="group" aria-label="Show">
        {(
          [
            ['payments', 'Payments'],
            ['expenses', 'Expenses'],
            ['vouchers', 'Vouchers'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="tab"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'vouchers' ? (
        <Vouchers />
      ) : (
        <>
          <div className="filters">
            <Chips
              label="Period"
              value={period}
              onChange={(v) => setPeriod(v as Period)}
              chips={[
                { value: 'today', label: 'Today' },
                { value: 'week', label: 'Last 7 days' },
                { value: 'month', label: 'This month' },
              ]}
            />
            {properties && properties.length > 1 && (
              <SelectField
                hideLabel
                label="Filter by property"
                value={propertyId}
                onChange={setPropertyId}
                options={[
                  ['', 'All properties'],
                  ...properties.map((p) => [p.id, p.name] as const),
                ]}
              />
            )}
          </div>
          <p className="hint">
            {start === today ? showDay(today) : `${showDay(start)} – ${showDay(today)}`}
          </p>
          {tab === 'payments' ? (
            <Payments query={params.toString()} />
          ) : (
            <Expenses query={params.toString()} />
          )}
        </>
      )}
    </>
  )
}

/**
 * Every booking that has a voucher (not cancelled or no-show), newest check-in first. Vouchers are
 * not stored: opening one makes it from the booking as it is now.
 */
function Vouchers() {
  const { properties } = useWorkspace()
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [propertyId, setPropertyId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [opened, setOpened] = useState<Entry>()
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
  const params = new URLSearchParams({ tab: 'vouchers' })
  if (query) params.set('q', query)
  if (propertyId) params.set('property_id', propertyId)
  if (from) params.set('checkin_from', from)
  if (to) params.set('checkin_to', to)
  const page = useLoad<BookingsPage>(`/bookings?${params.toString()}`)
  const data = page.data
  const place = (e: Entry) => properties?.find((p) => p.id === e.property_id)?.name
  return (
    <>
      <div className="filters voucher-filters">
        <SearchField label="Search name, phone or LV number" value={search} onChange={setSearch} />
        {properties && properties.length > 1 && (
          <SelectField
            hideLabel
            label="Filter by property"
            value={propertyId}
            onChange={setPropertyId}
            options={[['', 'All properties'], ...properties.map((p) => [p.id, p.name] as const)]}
          />
        )}
        <TextField
          label="Check-in from"
          type="date"
          value={from}
          onChange={setFrom}
          max={to || undefined}
        />
        <TextField
          label="Check-in until"
          type="date"
          value={to}
          onChange={setTo}
          min={from || undefined}
        />
      </div>
      <Card flush>
        <ErrorNote text={page.error} />
        {!data && !page.error && <Skeleton rows={4} />}
        {data?.bookings.length === 0 && (
          <EmptyState icon={FileText} title="No vouchers found">
            Every booking that is not cancelled has a voucher. Try another search or dates.
          </EmptyState>
        )}
        <ul className="list money-list">
          {data?.bookings.map((e) => (
            <li key={e.id}>
              <div className="money-row">
                <div>
                  <strong className="block">{e.guest_name ?? 'Guest'}</strong>
                  <span className="block secondary">
                    <a href={bookingHref(e.id)}>{e.reference}</a>
                    {place(e) && ` · ${place(e)}`} · {showDates(e)}
                  </span>
                </div>
                <Button className="btn-small" icon={FileText} onClick={() => setOpened(e)}>
                  Open voucher
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {data?.more && (
          <p className="hint list-more">
            Showing the newest 50. Search or choose dates to find others.
          </p>
        )}
      </Card>
      {opened && <VoucherSheet booking={opened} onClose={() => setOpened(undefined)} />}
    </>
  )
}

function Payments({ query }: { query: string }) {
  const { can, properties } = useWorkspace()
  const page = useLoad<PaymentsPage>(`/payments?${query}`)
  useReloadOn(MONEY_CHANGED, page.reload)
  const [voiding, setVoiding] = useState<Payment>()
  const data = page.data
  return (
    <>
      <dl className="money-sum money-totals">
        <div>
          <dt>Gross received</dt>
          <dd>{data ? rupees(data.gross) : '—'}</dd>
        </div>
        <div>
          <dt>Commission</dt>
          <dd>{data ? rupees(data.commission) : '—'}</dd>
        </div>
        <div>
          <dt>Net</dt>
          <dd>{data ? rupees(data.net) : '—'}</dd>
        </div>
      </dl>
      <Card flush>
        <ErrorNote text={page.error} />
        {!data && !page.error && <Skeleton rows={4} />}
        {data?.payments.length === 0 && (
          <EmptyState icon={Wallet} title="No payments in this period">
            Payments appear here by the date they were paid.
          </EmptyState>
        )}
        <ul className="list money-list">
          {data?.payments.map((p) => (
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
                    {p.party && ` · ${p.party}`} · {MODE_LABEL[p.mode]} ·{' '}
                    <a href={bookingHref(p.booking_id)}>
                      {p.booking_reference} {p.guest_name}
                    </a>
                  </span>
                  <span className="hint block">
                    {showDay(p.paid_on)}
                    {properties &&
                      properties.length > 1 &&
                      ` · ${properties.find((x) => x.id === p.property_id)?.name ?? ''}`}
                    {p.reference && ` · Ref ${p.reference}`} · by {p.recorded_by_name ?? '—'}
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
        {data?.more && <p className="hint">Showing the latest 500. Choose a shorter period.</p>}
      </Card>
      {voiding && (
        <VoidDialog
          what={`${rupees(voiding.amount)} for ${voiding.booking_reference}`}
          path={`/payments/${voiding.id}/void`}
          onClose={() => setVoiding(undefined)}
        />
      )}
    </>
  )
}

function Expenses({ query }: { query: string }) {
  const { can, properties } = useWorkspace()
  const page = useLoad<ExpensesPage>(`/expenses?${query}`)
  useReloadOn(MONEY_CHANGED, page.reload)
  const [voiding, setVoiding] = useState<Expense>()
  const data = page.data
  return (
    <>
      <dl className="money-sum money-totals">
        <div>
          <dt>Spent</dt>
          <dd>{data ? rupees(data.total) : '—'}</dd>
        </div>
      </dl>
      <Card flush>
        <ErrorNote text={page.error} />
        {!data && !page.error && <Skeleton rows={4} />}
        {data?.expenses.length === 0 && (
          <EmptyState icon={ReceiptText} title="No expenses in this period">
            Add one with Add expense.
          </EmptyState>
        )}
        <ul className="list money-list">
          {data?.expenses.map((x) => (
            <li key={x.id} className={x.voided_at ? 'voided' : ''}>
              <div className="money-row">
                <div>
                  <strong className="block">{rupees(x.amount)}</strong>
                  <span className="block secondary">
                    {CATEGORY_LABEL[x.category]} · {MODE_LABEL[x.mode]}
                    {properties &&
                      properties.length > 1 &&
                      ` · ${properties.find((p) => p.id === x.property_id)?.name ?? ''}`}
                  </span>
                  {x.note && <span className="block secondary">{x.note}</span>}
                  <span className="hint block">
                    {showDay(x.spent_on)} · by {x.created_by_name ?? '—'}
                  </span>
                  {x.voided_at && (
                    <span className="block field-error">
                      Voided by {x.voided_by_name}: {x.void_reason}
                    </span>
                  )}
                </div>
                {can('expense.manage') && !x.voided_at && (
                  <Button className="btn-small" icon={Ban} onClick={() => setVoiding(x)}>
                    Void
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
        {data?.more && <p className="hint">Showing the latest 500. Choose a shorter period.</p>}
      </Card>
      {voiding && (
        <VoidDialog
          what={`${rupees(voiding.amount)} ${CATEGORY_LABEL[voiding.category].toLowerCase()}`}
          path={`/expenses/${voiding.id}/void`}
          onClose={() => setVoiding(undefined)}
        />
      )}
    </>
  )
}

/** Voiding keeps the entry, crossed out, with who did it and why. Nothing is deleted. */
export function VoidDialog({
  what,
  path,
  onClose,
}: {
  what: string
  path: string
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <Dialog title={`Void ${what}?`} onClose={onClose}>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            await api('POST', path, { reason: reason.trim() })
            toast('Entry voided.')
            announceMoneyChanged()
            onClose()
          })
        }}
      >
        <p className="secondary">
          It stops counting in every total but stays in the list, crossed out, with your name and
          the reason. This cannot be undone.
        </p>
        <TextField
          label="Reason"
          value={reason}
          onChange={setReason}
          maxLength={200}
          placeholder="Typed twice, wrong booking…"
          required
        />
        <ErrorNote text={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Keep it</Button>
          <Button type="submit" variant="danger" busy={busy}>
            Void entry
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
