import { useState } from 'react'
import { api, type Photo, type Unit, type UnitKind, type UnitStatus } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { changedFields, KIND_LABEL, rupees, STATUS_LABEL } from './format'
import { Photos } from './Photos'
import { QrCode } from './QrCode'
import { ConfirmButton, ErrorNote, Fact, TextField } from './shared'

export function UnitDetail({
  unit,
  propertyName,
  photos,
  can,
  onBack,
  onSaved,
  onPhotosChanged,
}: {
  unit: Unit
  propertyName: string
  photos: Photo[]
  can: (capability: string) => boolean
  onBack: () => void
  onSaved: () => void
  onPhotosChanged: () => void
}) {
  const path = `/properties/${unit.property_id}/units/${unit.id}`
  return (
    <>
      <button type="button" className="button-quiet" onClick={onBack}>
        ← {propertyName}
      </button>
      <section className="card" aria-labelledby="unit-heading">
        <div className="row-static">
          <h1 id="unit-heading">{unit.name}</h1>
          <span className={`pill ${unit.is_active ? `status-${unit.status}` : ''}`}>
            {unit.is_active ? STATUS_LABEL[unit.status] : 'Inactive'}
          </span>
        </div>
        <dl className="facts">
          <Fact label="Type">{KIND_LABEL[unit.kind]}</Fact>
          <Fact label="Guests">{unit.capacity}</Fact>
          <Fact label="Price per night">{unit.base_rate && rupees(unit.base_rate)}</Fact>
          <Fact label="Tax rate">{unit.tax_rate && `${unit.tax_rate}%`}</Fact>
          <Fact label="Amenities">{unit.amenities.join(', ')}</Fact>
          <Fact label="Status note">{unit.status_note}</Fact>
          {!unit.is_active && <Fact label="Last status">{STATUS_LABEL[unit.status]}</Fact>}
        </dl>
      </section>
      {can('unit.status') && (
        <StatusForm key={unit.status_changed_at} unit={unit} path={path} onSaved={onSaved} />
      )}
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
      {can('qr.view') && (
        <QrCode
          path={path}
          propertyName={propertyName}
          unitName={unit.name}
          canReplace={can('property.admin')}
        />
      )}
    </>
  )
}

function StatusForm({ unit, path, onSaved }: { unit: Unit; path: string; onSaved: () => void }) {
  const [status, setStatus] = useState<UnitStatus>(unit.status)
  const [note, setNote] = useState(unit.status_note ?? '')
  const { busy, error, run } = useAction()
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await api('PUT', `${path}/status`, { status, note: note.trim() || null })
          onSaved()
        })
      }}
    >
      <h2>Change status</h2>
      <label className="field">
        Status
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as UnitStatus)
            setNote('')
          }}
        >
          {Object.entries(STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">
        Notes are kept in the activity log. Do not type passwords, ID numbers or guest details.
      </p>
      <TextField label="Note (optional)" value={note} onChange={setNote} maxLength={200} />
      <ErrorNote text={error} />
      <button className="button" disabled={busy}>
        Save status
      </button>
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
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()

  const save = (body: object) =>
    run(async () => {
      setSaved(false)
      if (Object.keys(body).length > 0) {
        const result = await api<Unit>('PATCH', path, body)
        // Only the fields just sent; the rest may hold other people's newer values.
        const sent = Object.entries(result).filter(([key]) => key in body)
        setBase((b) => ({ ...b, ...Object.fromEntries(sent) }))
      }
      setSaved(true)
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
      {canAdmin && (
        <>
          <TextField
            label="Unit name or number"
            value={name}
            onChange={setName}
            maxLength={80}
            required
          />
          <label className="field">
            Type
            <select value={kind} onChange={(e) => setKind(e.target.value as UnitKind)}>
              {Object.entries(KIND_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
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
      <TextField
        label="Amenities (separate with commas)"
        value={amenities}
        onChange={setAmenities}
        placeholder="Wi-Fi, AC, Geyser"
      />
      <ErrorNote text={error} />
      {saved && !error && (
        <p role="status" className="success">
          Saved.
        </p>
      )}
      <button className="button" disabled={busy}>
        Save unit
      </button>
      {canAdmin && (
        <ConfirmButton
          key={String(unit.is_active)}
          label={unit.is_active ? 'Deactivate unit' : 'Activate unit'}
          confirmLabel={unit.is_active ? 'Tap again to deactivate' : 'Tap again to activate'}
          disabled={busy}
          onConfirm={() => void save({ is_active: !unit.is_active })}
        />
      )}
    </form>
  )
}
