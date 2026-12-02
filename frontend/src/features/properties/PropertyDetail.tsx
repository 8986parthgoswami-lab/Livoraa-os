import { useState } from 'react'
import {
  api,
  type City,
  type Photo,
  type Property,
  type Unit,
  type UnitKind,
} from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { changedFields, KIND_LABEL, rupees, STATUS_LABEL } from './format'
import { Logo, Photos } from './Photos'
import { ConfirmButton, ErrorNote, Fact, TextField } from './shared'
import { UnitDetail } from './UnitDetail'

export function PropertyDetail({
  property,
  properties,
  cities,
  can,
  onSwitch,
  onSaved,
}: {
  property: Property
  properties: Property[]
  cities: City[]
  can: (capability: string) => boolean
  onSwitch: (id: string | null) => void
  onSaved: () => void
}) {
  const path = `/properties/${property.id}`
  const units = useLoad<Unit[]>(`${path}/units`)
  const photos = useLoad<Photo[]>(`${path}/photos`)
  const [unitId, setUnitId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [filter, setFilter] = useState('')

  const unit = units.data?.find((u) => u.id === unitId)
  if (unit) {
    return (
      <UnitDetail
        key={unit.id}
        unit={unit}
        propertyName={property.name}
        photos={photos.data ?? []}
        can={can}
        onBack={() => setUnitId(null)}
        onSaved={units.reload}
        onPhotosChanged={photos.reload}
      />
    )
  }

  const city = cities.find((c) => c.id === property.city_id)
  const time = (t: string | null) => t?.slice(0, 5)
  const shownUnits = units.data?.filter((u) => !filter || u.status === filter)
  return (
    <>
      <button type="button" className="button-quiet" onClick={() => onSwitch(null)}>
        ← All properties
      </button>
      {properties.length > 1 && (
        <label className="field">
          Switch property
          <select value={property.id} onChange={(e) => onSwitch(e.target.value)}>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <section
        className="card card-accent"
        style={property.accent_color ? { borderTopColor: property.accent_color } : undefined}
        aria-labelledby="property-heading"
      >
        <h1 id="property-heading">{property.name}</h1>
        {!property.is_active && <span className="pill">Inactive</span>}
        <dl className="facts">
          <Fact label="City">{city && `${city.name}, ${city.state}`}</Fact>
          <Fact label="Address">{property.address}</Fact>
          <Fact label="Map">
            {property.map_link && (
              <a href={property.map_link} target="_blank" rel="noopener noreferrer">
                Open map
              </a>
            )}
          </Fact>
          <Fact label="Caretaker">{property.caretaker_name}</Fact>
          <Fact label="Caretaker phone">
            {property.caretaker_phone && (
              <a href={`tel:${property.caretaker_phone}`}>{property.caretaker_phone}</a>
            )}
          </Fact>
          <Fact label="Check-in from">{time(property.checkin_time)}</Fact>
          <Fact label="Check-out by">{time(property.checkout_time)}</Fact>
          <Fact label="Check-in instructions">{property.checkin_instructions}</Fact>
          <Fact label="House rules">{property.house_rules}</Fact>
        </dl>
        {can('property.edit') && !editing && (
          <button type="button" className="button-quiet" onClick={() => setEditing(true)}>
            Edit details
          </button>
        )}
      </section>
      {editing && (
        <DetailsForm
          property={property}
          cities={cities}
          canAdmin={can('property.admin')}
          onClose={() => setEditing(false)}
          onSaved={onSaved}
        />
      )}
      <section className="card" aria-labelledby="units-heading">
        <h2 id="units-heading">Units</h2>
        <ErrorNote text={units.error} />
        {!units.data && !units.error && <p className="muted">Loading…</p>}
        {units.data?.length === 0 && <p className="muted">No units yet.</p>}
        {units.data && units.data.length > 1 && (
          <label className="field">
            Show
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">All units ({units.data.length})</option>
              {Object.entries(STATUS_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label} ({units.data?.filter((u) => u.status === value).length})
                </option>
              ))}
            </select>
          </label>
        )}
        <ul className="list">
          {shownUnits?.map((u) => (
            <li key={u.id}>
              <button type="button" className="row" onClick={() => setUnitId(u.id)}>
                <span>
                  <strong>{u.name}</strong>
                  <span className="muted block">
                    {[
                      KIND_LABEL[u.kind],
                      u.capacity && `${u.capacity} guests`,
                      u.base_rate && rupees(u.base_rate),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className={`pill ${u.is_active ? `status-${u.status}` : ''}`}>
                  {u.is_active ? STATUS_LABEL[u.status] : 'Inactive'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {can('property.admin') && <AddUnit path={`${path}/units`} onAdded={units.reload} />}
      <ErrorNote text={photos.error} />
      {photos.data && (
        <>
          <Photos
            propertyId={property.id}
            photos={photos.data}
            canEdit={can('property.edit')}
            onChanged={photos.reload}
          />
          <Logo
            propertyId={property.id}
            photos={photos.data}
            canEdit={can('property.edit')}
            onChanged={photos.reload}
          />
        </>
      )}
    </>
  )
}

function DetailsForm({
  property,
  cities,
  canAdmin,
  onClose,
  onSaved,
}: {
  property: Property
  cities: City[]
  canAdmin: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState({
    name: property.name,
    city_id: property.city_id,
    address: property.address ?? '',
    map_link: property.map_link ?? '',
    caretaker_name: property.caretaker_name ?? '',
    caretaker_phone: property.caretaker_phone ?? '',
    checkin_time: property.checkin_time?.slice(0, 5) ?? '',
    checkout_time: property.checkout_time?.slice(0, 5) ?? '',
    checkin_instructions: property.checkin_instructions ?? '',
    house_rules: property.house_rules ?? '',
    accent_color: property.accent_color ?? '',
  })
  const { busy, error, run } = useAction()
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }))
  const save = (body: object) =>
    run(async () => {
      if (Object.keys(body).length > 0) await api('PATCH', `/properties/${property.id}`, body)
      onSaved()
      onClose()
    })

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        const { name, city_id, ...details } = form
        void save(
          changedFields(
            {
              ...property,
              checkin_time: property.checkin_time?.slice(0, 5) ?? null,
              checkout_time: property.checkout_time?.slice(0, 5) ?? null,
            },
            canAdmin ? { name, city_id, ...details } : details,
          ),
        )
      }}
    >
      <h2>Edit details</h2>
      {canAdmin && (
        <>
          <TextField
            label="Property name"
            value={form.name}
            onChange={set('name')}
            maxLength={120}
            required
          />
          <label className="field">
            Located in
            <select value={form.city_id} onChange={(e) => set('city_id')(e.target.value)} required>
              {cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}, {c.state}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <TextField
        label="Address"
        value={form.address}
        onChange={set('address')}
        maxLength={4000}
        long
      />
      <TextField
        label="Map link"
        type="url"
        value={form.map_link}
        onChange={set('map_link')}
        placeholder="https://"
      />
      <TextField
        label="Caretaker name"
        value={form.caretaker_name}
        onChange={set('caretaker_name')}
        maxLength={120}
      />
      <TextField
        label="Caretaker phone"
        type="tel"
        value={form.caretaker_phone}
        onChange={set('caretaker_phone')}
      />
      <TextField
        label="Check-in from"
        type="time"
        value={form.checkin_time}
        onChange={set('checkin_time')}
      />
      <TextField
        label="Check-out by"
        type="time"
        value={form.checkout_time}
        onChange={set('checkout_time')}
      />
      <TextField
        label="Check-in instructions"
        value={form.checkin_instructions}
        onChange={set('checkin_instructions')}
        maxLength={4000}
        long
      />
      <TextField
        label="House rules"
        value={form.house_rules}
        onChange={set('house_rules')}
        maxLength={4000}
        long
      />
      <p className="muted">
        House rules are kept in the activity log. Do not type passwords or guest details here.
      </p>
      <label className="field">
        Brand color
        <input
          type="color"
          value={form.accent_color || '#2f4a36'}
          onChange={(e) => set('accent_color')(e.target.value)}
        />
      </label>
      <ErrorNote text={error} />
      <button className="button" disabled={busy}>
        Save details
      </button>
      {canAdmin && (
        <ConfirmButton
          key={String(property.is_active)}
          label={property.is_active ? 'Deactivate property' : 'Activate property'}
          confirmLabel={
            property.is_active
              ? 'Tap again: staff will no longer see it'
              : 'Tap again to activate it for staff'
          }
          disabled={busy}
          onConfirm={() => void save({ is_active: !property.is_active })}
        />
      )}
      <button type="button" className="button-quiet" onClick={onClose}>
        Cancel
      </button>
    </form>
  )
}

function AddUnit({ path, onAdded }: { path: string; onAdded: () => void }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<UnitKind>('room')
  const [capacity, setCapacity] = useState('')
  const [rate, setRate] = useState('')
  const { busy, error, run } = useAction()
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await api('POST', path, {
            name,
            kind,
            capacity: capacity.trim() ? Number(capacity) : null,
            base_rate: rate.trim() || null,
          })
          setName('')
          onAdded()
        })
      }}
    >
      <h2>Add a unit</h2>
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
      <TextField
        label="Number of guests (optional)"
        value={capacity}
        onChange={setCapacity}
        inputMode="numeric"
      />
      <TextField
        label="Price per night in ₹ (optional)"
        value={rate}
        onChange={setRate}
        inputMode="decimal"
      />
      <ErrorNote text={error} />
      <button className="button" disabled={busy}>
        Add unit
      </button>
    </form>
  )
}
