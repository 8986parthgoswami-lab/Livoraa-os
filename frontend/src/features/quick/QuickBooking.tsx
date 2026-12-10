import { useState } from 'react'
import { CalendarCheck, CircleCheck, Plus, TriangleAlert } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { api, type BookingSource, type Entry, type Unit } from '../../lib/client'
import { useAction, useUnits } from '../../lib/hooks'
import { bookingHref } from '../../lib/router'
import { Button } from '../../ui/Button'
import { Chips } from '../../ui/Chips'
import { Dialog } from '../../ui/Dialog'
import { TextField } from '../../ui/Field'
import { ErrorNote, Skeleton } from '../../ui/Layout'
import { Stepper } from '../../ui/Stepper'
import type { Place } from '../bookings/BookingForm'
import { useFree } from '../bookings/useFree'
import {
  addDays,
  guestPhoneProblem,
  isDay,
  showDay,
  SOURCE_LABEL,
  todayIn,
} from '../bookings/format'
import { count, rupees } from '../properties/format'
import { announceEntriesChanged, recall, remember } from './remember'

const MAX_NIGHTS = 60
type StartChoice = 'today' | 'tomorrow' | 'other'

/** A rupee amount with at most two decimals, as text, without float noise. */
function times(rate: string, nights: number): string {
  const paise = Math.round(Number(rate) * 100) * nights
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2)
}

/**
 * Quick Add Booking: one screen, built for one hand on a phone. Only unit, dates, guest name and
 * source are needed; the rest is filled in or folded away. The database still refuses overlaps.
 */
export function QuickBooking({ place, onClose }: { place?: Place; onClose: () => void }) {
  const { properties } = useWorkspace()
  const active = properties?.filter((p) => p.is_active)
  const units = useUnits(active?.map((p) => p.id))
  return (
    <Dialog title="New booking" variant="editor" onClose={onClose}>
      {active && units.data ? (
        <Form place={place} units={units.data.filter((u) => u.is_active)} onClose={onClose} />
      ) : (
        <div className="editor-scroll">
          <ErrorNote text={units.error} />
          {!units.error && <Skeleton />}
        </div>
      )}
    </Dialog>
  )
}

