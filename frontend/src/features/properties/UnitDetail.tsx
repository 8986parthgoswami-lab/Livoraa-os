import { useState } from 'react'
import { Power } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { api, type Photo, type Unit, type UnitKind, type UnitStatus } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { ConfirmButton } from '../../ui/Dialog'
import { SelectField, TextField } from '../../ui/Field'
import { Card, ErrorNote, Fact, PageHeader } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { CalendarLinks } from './CalendarLinks'
import { changedFields, KIND_LABEL, options, rupees, STATUS_LABEL } from './format'
import { Photos } from './Photos'
import { QrCode } from './QrCode'
import { StatusBadge } from './StatusBadge'

export function UnitDetail({
  unit,
  propertyName,
  photos,
  onSaved,
  onPhotosChanged,
}: {
  unit: Unit
  propertyName: string
  photos: Photo[]
  onSaved: () => void
  onPhotosChanged: () => void
}) {
  const { can } = useWorkspace()
  const path = `/properties/${unit.property_id}/units/${unit.id}`
  const hasSide = can('unit.status') || can('qr.view')
  return (
    <>
      <PageHeader title={unit.name} subtitle={propertyName} badge={<StatusBadge unit={unit} />} />
      <div className={hasSide ? 'split' : 'stack'}>
        <div className="stack">
          <Card title="Details">
            <dl className="facts facts-row">
              <Fact label="Type">{KIND_LABEL[unit.kind]}</Fact>
              <Fact label="Guests">{unit.capacity}</Fact>
              <Fact label="Price per night">{unit.base_rate && rupees(unit.base_rate)}</Fact>
              <Fact label="Tax rate">{unit.tax_rate && `${Number(unit.tax_rate)}%`}</Fact>
              <Fact label="Amenities">{unit.amenities.join(', ')}</Fact>
              <Fact label="Status note">{unit.status_note}</Fact>
              {!unit.is_active && <Fact label="Last status">{STATUS_LABEL[unit.status]}</Fact>}
            </dl>
          </Card>
          {can('property.edit') && (
            <UnitForm unit={unit} path={path} canAdmin={can('property.admin')} onSaved={onSaved} />
          )}
          <Photos
            propertyId={unit.property_id}
            unitId={unit.id}
            photos={photos}
            canEdit={can('property.edit')}
            onChanged={onPhotosChanged}
          />
        </div>
        {hasSide && (
          <div className="stack">
            {can('unit.status') && (
              <StatusForm key={unit.status_changed_at} unit={unit} path={path} onSaved={onSaved} />
            )}
            {can('qr.view') && (
              <QrCode
                path={path}
                propertyName={propertyName}
                unitName={unit.name}
                canReplace={can('property.admin')}
              />
            )}
            {can('ical.manage') && <CalendarLinks path={path} />}
          </div>
        )}
      </div>
    </>
  )
}

function StatusForm({ unit, path, onSaved }: { unit: Unit; path: string; onSaved: () => void }) {
  const [status, setStatus] = useState<UnitStatus>(unit.status)
  const [note, setNote] = useState(unit.status_note ?? '')
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await api('PUT', `${path}/status`, { status, note: note.trim() || null })
          toast(`Status saved: ${STATUS_LABEL[status]}.`)
          onSaved()
        })
      }}
    >
      <h2>Change status</h2>
      <SelectField
        label="Status"
        value={status}
        onChange={(v) => {
          setStatus(v as UnitStatus)
          setNote('')
        }}
        options={options(STATUS_LABEL)}
      />
      <TextField
        label="Note (optional)"
        hint="Notes are kept in the activity log. Do not type passwords, ID numbers or guest details."
        value={note}
        onChange={setNote}
        maxLength={200}
      />
      <ErrorNote text={error} />
      <div className="actions">
        <Button type="submit" variant="primary" busy={busy}>
          Save status
        </Button>
      </div>
    </form>
  )
}

function UnitForm({
  unit,
  path,
  canAdmin,
  onSaved,
}: {
  unit: Unit
  path: string
  canAdmin: boolean
  onSaved: () => void
}) {
  // What this form started from. Comparing with a refreshed unit instead would send back old
  // values and undo someone else's change.
  const [base, setBase] = useState(unit)
  const [name, setName] = useState(unit.name)
  const [kind, setKind] = useState(unit.kind)
  const [tax, setTax] = useState(unit.tax_rate ?? '')
  const [capacity, setCapacity] = useState(unit.capacity?.toString() ?? '')
  const [rate, setRate] = useState(unit.base_rate ?? '')
  const [amenities, setAmenities] = useState(unit.amenities.join(', '))
  const { busy, error, run } = useAction()
  const toast = useToast()

  const save = (body: object) =>
    run(async () => {
      if (Object.keys(body).length > 0) {
        const result = await api<Unit>('PATCH', path, body)
        // Only the fields just sent; the rest may hold other people's newer values.
        const sent = Object.entries(result).filter(([key]) => key in body)
        setBase((b) => ({ ...b, ...Object.fromEntries(sent) }))
      }
      toast('Saved.')
      onSaved()
    })

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        const before = { ...base, capacity: base.capacity?.toString() ?? null }
        const text = { capacity, base_rate: rate, ...(canAdmin ? { name, tax_rate: tax } : {}) }
        const { capacity: newCapacity, ...rest } = changedFields(before, text)
        const list = amenities
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean)
        void save({
          ...rest,
          ...(newCapacity === undefined
            ? {}
            : { capacity: newCapacity === null ? null : Number(newCapacity) }),
          ...(list.join('\n') === base.amenities.join('\n') ? {} : { amenities: list }),
          ...(canAdmin && kind !== base.kind ? { kind } : {}),
        })
      }}
    >
      <h2>Edit unit</h2>
      <div className="form-grid">
        {canAdmin && (
          <>
            <TextField
              label="Unit name or number"
              value={name}
              onChange={setName}
              maxLength={80}
              required
            />
            <SelectField
              label="Type"
              value={kind}
              onChange={(v) => setKind(v as UnitKind)}
              options={options(KIND_LABEL)}
            />
          </>
        )}
        <TextField
          label="Number of guests"
          value={capacity}
          onChange={setCapacity}
          inputMode="numeric"
        />
        <TextField
          label="Price per night (₹)"
          value={rate}
          onChange={setRate}
          inputMode="decimal"
          placeholder="2500"
        />
        {canAdmin && (
          <TextField label="Tax rate (%)" value={tax} onChange={setTax} inputMode="decimal" />
        )}
        <div className="span-2">
          <TextField
            label="Amenities (separate with commas)"
            value={amenities}
            onChange={setAmenities}
            placeholder="Wi-Fi, AC, Geyser"
          />
        </div>
      </div>
      <ErrorNote text={error} />
      <div className="actions">
        <Button type="submit" variant="primary" busy={busy}>
          Save unit
        </Button>
        {canAdmin && (
          <ConfirmButton
            label={unit.is_active ? 'Deactivate unit' : 'Activate unit'}
            icon={Power}
            danger={unit.is_active}
            title={unit.is_active ? `Deactivate ${unit.name}?` : `Activate ${unit.name}?`}
            body={
              unit.is_active
                ? 'Reception will no longer see it. Nothing is deleted, and you can activate it again.'
                : 'It will be visible to staff again.'
            }
            confirmLabel={unit.is_active ? 'Deactivate' : 'Activate'}
            disabled={busy}
            onConfirm={() => void save({ is_active: !unit.is_active })}
          />
        )}
      </div>
    </form>
  )
}
