import { useEffect, useState } from 'react'
import { CalendarCheck, Plus, SearchX } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import type { BookingsPage, Entry } from '../../lib/client'
import { useLoad, useReloadOn, useUnits } from '../../lib/hooks'
import { useQuick } from '../quick/context'
import { ENTRIES_CHANGED } from '../quick/remember'
import { bookingHref, useRoute } from '../../lib/router'
import { Button } from '../../ui/Button'
import { SearchField, SelectField } from '../../ui/Field'
import { Badge, Card, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../ui/Layout'
import { Table, type Column } from '../../ui/Table'
import { rupees } from '../properties/format'
import {
  BOOKING_STATUS,
  BOOKING_TONE,
  lateEntry,
  showDay,
  showNights,
  SOURCE_LABEL,
} from './format'

const TABS = [
  ['upcoming', 'Upcoming'],
  ['in_house', 'In-house'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
  ['due', 'Balance due'],
] as const
const PAGE = 50

export function Bookings() {
  const { can, properties, error } = useWorkspace()
  const units = useUnits(properties?.map((p) => p.id))
  const { query: hashQuery } = useRoute()
  const asked = hashQuery.get('tab')
  const [tab, setTab] = useState<string>(
    TABS.some(([id]) => id === asked) ? (asked as string) : 'upcoming',
  )
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [propertyId, setPropertyId] = useState('')
  const [offset, setOffset] = useState(0)
  const quick = useQuick()

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim())
      setOffset(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const params = new URLSearchParams({ tab, offset: String(offset) })
  if (query) params.set('q', query)
  if (propertyId) params.set('property_id', propertyId)
  const page = useLoad<BookingsPage>(`/bookings?${params}`)
  useReloadOn(ENTRIES_CHANGED, page.reload)
  const problem = error ?? units.error ?? page.error
  const place = (e: Entry) => properties?.find((p) => p.id === e.property_id)
  const property = (e: Entry) => place(e)?.name
  const unit = (e: Entry) => units.data?.find((u) => u.id === e.unit_id)?.name

  const columns: Column<Entry>[] = [
    {
      label: 'Guest',
      primary: true,
      render: (e) => (
        <>
          <a href={bookingHref(e.id)}>{e.guest_name}</a>
          <span className="hint block">{e.reference}</span>
          {lateEntry(e, place(e)?.timezone ?? 'Asia/Kolkata') && (
            <span className="late-tag">{lateEntry(e, place(e)?.timezone ?? 'Asia/Kolkata')}</span>
          )}
        </>
      ),
    },
    {
      label: 'Unit',
      render: (e) => (
        <span>
          {unit(e)}
          <span className="hint block">{property(e)}</span>
        </span>
      ),
    },
    { label: 'Check-in', render: (e) => showDay(e.start_date) },
    {
      label: 'Check-out',
      render: (e) => (
        <span>
          {showDay(e.end_date)}
          <span className="hint block">{showNights(e)}</span>
        </span>
      ),
    },
    { label: 'Booked through', render: (e) => SOURCE_LABEL[e.source ?? 'other'] },
    {
      label: 'Status',
      render: (e) => <Badge tone={BOOKING_TONE[e.status]}>{BOOKING_STATUS[e.status]}</Badge>,
    },
    {
      label: 'Total',
      align: 'right',
      render: (e) => (e.total_amount ? rupees(e.total_amount) : '—'),
    },
    {
      label: 'Balance',
      align: 'right',
      render: (e) =>
        e.balance === null || e.balance === undefined ? (
          '—'
        ) : Number(e.balance) > 0 ? (
          <span className="due">{rupees(e.balance)}</span>
        ) : (
          'Paid'
        ),
    },
  ]

  return (
    <>
      <PageHeader title="Bookings" subtitle="Every stay, from every place it was booked.">
        {can('booking.create') && (
          <Button
            variant="primary"
            icon={Plus}
            disabled={!properties}
            onClick={() => quick.open('booking')}
          >
            New booking
          </Button>
        )}
      </PageHeader>
      <div className="tabs" role="group" aria-label="Show">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="tab"
            aria-pressed={!query && tab === id}
            onClick={() => {
              setTab(id)
              setSearch('')
              setQuery('')
              setOffset(0)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="filters">
        <SearchField label="Search name, phone or LV number" value={search} onChange={setSearch} />
        {properties && properties.length > 1 && (
          <SelectField
            hideLabel
            label="Filter by property"
            value={propertyId}
            onChange={(v) => {
              setPropertyId(v)
              setOffset(0)
            }}
            options={[['', 'All properties'], ...properties.map((p) => [p.id, p.name] as const)]}
          />
        )}
      </div>
      <Card flush>
        {problem ? (
          <ErrorNote text={problem} />
        ) : !page.data || !units.data ? (
          <Skeleton rows={5} />
        ) : page.data.bookings.length > 0 ? (
          <Table
            caption="Bookings"
            columns={columns}
            rows={page.data.bookings}
            rowKey={(e) => e.id}
          />
        ) : query ? (
          <EmptyState icon={SearchX} title="No bookings match">
            The search looks through every booking, also old and cancelled ones.
          </EmptyState>
        ) : (
          <EmptyState icon={CalendarCheck} title="No bookings here">
            {tab === 'in_house'
              ? 'Check-in is not available yet.'
              : tab === 'completed'
                ? 'Stays whose check-out day has passed are listed here.'
                : tab === 'due'
                  ? 'Every booking with an amount set is paid in full.'
                  : 'Bookings will be listed here.'}
          </EmptyState>
        )}
      </Card>
      {(offset > 0 || page.data?.more) && (
        <div className="actions">
          <Button disabled={offset === 0} onClick={() => setOffset(offset - PAGE)}>
            Previous
          </Button>
          <Button disabled={!page.data?.more} onClick={() => setOffset(offset + PAGE)}>
            Next
          </Button>
        </div>
      )}
    </>
  )
}