function Form({
  place = {},
  units,
  onClose,
}: {
  place?: Place
  units: Unit[]
  onClose: () => void
}) {
  const { me, properties = [] } = useWorkspace()
  const active = properties.filter((p) => p.is_active)
  const [memory] = useState(() => recall(me.id))
  const firstProperty =
    [place.propertyId, memory.propertyId].find((id) => active.some((p) => p.id === id)) ??
    (active.length === 1 ? active[0].id : '')

  const [propertyId, setPropertyId] = useState(firstProperty)
  const property = active.find((p) => p.id === propertyId)
  const today = todayIn(property?.timezone ?? active[0]?.timezone ?? 'Asia/Kolkata')
  const tomorrow = addDays(today, 1)
  const [startChoice, setStartChoice] = useState<StartChoice>(
    !place.start || place.start === today
      ? 'today'
      : place.start === tomorrow
        ? 'tomorrow'
        : 'other',
  )
  const [otherDay, setOtherDay] = useState(place.start ?? '')
  const start = startChoice === 'today' ? today : startChoice === 'tomorrow' ? tomorrow : otherDay
  const [nights, setNights] = useState(1)
  const end = isDay(start) ? addDays(start, nights) : ''

  const choices = units.filter((u) => u.property_id === propertyId)
  const free = useFree(propertyId, start, end)
  const isFree = (u: Unit) => !free || free.includes(u.id)
  // An explicit tap wins. Otherwise: the unit asked for, the one used last time, or the only one
  // that is free. A unit that stops being free for new dates is dropped, never booked anyway.
  const [picked, setPicked] = useState(place.unitId ?? '')
  const freeUnits = free ? choices.filter((u) => free.includes(u.id)) : []
  const auto =
    [place.unitId, memory.unitId]
      .map((id) => choices.find((u) => u.id === id))
      .find((u) => u && free?.includes(u.id))?.id ?? (freeUnits.length === 1 ? freeUnits[0].id : '')
  const pickedUnit = choices.find((u) => u.id === picked)
  const unitId = pickedUnit && isFree(pickedUnit) ? picked : auto
  const unit = choices.find((u) => u.id === unitId)

  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [source, setSource] = useState<string>(
    memory.source && memory.source in SOURCE_LABEL ? memory.source : 'direct',
  )
  const [totalTyped, setTotalTyped] = useState<string>()
  const suggested = unit?.base_rate ? times(unit.base_rate, nights) : ''
  const total = totalTyped ?? suggested
  const [guestsTyped, setGuestsTyped] = useState<string>()
  const guests = guestsTyped ?? String(Math.min(2, unit?.capacity ?? 2))
  const [notes, setNotes] = useState('')
  const [saved, setSaved] = useState<Entry>()
  const { busy, error, run } = useAction()

  const save = () =>
    run(async () => {
      const body: Record<string, unknown> = {
        property_id: propertyId,
        unit_id: unitId,
        start_date: start,
        end_date: end,
        guest_name: name,
        guests_count: Number(guests),
        source,
      }
      if (phone.trim()) body.guest_phone = phone
      if (total.trim()) body.total_amount = total
      if (notes.trim()) body.notes = notes
      const entry = await api<Entry>('POST', '/bookings', body)
      remember(me.id, { propertyId, unitId, source })
      announceEntriesChanged()
      setSaved(entry)
    })

  if (saved) {
    return (
      <Done
        entry={saved}
        unitName={unit?.name ?? ''}
        propertyName={property?.name ?? ''}
        onAnother={() => {
          setSaved(undefined)
          setName('')
          setPhone('')
          setNotes('')
          setTotalTyped(undefined)
          setGuestsTyped(undefined)
          setPicked('')
          setNights(1)
        }}
        onClose={onClose}
      />
    )
  }

  const tooMany = unit?.capacity && Number(guests) > unit.capacity
  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="editor-scroll quick">
        {active.length > 1 && (
          <Chips
            label="Property"
            value={propertyId}
            required
            onChange={(id) => {
              setPropertyId(id)
              setPicked('')
            }}
            chips={active.map((p) => ({ value: p.id, label: p.name }))}
          />
        )}
        <Chips
          label="Check-in"
          value={startChoice}
          onChange={(v) => setStartChoice(v as StartChoice)}
          chips={[
            { value: 'today', label: 'Today', note: showDay(today, { year: undefined }) },
            { value: 'tomorrow', label: 'Tomorrow', note: showDay(tomorrow, { year: undefined }) },
            { value: 'other', label: 'Other date' },
          ]}
        />
        {startChoice === 'other' && (
          <TextField
            label="Check-in date"
            type="date"
            value={otherDay}
            onChange={setOtherDay}
            required
          />
        )}
        <Stepper
          label="Nights"
          value={nights}
          min={1}
          max={MAX_NIGHTS}
          onChange={setNights}
          unit={(n) => (n === 1 ? 'night' : 'nights')}
        />
        {end && (
          <p className="hint quick-leaves">
            Check-out {showDay(end, { weekday: 'short', year: undefined })}
          </p>
        )}
        {propertyId &&
          (choices.length === 0 ? (
            <p className="note">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>This property has no active units yet.</span>
            </p>
          ) : (
            <Chips
              label="Unit"
              value={unitId}
              required
              onChange={setPicked}
              chips={choices.map((u) => ({
                value: u.id,
                label: u.name,
                note: !isFree(u) ? 'Booked' : u.base_rate ? rupees(u.base_rate) : undefined,
                disabled: !isFree(u),
              }))}
              hint={
                free && freeUnits.length === 0
                  ? 'Nothing is free for these dates. Try other dates.'
                  : undefined
              }
            />
          ))}
        <TextField
          label="Guest name"
          value={name}
          onChange={setName}
          maxLength={120}
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="next"
          required
        />
        <TextField
          label="Phone (optional)"
          type="tel"
          value={phone}
          onChange={setPhone}
          autoComplete="off"
          enterKeyHint="next"
          check={guestPhoneProblem}
        />
        <Chips
          label="Booked through"
          value={source}
          onChange={(v) => setSource(v as BookingSource)}
          chips={Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label }))}
        />
        <TextField
          label="Total for the stay in ₹ (optional)"
          value={total}
          onChange={setTotalTyped}
          inputMode="decimal"
          enterKeyHint="done"
          hint={
            totalTyped === undefined && suggested
              ? `${count(nights, 'night')} at the usual price. Change it if needed.`
              : undefined
          }
        />
        <details className="more">
          <summary>More details</summary>
          <div className="more-body">
            <TextField
              label="Number of guests"
              value={guests}
              onChange={setGuestsTyped}
              inputMode="numeric"
              required
            />
            {tooMany && (
              <p className="note">
                <TriangleAlert size={16} aria-hidden="true" />
                <span>
                  {unit.name} is set up for {count(unit.capacity ?? 0, 'guest')}. You can still
                  save.
                </span>
              </p>
            )}
            <TextField
              label="Notes (optional)"
              value={notes}
              onChange={setNotes}
              maxLength={4000}
              long
              hint="Do not write ID numbers here."
            />
          </div>
        </details>
      </div>
      <div className="editor-foot">
        <ErrorNote text={error} />
        <div className="editor-buttons">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={CalendarCheck} busy={busy}>
            Save booking
          </Button>
        </div>
      </div>
    </form>
  )
}

function Done({
  entry,
  unitName,
  propertyName,
  onAnother,
  onClose,
}: {
  entry: Entry
  unitName: string
  propertyName: string
  onAnother: () => void
  onClose: () => void
}) {
  return (
    <div className="editor">
      <div className="editor-scroll quick-done" role="status">
        <CircleCheck size={40} className="quick-done-icon" aria-hidden="true" />
        <h3>Booking {entry.reference} added</h3>
        <dl className="facts">
          <div>
            <dt>Guest</dt>
            <dd>{entry.guest_name}</dd>
          </div>
          <div>
            <dt>Stay</dt>
            <dd>
              {propertyName} · {unitName}
            </dd>
          </div>
          <div>
            <dt>Dates</dt>
            <dd>
              {showDay(entry.start_date)} – {showDay(entry.end_date)}
            </dd>
          </div>
          {entry.total_amount && (
            <div>
              <dt>Total</dt>
              <dd>{rupees(entry.total_amount)}</dd>
            </div>
          )}
        </dl>
        <p className="hint">The calendar and Overview are already updated.</p>
      </div>
      <div className="editor-foot">
        <div className="editor-buttons">
          <Button icon={Plus} onClick={onAnother}>
            Add another
          </Button>
          <a className="btn btn-primary" href={bookingHref(entry.id)} onClick={() => onClose()}>
            Open booking
          </a>
        </div>
      </div>
    </div>
  )
}
