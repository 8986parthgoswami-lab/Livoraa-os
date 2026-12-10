import { useState, useSyncExternalStore } from 'react'
import { Ban, CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import {
  api,
  type CalendarAlert,
  type CalendarPage,
  type Entry,
  type Property,
  type Unit,
} from '../../lib/client'
import { useAction, useLoad, useReloadOn, useUnits } from '../../lib/hooks'
import { useQuick } from '../quick/context'
import { ENTRIES_CHANGED } from '../quick/remember'
import { bookingHref } from '../../lib/router'
import { Button, IconButton } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { SelectField, TextField } from '../../ui/Field'
import { Card, EmptyState, ErrorNote, Fact, PageHeader, Skeleton } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { BlockForm, BookingForm, type Place } from './BookingForm'
import { Conflicts } from './Conflicts'
import {
  addDays,
  barTone,
  entryTitle,
  isDay,
  nightsBetween,
  showDates,
  showDay,
  SOURCE_LABEL,
  todayIn,
} from './format'

const NARROW = '(max-width: 760px)'

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(NARROW)
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}
const isNarrow = () => window.matchMedia?.(NARROW).matches ?? false

type Open =
  | { kind: 'convert'; entry: Entry }
  | { kind: 'block'; entry?: Entry }
  | { kind: 'look'; entry: Entry }

export function Calendar() {
  const { can, properties, error } = useWorkspace()
  const active = properties?.filter((p) => p.is_active)
  const units = useUnits(active?.map((p) => p.id))
  const days = useSyncExternalStore(subscribe, isNarrow) ? 7 : 14
  const today = todayIn(properties?.[0]?.timezone ?? 'Asia/Kolkata')
  const [chosen, setChosen] = useState<string>()
  const start = chosen ?? today
  const [propertyId, setPropertyId] = useState('')
  const entries = useLoad<CalendarPage>(`/calendar?start=${start}&days=${days}`)
  const alerts = useLoad<CalendarAlert[]>('/conflicts')
  const [open, setOpen] = useState<Open>()
  const quick = useQuick()
  useReloadOn(ENTRIES_CHANGED, entries.reload)
  useReloadOn(ENTRIES_CHANGED, alerts.reload)

  const shown = active?.filter((p) => !propertyId || p.id === propertyId)
  const problem = error ?? units.error ?? entries.error
  const close = () => setOpen(undefined)
  const saved = () => {
    close()
    entries.reload()
    alerts.reload()
  }
  const ready = active && units.data
  return (
    <>
      <PageHeader title="Calendar" subtitle="Every unit, with its bookings and blocked dates.">
        {can('booking.manage') && (
          <Button icon={Ban} disabled={!ready} onClick={() => setOpen({ kind: 'block' })}>
            Block dates
          </Button>
        )}
        {can('booking.create') && (
          <Button
            variant="primary"
            icon={Plus}
            disabled={!ready}
            onClick={() => quick.open('booking', { propertyId: propertyId || undefined })}
          >
            New booking
          </Button>
        )}
      </PageHeader>
      <Conflicts
        alerts={alerts.data}
        error={alerts.error}
        units={units.data}
        onChanged={alerts.reload}
      />
      <div className="filters">
        <div className="actions cal-move">
          <IconButton
            label="Earlier"
            icon={ChevronLeft}
            onClick={() => setChosen(addDays(start, -7))}
          />
          <Button onClick={() => setChosen(undefined)}>Today</Button>
          <IconButton
            label="Later"
            icon={ChevronRight}
            onClick={() => setChosen(addDays(start, 7))}
          />
        </div>
        <TextField
          label="Go to date"
          type="date"
          value={start}
          onChange={(v) => isDay(v) && setChosen(v)}
        />
        {active && active.length > 1 && (
          <SelectField
            hideLabel
            label="Filter by property"
            value={propertyId}
            onChange={setPropertyId}
            options={[['', 'All properties'], ...active.map((p) => [p.id, p.name] as const)]}
          />
        )}
      </div>
      <Card flush>
        {problem ? (
          <ErrorNote text={problem} />
        ) : shown && units.data ? (
          <Grid
            properties={shown}
            units={units.data.filter((u) => u.is_active)}
            entries={entries.data?.entries}
            start={start}
            days={days}
            today={today}
            canAdd={can('booking.create')}
            onAdd={(place) => quick.open('booking', place)}
            onOpen={(entry) => setOpen({ kind: 'look', entry })}
          />
        ) : (
          <Skeleton rows={6} />
        )}
      </Card>
      <Legend />
      {open && ready && (
        <>
          {open.kind === 'convert' && (
            <BookingForm
              properties={active}
              units={units.data ?? []}
              fromImport={open.entry}
              onClose={close}
              onSaved={saved}
            />
          )}
          {open.kind === 'block' && (
            <BlockForm
              properties={active}
              units={units.data ?? []}
              entry={open.entry}
              onClose={close}
              onSaved={saved}
            />
          )}
          {open.kind === 'look' && (
            <Look
              entry={open.entry}
              unit={units.data?.find((u) => u.id === open.entry.unit_id)}
              onClose={close}
              onChanged={saved}
              onEdit={() => setOpen({ kind: 'block', entry: open.entry })}
              onConvert={() => setOpen({ kind: 'convert', entry: open.entry })}
            />
          )}
        </>
      )}
    </>
  )
}

