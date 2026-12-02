import { useState } from 'react'
import { api, type City, type Me, type Property, type Unit, type UnitKind } from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'

const KIND_LABEL: Record<UnitKind, string> = {
  room: 'Room',
  apartment_suite: 'Apartment / Suite',
}

function ErrorNote({ text }: { text: string | null | undefined }) {
  return text ? (
    <p role="alert" className="error">
      {text}
    </p>
  ) : null
}

export function Properties({ me }: { me: Me }) {
  const properties = useLoad<Property[]>('/properties')
  const cities = useLoad<City[]>('/cities')
  const [openId, setOpenId] = useState<string | null>(null)
  const can = (capability: string) => me.capabilities.includes(capability)

  const open = properties.data?.find((p) => p.id === openId)
  if (open) {
    return (
      <PropertyDetail
        property={open}
        cities={cities.data ?? []}
        canEdit={can('property.edit')}
        canAdmin={can('property.admin')}
        onBack={() => setOpenId(null)}
        onSaved={properties.reload}
      />
    )
  }

  const cityName = (id: string) => cities.data?.find((c) => c.id === id)?.name ?? ''
  return (
    <>
      <section className="card" aria-labelledby="properties-heading">
        <h2 id="properties-heading">Properties</h2>
        <ErrorNote text={properties.error ?? cities.error} />
        {!properties.data && !properties.error && <p className="muted">Loading…</p>}
        {properties.data?.length === 0 && (
          <p className="muted">
            {can('property.create')
              ? 'No properties yet. Add a city, then your first property.'
              : 'No properties are assigned to you yet. Ask the owner.'}
          </p>
        )}
        <ul className="list">
          {properties.data?.map((p) => (
            <li key={p.id}>
              <button type="button" className="row" onClick={() => setOpenId(p.id)}>
                <span>
                  <strong>{p.name}</strong>
                  <span className="muted block">{cityName(p.city_id)}</span>
                </span>
                {!p.is_active && <span className="pill">Inactive</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
      {can('property.create') && cities.data && cities.data.length > 0 && (
        <AddProperty cities={cities.data} onAdded={properties.reload} />
      )}
      {can('city.manage') && <AddCity onAdded={cities.reload} />}
    </>
  )
}

function AddCity({ onAdded }: { onAdded: () => void }) {
  const [name, setName] = useState('')
  const [state, setState] = useState('')
  const { busy, error, run } = useAction()
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await api('POST', '/cities', { name, state })
          setName('')
          setState('')
          onAdded()
        })
      }}
    >
      <h2>Add a city</h2>
      <label className="field">
        City
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
      </label>
      <label className="field">
        State
        <input value={state} onChange={(e) => setState(e.target.value)} maxLength={80} required />
      </label>
      <ErrorNote text={error} />
      <button className="button" disabled={busy}>
        Add city
      </button>
    </form>
  )
}

function AddProperty({ cities, onAdded }: { cities: City[]; onAdded: () => void }) {
  const [name, setName] = useState('')
  const [cityId, setCityId] = useState('')
  const { busy, error, run } = useAction()
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await api('POST', '/properties', { name, city_id: cityId })
          setName('')
          onAdded()
        })
      }}
    >
      <h2>Add a property</h2>
      <label className="field">
        Property name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
      </label>
      <label className="field">
        Located in
        <select value={cityId} onChange={(e) => setCityId(e.target.value)} required>
          <option value="">Choose a city</option>
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}, {c.state}
            </option>
          ))}
        </select>
      </label>
      <ErrorNote text={error} />
      <button className="button" disabled={busy}>
        Add property
      </button>
    </form>
  )
}

