import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { api, type BookingSource, type Entry, type Property, type Unit } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { SelectField, TextField } from '../../ui/Field'
import { ErrorNote } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { changedFields, count, indianPhoneProblem, options, rupees } from '../properties/format'
import { addDays, isDay, nightsBetween, SOURCE_LABEL } from './format'

export interface Place {
  propertyId?: string
  unitId?: string
  start?: string
}

/** Which of a property's units have these nights free. Undefined until known. */
function useFree(propertyId: string, start: string, end: string) {
  const valid = propertyId !== '' && isDay(start) && isDay(end) && end > start
  const key = valid ? `property_id=${propertyId}&start=${start}&end=${end}` : ''
  const [found, setFound] = useState<{ key: string; ids: string[] }>()
  useEffect(() => {
    if (!key) return
    let cancelled = false
    api<{ id: string }[]>('GET', `/availability?${key}`).then(
      (units) => !cancelled && setFound({ key, ids: units.map((u) => u.id) }),
      // Only a hint: saving checks the dates again.
      () => undefined,
    )
    return () => {
      cancelled = true
    }
  }, [key])
  return found && found.key === key ? found.ids : undefined
}

export function UnitAndDates({
  properties,
  units,
  propertyId,
  unitId,
  start,
  end,
  onChange,
  own,
  fixed = false,
}: {
  properties: Property[]
  units: Unit[]
  propertyId: string
  unitId: string
  start: string
  end: string
  onChange: (next: { propertyId: string; unitId: string; start: string; end: string }) => void
  /** The entry being edited does not stand in its own way. */
  own?: Entry
  fixed?: boolean
}) {
  const free = useFree(propertyId, start, end)
  const choices = units.filter(
    (u) => u.property_id === propertyId && (u.is_active || u.id === own?.unit_id),
  )
  const set = (next: Partial<{ propertyId: string; unitId: string; start: string; end: string }>) =>
    onChange({ propertyId, unitId, start, end, ...next })
  if (fixed) return null
  return (
    <>
      <div className="form-grid">
        <TextField
          label="Check-in"
          type="date"
          value={start}
          required
          onChange={(v) =>
            set({ start: v, end: isDay(v) && end !== '' && end <= v ? addDays(v, 1) : end })
          }
        />
        <TextField
          label="Check-out"
          type="date"
          value={end}
          required
          check={(v) => (isDay(start) && isDay(v) && v <= start ? 'Choose a later date.' : '')}
          onChange={(v) => set({ end: v })}
        />
      </div>
      <div className="form-grid">
        <SelectField
          label="Property"
          value={propertyId}
          required
          onChange={(v) => set({ propertyId: v, unitId: '' })}
          options={[['', 'Choose a property'], ...properties.map((p) => [p.id, p.name] as const)]}
        />
        <SelectField
          label="Unit"
          value={unitId}
          required
          onChange={(v) => set({ unitId: v })}
          options={[
            ['', 'Choose a unit'],
            ...choices.map(
              (u) =>
                [
                  u.id,
                  free && !free.includes(u.id) && u.id !== own?.unit_id
                    ? `${u.name} (not free)`
                    : u.name,
                ] as const,
            ),
          ]}
        />
      </div>
    </>
  )
}