const LEGEND = [
  ['direct', 'Direct, WhatsApp, phone'],
  ['airbnb', 'Airbnb'],
  ['ota', 'Other booking sites'],
  ['other', 'Other'],
  ['block', 'Blocked'],
] as const

function Legend() {
  return (
    <ul className="cal-legend" aria-label="Colors">
      {LEGEND.map(([tone, label]) => (
        <li key={tone}>
          <span className={`cal-swatch cal-${tone}`} aria-hidden="true" />
          {label}
        </li>
      ))}
    </ul>
  )
}

function Grid({
  properties,
  units,
  entries,
  start,
  days,
  today,
  canAdd,
  onAdd,
  onOpen,
}: {
  properties: Property[]
  units: Unit[]
  entries?: Entry[]
  start: string
  days: number
  today: string
  canAdd: boolean
  onAdd: (place: Place) => void
  onOpen: (entry: Entry) => void
}) {
  const dates = Array.from({ length: days }, (_, i) => addDays(start, i))
  if (units.every((u) => !properties.some((p) => p.id === u.property_id))) {
    return (
      <EmptyState icon={CalendarDays} title="No units yet">
        The calendar shows one row for each active unit.
      </EmptyState>
    )
  }
  return (
    <div className="cal" style={{ '--cal-days': days } as React.CSSProperties}>
      <div className="cal-row cal-head" aria-hidden="true">
        <span />
        {dates.map((d) => (
          <span key={d} className={d === today ? 'cal-today' : ''}>
            <span className="cal-weekday">
              {showDay(d, { weekday: 'short', day: undefined, month: undefined, year: undefined })}
            </span>
            <strong>{Number(d.slice(8))}</strong>
            <span className="cal-weekday">
              {showDay(d, { month: 'short', day: undefined, year: undefined })}
            </span>
          </span>
        ))}
      </div>
      {properties.map((p) => {
        const rows = units.filter((u) => u.property_id === p.id)
        if (rows.length === 0) return null
        return (
          <section key={p.id} aria-label={p.name}>
            <h2 className="cal-property">{p.name}</h2>
            {rows.map((u) => (
              <UnitRow
                key={u.id}
                unit={u}
                dates={dates}
                today={today}
                entries={entries?.filter((e) => e.unit_id === u.id)}
                canAdd={canAdd}
                onAdd={onAdd}
                onOpen={onOpen}
              />
            ))}
          </section>
        )
      })}
    </div>
  )
}