function PropertyDetail({
  property,
  cities,
  canEdit,
  canAdmin,
  onBack,
  onSaved,
}: {
  property: Property
  cities: City[]
  canEdit: boolean
  canAdmin: boolean
  onBack: () => void
  onSaved: () => void
}) {
  const path = `/properties/${property.id}`
  const units = useLoad<Unit[]>(`${path}/units`)
  const [name, setName] = useState(property.name)
  const [cityId, setCityId] = useState(property.city_id)
  const save = useAction()

  return (
    <>
      <button type="button" className="button-quiet" onClick={onBack}>
        ← All properties
      </button>
      <section className="card" aria-labelledby="property-heading">
        <h2 id="property-heading">
          {property.name} {!property.is_active && <span className="pill">Inactive</span>}
        </h2>
        {canEdit && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              void save.run(async () => {
                await api('PATCH', path, { name, city_id: cityId })
                onSaved()
              })
            }}
          >
            <label className="field">
              Property name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                required
              />
            </label>
            <label className="field">
              Located in
              <select value={cityId} onChange={(e) => setCityId(e.target.value)} required>
                {cities.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}, {c.state}
                  </option>
                ))}
              </select>
            </label>
            <button className="button" disabled={save.busy}>
              Save property
            </button>
          </form>
        )}
        {canAdmin && (
          <button
            type="button"
            className="button-quiet"
            disabled={save.busy}
            onClick={() =>
              void save.run(async () => {
                await api('PATCH', path, { is_active: !property.is_active })
                onSaved()
              })
            }
          >
            {property.is_active ? 'Deactivate property' : 'Activate property'}
          </button>
        )}
        <ErrorNote text={save.error} />
      </section>
      <section className="card" aria-labelledby="units-heading">
        <h2 id="units-heading">Units</h2>
        <ErrorNote text={units.error} />
        {!units.data && !units.error && <p className="muted">Loading…</p>}
        {units.data?.length === 0 && <p className="muted">No units yet.</p>}
        <ul className="list">
          {units.data?.map((u) => (
            <UnitRow
              key={u.id}
              unit={u}
              path={`${path}/units/${u.id}`}
              canEdit={canEdit}
              canAdmin={canAdmin}
              onSaved={units.reload}
            />
          ))}
        </ul>
      </section>
      {canAdmin && <AddUnit path={`${path}/units`} onAdded={units.reload} />}
    </>
  )
}

function UnitRow({
  unit,
  path,
  canEdit,
  canAdmin,
  onSaved,
}: {
  unit: Unit
  path: string
  canEdit: boolean
  canAdmin: boolean
  onSaved: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(unit.name)
  const [kind, setKind] = useState(unit.kind)
  const { busy, error, run } = useAction()
  const patch = (body: object) =>
    run(async () => {
      await api('PATCH', path, body)
      setEditing(false)
      onSaved()
    })

  return (
    <li className="stack item">
      <div className="row-static">
        <span>
          <strong>{unit.name}</strong>
          <span className="muted block">{KIND_LABEL[unit.kind]}</span>
        </span>
        {!unit.is_active && <span className="pill">Inactive</span>}
        {canEdit && !editing && (
          <button
            type="button"
            className="button-quiet"
            onClick={() => setEditing(true)}
            aria-label={`Edit unit ${unit.name}`}
          >
            Edit
          </button>
        )}
      </div>
      {editing && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void patch({ name, kind })
          }}
        >
          <UnitFields name={name} setName={setName} kind={kind} setKind={setKind} />
          <button className="button" disabled={busy}>
            Save unit
          </button>
          {canAdmin && (
            <button
              type="button"
              className="button-quiet"
              disabled={busy}
              onClick={() => void patch({ is_active: !unit.is_active })}
            >
              {unit.is_active ? 'Deactivate unit' : 'Activate unit'}
            </button>
          )}
          <button type="button" className="button-quiet" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </form>
      )}
      <ErrorNote text={error} />
    </li>
  )
}

function UnitFields({
  name,
  setName,
  kind,
  setKind,
}: {
  name: string
  setName: (v: string) => void
  kind: UnitKind
  setKind: (v: UnitKind) => void
}) {
  return (
    <>
      <label className="field">
        Unit name or number
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
      </label>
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
  )
}

function AddUnit({ path, onAdded }: { path: string; onAdded: () => void }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<UnitKind>('room')
  const { busy, error, run } = useAction()
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await api('POST', path, { name, kind })
          setName('')
          onAdded()
        })
      }}
    >
      <h2>Add a unit</h2>
      <UnitFields name={name} setName={setName} kind={kind} setKind={setKind} />
      <ErrorNote text={error} />
      <button className="button" disabled={busy}>
        Add unit
      </button>
    </form>
  )
}
