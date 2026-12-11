import { useState, type ReactNode } from 'react'
import {
  BedDouble,
  Building2,
  CalendarCheck,
  ClipboardList,
  DoorOpen,
  LogIn,
  LogOut,
  ReceiptText,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import {
  type AuditEntry,
  type BookingsSummary,
  type CalendarAlert,
  type Entry,
  type MoneyToday,
  type Property,
  type Unit,
  type UnitStatus,
} from '../../lib/client'
import { useLoad, useReloadOn, useUnits } from '../../lib/hooks'
import { QuickRow } from '../quick/QuickActions'
import { ENTRIES_CHANGED, MONEY_CHANGED } from '../quick/remember'
import { rupees } from '../properties/format'
import { bookingHref, propertyHref } from '../../lib/router'
import { Avatar, Card, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../ui/Layout'
import { actionLabel, formatTime } from '../activity/describe'
import { Conflicts } from '../bookings/Conflicts'
import { showNights, SOURCE_LABEL } from '../bookings/format'
import { count, options, STATUS_LABEL, STATUS_TONE } from '../properties/format'

const UNDATED = 'By each property’s own date'

function greeting(now: Date): string {
  const hour = now.getHours()
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

export function Overview() {
  const { me, can, properties, error } = useWorkspace()
  const active = properties?.filter((p) => p.is_active)
  const loaded = useUnits(active?.map((p) => p.id))
  const units = loaded.data?.filter((u) => u.is_active)
  const having = (status: UnitStatus) => units?.filter((u) => u.status === status).length
  const summary = useLoad<BookingsSummary>('/bookings/summary')
  const alerts = useLoad<CalendarAlert[]>('/conflicts')
  useReloadOn(ENTRIES_CHANGED, summary.reload)
  useReloadOn(ENTRIES_CHANGED, alerts.reload)
  const stays = summary.data
  const [now] = useState(() => new Date())
  const problem = error ?? loaded.error ?? summary.error

  return (
    <>
      <PageHeader
        title={`${greeting(now)}, ${me.full_name.trim().split(/\s+/)[0]}`}
        subtitle="Here’s what’s happening across your properties today."
      >
        <p className="secondary">
          {now.toLocaleDateString('en-IN', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </p>
      </PageHeader>
      <QuickRow />
      <ErrorNote text={problem} />
      <Conflicts
        alerts={alerts.data}
        error={alerts.error}
        units={units}
        onChanged={alerts.reload}
      />
      <dl className="grid-kpi">
        <Kpi icon={LogIn} label="Today’s check-ins" value={stays?.arrivals.length} note={UNDATED} />
        <Kpi
          icon={LogOut}
          label="Today’s check-outs"
          value={stays?.departures.length}
          note={UNDATED}
        />
        <Kpi
          icon={BedDouble}
          label="Occupied units"
          value={having('occupied')}
          note={units && `of ${count(units.length, 'active unit')}`}
        />
        <Kpi
          icon={DoorOpen}
          label="Available units"
          value={having('vacant_ready')}
          note="Vacant and ready"
        />
        <Kpi
          icon={CalendarCheck}
          label="Open bookings"
          value={stays?.open_bookings}
          note="Not ended yet"
        />
        {can('money.view') && <MoneyKpis />}
      </dl>
      <div className="grid-2">
        <Card title="Occupancy overview" subtitle="From the status staff set on each unit">
          <Loading done={!!units} failed={!!problem}>
            {units && <Occupancy units={units} />}
          </Loading>
        </Card>
        <Card title="Property performance" subtitle="Units occupied now, by property">
          <Loading done={!!units && !!active} failed={!!problem}>
            {units && active && <ByProperty units={units} properties={active} />}
          </Loading>
        </Card>
      </div>
      <div className="grid-3">
        <Stays
          icon={LogIn}
          title="Today’s arrivals"
          none="No arrivals today"
          entries={stays?.arrivals}
          failed={!!summary.error}
          units={units}
        />
        <Stays
          icon={LogOut}
          title="Today’s departures"
          none="No departures today"
          entries={stays?.departures}
          failed={!!summary.error}
          units={units}
        />
        <Later icon={ClipboardList} title="Pending tasks">
          Tasks will appear here once task management is available.
        </Later>
      </div>
      {can('audit.view') && <Recent />}
    </>
  )
}

/** Today's money, by each property's own date. Owner and manager only (PRD section 4). */
function MoneyKpis() {
  const today = useLoad<MoneyToday>('/money/today')
  useReloadOn(MONEY_CHANGED, today.reload)
  useReloadOn(ENTRIES_CHANGED, today.reload)
  const m = today.data
  return (
    <>
      <Kpi
        icon={Wallet}
        label="Money in today"
        value={m && rupees(m.money_in)}
        note="Guest payments and channel payouts"
        href="#/money"
      />
      <Kpi
        icon={ReceiptText}
        label="Spent today"
        value={m && rupees(m.spent)}
        note="Expenses"
        href="#/money"
      />
      <Kpi
        icon={Wallet}
        label="Balances due"
        value={m && rupees(m.due)}
        note={m && count(m.due_count, 'booking')}
        href="#/bookings?tab=due"
      />
    </>
  )
}

function Kpi({
  icon: Icon,
  label,
  value,
  note,
  href,
}: {
  icon: LucideIcon
  label: string
  value?: number | string
  note?: string
  /** Makes the whole card a link to the list behind the figure. */
  href?: string
}) {
  return (
    <div
      className={`card kpi ${value === undefined ? 'kpi-none' : ''} ${typeof value === 'string' ? 'kpi-money' : ''} ${href ? 'kpi-link' : ''}`}
    >
      <dt>{href ? <a href={href}>{label}</a> : label}</dt>
      <dd className="kpi-figure">
        <span className="kpi-value">{value ?? '—'}</span>
        <span className="kpi-icon">
          <Icon size={18} aria-hidden="true" />
        </span>
      </dd>
      <dd className="hint">{note}</dd>
    </div>
  )
}

function Loading({
  done,
  failed,
  children,
}: {
  done: boolean
  failed: boolean
  children: ReactNode
}) {
  if (done) return children
  return failed ? <p className="secondary">Could not load this.</p> : <Skeleton />
}

function Stays({
  icon,
  title,
  none,
  entries,
  failed,
  units,
}: {
  icon: LucideIcon
  title: string
  none: string
  entries?: Entry[]
  failed: boolean
  units?: Unit[]
}) {
  return (
    <Card title={title}>
      <Loading done={!!entries} failed={failed}>
        {entries?.length === 0 && <EmptyState icon={icon} title={none} compact />}
        <ul className="list">
          {entries?.map((e) => (
            <li key={e.id}>
              <a href={bookingHref(e.id)}>{e.guest_name}</a>
              <span className="hint block">
                {[
                  units?.find((u) => u.id === e.unit_id)?.name,
                  showNights(e),
                  SOURCE_LABEL[e.source ?? 'other'],
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      </Loading>
    </Card>
  )
}

function Later({
  icon,
  title,
  children,
}: {
  icon: LucideIcon
  title: string
  children: ReactNode
}) {
  return (
    <Card title={title}>
      <EmptyState icon={icon} title="Not available yet" compact>
        {children}
      </EmptyState>
    </Card>
  )
}

const percent = (part: number, whole: number) => Math.round((part / whole) * 100)

function Occupancy({ units }: { units: Unit[] }) {
  if (units.length === 0) {
    return (
      <div className="empty-row">
        <EmptyState icon={DoorOpen} title="No units yet" compact>
          Occupancy appears once a property has units.
        </EmptyState>
      </div>
    )
  }
  const rows = options(STATUS_LABEL).map(([status, label]) => ({
    status,
    label,
    n: units.filter((u) => u.status === status).length,
  }))
  const occupied = units.filter((u) => u.status === 'occupied').length
  return (
    <>
      <div className="row">
        <p>
          <span className="kpi-value">{percent(occupied, units.length)}%</span>{' '}
          <span className="secondary">occupied</span>
        </p>
        <span className="secondary num">
          {occupied} of {count(units.length, 'active unit')}
        </span>
      </div>
      <div className="bar" aria-hidden="true">
        {rows
          .filter((r) => r.n > 0)
          .map((r) => (
            <span
              key={r.status}
              className={`fill-${STATUS_TONE[r.status]}`}
              style={{ flex: r.n }}
            />
          ))}
      </div>
      <ul className="legend">
        {rows.map((r) => (
          <li key={r.status}>
            <a href={`#/units?status=${r.status}`}>
              <span className={`dot fill-${STATUS_TONE[r.status]}`} aria-hidden="true" />
              {r.label}
              <span className="num">{r.n}</span>
            </a>
          </li>
        ))}
      </ul>
    </>
  )
}

function ByProperty({ units, properties }: { units: Unit[]; properties: Property[] }) {
  if (properties.length === 0) {
    return (
      <div className="empty-row">
        <EmptyState icon={Building2} title="No active properties" compact />
      </div>
    )
  }
  return (
    <ul className="list">
      {properties.map((p) => {
        const own = units.filter((u) => u.property_id === p.id)
        const occupied = own.filter((u) => u.status === 'occupied').length
        return (
          <li key={p.id} className="stack-tight">
            <div className="row">
              <a href={propertyHref(p.id)}>{p.name}</a>
              <span className="secondary num">
                {own.length === 0 ? 'No units' : `${occupied} of ${own.length}`}
              </span>
            </div>
            {own.length > 0 && (
              <div className="bar" aria-hidden="true">
                <span
                  className="fill-accent"
                  style={{ width: `${percent(occupied, own.length)}%` }}
                />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Recent() {
  const log = useLoad<AuditEntry[]>('/audit?limit=6')
  return (
    <Card title="Recent activity" action={<a href="#/activity">View all</a>}>
      <ErrorNote text={log.error} />
      {!log.data && !log.error && <Skeleton />}
      <ul className="list">
        {log.data?.map((r) => (
          <li key={r.id} className="person">
            <Avatar name={r.actor_name ?? 'System'} />
            <span>
              <span className="block">
                {actionLabel(r.action)}
                {r.subject && r.subject !== r.actor_name && (
                  <>
                    {' · '}
                    <strong>{r.subject}</strong>
                  </>
                )}
              </span>
              <span className="hint">
                {r.actor_name ?? 'System'} · {formatTime(r.created_at)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
