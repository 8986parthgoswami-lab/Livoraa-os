import { useState } from 'react'
import { api, type City, type Me, type Property } from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { PropertyDetail } from './PropertyDetail'
import { ErrorNote, TextField } from './shared'

export function Properties({ me }: { me: Me }) {
  const properties = useLoad<Property[]>('/properties')
  const cities = useLoad<City[]>('/cities')
  const [openId, setOpenId] = useState<string | null>(null)
  const can = (capability: string) => me.capabilities.includes(capability)

  const open = properties.data?.find((p) => p.id === openId)
  if (open && properties.data) {
    return (
      <PropertyDetail
        key={open.id}
        property={open}
        properties={properties.data}
        cities={cities.data ?? []}
        can={can}
        onSwitch={setOpenId}
        onSaved={properties.reload}
      />
    )
  }

  const used = cities.data?.filter((c) => properties.data?.some((p) => p.city_id === c.id)) ?? []
  return (
    <>
      <section className="card" aria-labelledby="properties-heading">
        <h1 id="properties-heading">Properties</h1>
        <ErrorNote text={properties.error ?? cities.error} />
        {!properties.data && !properties.error && <p className="muted">Loading…</p>}
        {properties.data?.length === 0 && (
          <p className="muted">
            {can('property.create')
              ? 'No properties yet. Add a city, then your first property.'
              : 'No properties are assigned to you yet. Ask the owner.'}
          </p>
        )}
        {used.map((city) => (
          <section key={city.id} aria-label={city.name}>
            <h2 className="eyebrow">
              {city.name}, {city.state}
            </h2>
            <ul className="list">
              {properties.data
                ?.filter((p) => p.city_id === city.id)
                .map((p) => (
                  <li key={p.id}>
                    <button type="button" className="row" onClick={() => setOpenId(p.id)}>
                      <strong>{p.name}</strong>
                      {!p.is_active && <span className="pill">Inactive</span>}
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </section>
      {can('property.create') && cities.data && cities.data.length > 0 && (
        <AddProperty cities={cities.data} onAdded={properties.reload} />
      )}
      {can('city.manage') && (
        <>
          {cities.data && cities.data.length > 0 && (
            <section className="card" aria-labelledby="cities-heading">
              <h2 id="cities-heading">Cities</h2>
              <ul className="list">
                {cities.data.map((c) => (
                  <CityRow key={c.id} city={c} onSaved={cities.reload} />
                ))}
              </ul>
            </section>
          )}
          <AddCity onAdded={cities.reload} />
        </>
      )}
    </>
  )
}

function CityRow({ city, onSaved }: { city: City; onSaved: () => void }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(city.name)
  const [state, setState] = useState(city.state)
  const { busy, error, run } = useAction()
  return (
    <li className="stack item">
      <div className="row-static">
        <span>
          {city.name}, {city.state}
        </span>
        {!editing && (
          <button
            type="button"
            className="button-quiet"
            onClick={() => setEditing(true)}
            aria-label={`Edit city ${city.name}`}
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
            void run(async () => {
              await api('PATCH', `/cities/${city.id}`, { name, state })
              setEditing(false)
              onSaved()
            })
          }}
        >
          <TextField label="City name" value={name} onChange={setName} maxLength={80} required />
          <TextField label="State name" value={state} onChange={setState} maxLength={80} required />
          <ErrorNote text={error} />
          <button className="button" disabled={busy}>
            Save city
          </button>
          <button type="button" className="button-quiet" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </form>
      )}
    </li>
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
      <TextField label="City" value={name} onChange={setName} maxLength={80} required />
      <TextField label="State" value={state} onChange={setState} maxLength={80} required />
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
      <TextField label="Property name" value={name} onChange={setName} maxLength={120} required />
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