export function BookingForm({
  properties,
  units,
  place = {},
  entry,
  fromImport,
  onClose,
  onSaved,
}: {
  properties: Property[]
  units: Unit[]
  place?: Place
  /** Edit this booking instead of adding one. */
  entry?: Entry
  /** Turn this outside calendar event into a booking. */
  fromImport?: Entry
  onClose: () => void
  onSaved: (saved: Entry) => void
}) {
  const { can } = useWorkspace()
  const base = entry ?? fromImport
  const full = !entry || can('booking.manage')
  const active = properties.filter((p) => p.is_active || p.id === base?.property_id)
  const onlyOne = active.length === 1 ? active[0].id : ''
  const [where, setWhere] = useState({
    propertyId: base?.property_id ?? place.propertyId ?? onlyOne,
    unitId: base?.unit_id ?? place.unitId ?? '',
    start: base?.start_date ?? place.start ?? '',
    end: base?.end_date ?? (place.start ? addDays(place.start, 1) : ''),
  })
  const [name, setName] = useState(entry?.guest_name ?? '')
  const [phone, setPhone] = useState(entry?.guest_phone ?? '')
  const [guests, setGuests] = useState(String(entry?.guests_count ?? ''))
  const [source, setSource] = useState<string>(base?.source ?? 'direct')
  const [total, setTotal] = useState(entry?.total_amount ?? '')
  const [notes, setNotes] = useState(entry?.notes ?? '')
  const { busy, error, run } = useAction()
  const toast = useToast()

  const unit = units.find((u) => u.id === where.unitId)
  const tooMany = unit?.capacity && Number(guests) > unit.capacity
  const nights =
    isDay(where.start) && isDay(where.end) && where.end > where.start
      ? nightsBetween(where.start, where.end)
      : 0

  const save = () =>
    run(async () => {
      const text = { guest_name: name, guest_phone: phone, notes }
      const all = {
        ...text,
        property_id: where.propertyId,
        unit_id: where.unitId,
        start_date: where.start,
        end_date: where.end,
        source,
        total_amount: total,
      }
      let saved: Entry
      if (entry) {
        const changes: Record<string, unknown> = changedFields(
          entry as unknown as Record<string, unknown>,
          full ? all : text,
        )
        if (Number(guests) !== entry.guests_count) changes.guests_count = Number(guests)
        saved = await api<Entry>('PATCH', `/bookings/${entry.id}`, changes)
        toast('Booking saved.')
      } else {
        saved = await api<Entry>('POST', '/bookings', {
          ...changedFields({}, all),
          guests_count: Number(guests),
          import_id: fromImport?.id ?? null,
        })
        toast(`Booking ${saved.reference ?? ''} added.`)
      }
      onSaved(saved)
    })

  return (
    <Dialog
      title={entry ? 'Edit booking' : fromImport ? 'Add guest details' : 'New booking'}
      subtitle={entry?.reference ?? undefined}
      onClose={onClose}
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <UnitAndDates
          {...where}
          properties={active}
          units={units}
          own={base}
          fixed={!full || !!fromImport}
          onChange={setWhere}
        />
        <TextField label="Guest name" value={name} onChange={setName} maxLength={120} required />
        <div className="form-grid">
          <TextField
            label="Phone (optional)"
            type="tel"
            value={phone}
            onChange={setPhone}
            check={guestPhoneProblem}
          />
          <TextField
            label="Number of guests"
            value={guests}
            onChange={setGuests}
            inputMode="numeric"
            required
          />
        </div>
        {tooMany && (
          <p className="note">
            <TriangleAlert size={16} aria-hidden="true" />
            <span>
              {unit.name} is set up for {count(unit.capacity ?? 0, 'guest')}. You can still save.
            </span>
          </p>
        )}
        {full && (
          <div className="form-grid">
            <SelectField
              label="Booked through"
              value={source}
              onChange={(v) => setSource(v as BookingSource)}
              options={options(SOURCE_LABEL)}
            />
            <TextField
              label="Total for the stay in ₹ (optional)"
              value={total}
              onChange={setTotal}
              inputMode="decimal"
              hint={
                nights > 0 && unit?.base_rate
                  ? `${count(nights, 'night')} at the usual price: ${rupees(String(Number(unit.base_rate) * nights))}`
                  : undefined
              }
            />
          </div>
        )}
        <TextField
          label="Notes (optional)"
          value={notes}
          onChange={setNotes}
          maxLength={4000}
          long
          hint="Do not write ID numbers here."
        />
        <ErrorNote text={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            {entry ? 'Save' : 'Add booking'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

/** Guests may come from abroad, so any number with a country code is fine. */
function guestPhoneProblem(text: string): string {
  return /^\+[1-9]\d{7,14}$/.test(text.replace(/[\s\-()]/g, '')) ? '' : indianPhoneProblem(text)
}

export function BlockForm({
  properties,
  units,
  entry,
  onClose,
  onSaved,
}: {
  properties: Property[]
  units: Unit[]
  entry?: Entry
  onClose: () => void
  onSaved: () => void
}) {
  const active = properties.filter((p) => p.is_active || p.id === entry?.property_id)
  const [where, setWhere] = useState({
    propertyId: entry?.property_id ?? (active.length === 1 ? active[0].id : ''),
    unitId: entry?.unit_id ?? '',
    start: entry?.start_date ?? '',
    end: entry?.end_date ?? '',
  })
  const [reason, setReason] = useState(entry?.reason ?? '')
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <Dialog title={entry ? 'Edit blocked dates' : 'Block dates'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            const dates = { start_date: where.start, end_date: where.end, reason }
            if (entry) {
              const before = entry as unknown as Record<string, unknown>
              await api('PATCH', `/blocks/${entry.id}`, changedFields(before, dates))
            } else {
              await api('POST', '/blocks', {
                ...dates,
                property_id: where.propertyId,
                unit_id: where.unitId,
              })
            }
            toast('Dates blocked.')
            onSaved()
          })
        }}
      >
        {entry ? (
          <div className="form-grid">
            <TextField
              label="From"
              type="date"
              value={where.start}
              required
              onChange={(start) => setWhere({ ...where, start })}
            />
            <TextField
              label="Free again from"
              type="date"
              value={where.end}
              required
              check={(v) =>
                isDay(where.start) && isDay(v) && v <= where.start ? 'Choose a later date.' : ''
              }
              onChange={(end) => setWhere({ ...where, end })}
            />
          </div>
        ) : (
          <UnitAndDates {...where} properties={active} units={units} onChange={setWhere} />
        )}
        <p className="hint">The last date stays free: someone can check in on that day.</p>
        <TextField
          label="Reason"
          value={reason}
          onChange={setReason}
          maxLength={500}
          placeholder="Repairs"
          required
        />
        <ErrorNote text={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            {entry ? 'Save' : 'Block dates'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