function UnitRow({
  unit,
  dates,
  today,
  entries,
  canAdd,
  onAdd,
  onOpen,
}: {
  unit: Unit
  dates: string[]
  today: string
  entries?: Entry[]
  canAdd: boolean
  onAdd: (place: Place) => void
  onOpen: (entry: Entry) => void
}) {
  const held = entries?.filter((e) => !e.overlapping) ?? []
  const clashing = entries?.filter((e) => e.overlapping) ?? []
  const days = dates.length
  const line = (e: Entry, row: number) => {
    // Bars run from the middle of the check-in day to the middle of the check-out day, so two
    // back-to-back stays share a day without touching.
    const from = nightsBetween(dates[0], e.start_date)
    const to = nightsBetween(dates[0], e.end_date)
    const style = {
      gridRow: row,
      gridColumn: `${from < 0 ? 2 : 2 + from * 2 + 1} / ${to >= days ? 2 + days * 2 : 2 + to * 2 + 1}`,
    }
    const className = `cal-bar cal-${barTone(e)} ${e.overlapping ? 'cal-clash' : ''}`
    const title = entryTitle(e)
    const label = `${unit.name}: ${e.overlapping ? 'double booking, ' : ''}${title}, ${showDates(e)}`
    return e.kind === 'booking' ? (
      <a
        key={e.id}
        className={className}
        style={style}
        href={bookingHref(e.id)}
        aria-label={label}
        title={label}
      >
        <span className="ellipsis">{title}</span>
      </a>
    ) : (
      <button
        key={e.id}
        type="button"
        className={className}
        style={style}
        aria-label={label}
        title={label}
        onClick={() => onOpen(e)}
      >
        <span className="ellipsis">{title}</span>
      </button>
    )
  }
  return (
    <div className="cal-row cal-unit" role="group" aria-label={`Unit ${unit.name}`}>
      <span className="cal-name" style={{ gridRow: `1 / span ${1 + clashing.length}` }}>
        {unit.name}
      </span>
      {dates.map((d, i) => {
        const style = {
          gridColumn: `${2 + i * 2} / span 2`,
          gridRow: `1 / span ${1 + clashing.length}`,
        }
        const className = `cal-cell ${d === today ? 'cal-today' : ''}`
        const taken = held.some((e) => e.start_date <= d && d < e.end_date)
        return canAdd && entries && !taken ? (
          <button
            key={d}
            type="button"
            className={className}
            style={style}
            aria-label={`${unit.name}, ${showDay(d)}: free. Add a booking`}
            onClick={() => onAdd({ propertyId: unit.property_id, unitId: unit.id, start: d })}
          />
        ) : (
          <span key={d} className={className} style={style} />
        )
      })}
      {held.map((e) => line(e, 1))}
      {clashing.map((e, i) => line(e, 2 + i))}
    </div>
  )
}

function Look({
  entry: e,
  unit,
  onClose,
  onChanged,
  onEdit,
  onConvert,
}: {
  entry: Entry
  unit?: Unit
  onClose: () => void
  onChanged: () => void
  onEdit: () => void
  onConvert: () => void
}) {
  const { can } = useWorkspace()
  const { busy, error, run } = useAction()
  const toast = useToast()
  const block = e.kind === 'block'
  return (
    <Dialog
      title={block ? 'Blocked dates' : `From the ${SOURCE_LABEL[e.source ?? 'other']} calendar`}
      onClose={onClose}
    >
      <dl className="facts facts-row">
        <Fact label="Unit">{unit?.name}</Fact>
        <Fact label={block ? 'From' : 'Check-in'}>{showDay(e.start_date)}</Fact>
        <Fact label={block ? 'Free again from' : 'Check-out'}>{showDay(e.end_date)}</Fact>
        <Fact label="Reason">{e.reason}</Fact>
      </dl>
      {!block && (
        <p className="secondary">
          {e.overlapping
            ? 'These dates are already held by something else. Solve the double booking first.'
            : 'These dates are held. Outside calendars do not send guest details, so you can add them here.'}
        </p>
      )}
      <ErrorNote text={error} />
      <div className="dialog-foot">
        <Button onClick={onClose}>Close</Button>
        {block && can('booking.manage') && (
          <>
            <Button
              className="btn-danger-text"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await api('POST', `/blocks/${e.id}/remove`)
                  toast('Dates are free again.')
                  onChanged()
                })
              }
            >
              Unblock
            </Button>
            <Button variant="primary" onClick={onEdit}>
              Edit
            </Button>
          </>
        )}
        {!block && !e.overlapping && can('booking.create') && (
          <Button variant="primary" onClick={onConvert}>
            Add guest details
          </Button>
        )}
      </div>
    </Dialog>
  )
}
