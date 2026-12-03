import { useState } from 'react'
import { Building2, MapPin, Pencil, Plus, SearchX } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { api, type City, type Photo, type Property } from '../../lib/client'
import { useAction, useLoad, useUnits } from '../../lib/hooks'
import { propertyHref } from '../../lib/router'
import { Button, IconButton } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { SearchField, SelectField, TextField } from '../../ui/Field'
import { Badge, Card, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { DetailsForm } from './DetailsForm'
import { count } from './format'

type Open = { kind: 'add' } | { kind: 'cities' } | { kind: 'edit'; property: Property }

export function Properties() {
  const { can, properties, cities, error, reloadProperties, reloadCities } = useWorkspace()
  const units = useUnits(properties?.map((p) => p.id))
  const [search, setSearch] = useState('')
  const [cityId, setCityId] = useState('')
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState<Open | null>(null)
  const close = () => setOpen(null)

  const needle = search.trim().toLowerCase()
  const shown = properties?.filter(
    (p) =>
      (!needle || p.name.toLowerCase().includes(needle)) &&
      (!cityId || p.city_id === cityId) &&
      (!status || p.is_active === (status === 'active')),
  )
  const used = cities?.filter((c) => shown?.some((p) => p.city_id === c.id)) ?? []
  const hasCity = !!cities?.length
  const loaded = properties && cities

  return (
    <>
      <PageHeader title="Properties" subtitle="Manage all your properties and accommodation units.">
        {can('city.manage') && (
          <Button
            icon={MapPin}
            variant={loaded && !hasCity ? 'primary' : 'secondary'}
            onClick={() => setOpen({ kind: 'cities' })}
          >
            Manage cities
          </Button>
        )}
        {can('property.create') && hasCity && (
          <Button variant="primary" icon={Plus} onClick={() => setOpen({ kind: 'add' })}>
            Add property
          </Button>
        )}
      </PageHeader>
      <ErrorNote text={error} />
      {!loaded && !error && (
        <Card>
          <Skeleton rows={5} />
        </Card>
      )}
      {loaded && properties.length === 0 && (
        <Card>
          <EmptyState icon={Building2} title="No properties yet">
            {can('property.create')
              ? hasCity
                ? 'Add your first property to get started.'
                : 'Add a city first, then your first property.'
              : 'No properties are assigned to you yet. Ask the owner.'}
          </EmptyState>
        </Card>
      )}
      {loaded && properties.length > 1 && (
        <div className="filters">
          <SearchField label="Search properties" value={search} onChange={setSearch} />
          <SelectField
            hideLabel
            label="Filter by city"
            value={cityId}
            onChange={setCityId}
            options={[
              ['', 'All cities'],
              ...cities
                .filter((c) => properties.some((p) => p.city_id === c.id))
                .map((c) => [c.id, c.name] as const),
            ]}
          />
          {/* Other roles are never sent inactive properties. */}
          {can('property.admin') && (
            <SelectField
              hideLabel
              label="Filter by status"
              value={status}
              onChange={setStatus}
              options={[
                ['', 'All statuses'],
                ['active', 'Active'],
                ['inactive', 'Inactive'],
              ]}
            />
          )}
        </div>
      )}
      {loaded && properties.length > 0 && shown?.length === 0 && (
        <Card>
          <EmptyState icon={SearchX} title="No properties match">
            Try a different search or filter.
          </EmptyState>
        </Card>
      )}
      {used.map((city) => (
        <section key={city.id} aria-label={city.name} className="city-group">
          <h2>
            {city.name} <span className="hint">{city.state}</span>
          </h2>
          <ul className="property-grid">
            {shown
              ?.filter((p) => p.city_id === city.id)
              .map((p) => (
                <PropertyCard
                  key={p.id}
                  property={p}
                  units={units.data?.filter((u) => u.property_id === p.id).length}
                  onEdit={
                    can('property.edit') ? () => setOpen({ kind: 'edit', property: p }) : undefined
                  }
                />
              ))}
          </ul>
        </section>
      ))}
      {open?.kind === 'add' && cities && (
        <AddProperty cities={cities} onClose={close} onAdded={reloadProperties} />
      )}
      {open?.kind === 'cities' && cities && (
        <Cities cities={cities} onClose={close} onSaved={reloadCities} />
      )}
      {open?.kind === 'edit' && (
        <DetailsForm
          property={open.property}
          cities={cities ?? []}
          canAdmin={can('property.admin')}
          onClose={close}
          onSaved={reloadProperties}
        />
      )}
    </>
  )
}

function PropertyCard({
  property,
  units,
  onEdit,
}: {
  property: Property
  units?: number
  onEdit?: () => void
}) {
  const path = `/properties/${property.id}/photos`
  const photos = useLoad<Photo[]>(path)
  const cover = photos.data?.find((p) => p.purpose === 'photo' && p.unit_id === null)
  return (
    <li className="property-card">
      <div className="cover">
        {cover ? (
          <img src={`/api${path}/${cover.id}`} alt="" loading="lazy" />
        ) : (
          <Building2 size={32} strokeWidth={1.25} aria-hidden="true" />
        )}
      </div>
      <div className="property-card-body">
        <h3>
          <a href={propertyHref(property.id)}>{property.name}</a>
        </h3>
        <p className="secondary">{units === undefined ? '— units' : count(units, 'unit')}</p>
        <div className="property-card-foot">
          {property.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
          {onEdit && (
            <Button
              variant="ghost"
              icon={Pencil}
              onClick={onEdit}
              aria-label={`Edit ${property.name}`}
            >
              Edit
            </Button>
          )}
        </div>
      </div>
    </li>
  )
}

function Cities({
  cities,
  onClose,
  onSaved,
}: {
  cities: City[]
  onClose: () => void
  onSaved: () => void
}) {
  const [editing, setEditing] = useState<City | null>(null)
  return (
    <Dialog title="Cities" onClose={onClose}>
      {cities.length > 0 && (
        <ul className="list">
          {cities.map((c) => (
            <li key={c.id}>
              {editing?.id === c.id ? (
                <CityForm
                  city={editing}
                  onDone={() => {
                    setEditing(null)
                    onSaved()
                  }}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <div className="row">
                  <span>
                    {c.name}, <span className="secondary">{c.state}</span>
                  </span>
                  <IconButton
                    label={`Edit city ${c.name}`}
                    icon={Pencil}
                    onClick={() => setEditing(c)}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <AddCity onAdded={onSaved} />
    </Dialog>
  )
}

function CityForm({
  city,
  onDone,
  onCancel,
}: {
  city: City
  onDone: () => void
  onCancel: () => void
}) {
  const [name, setName] = useState(city.name)
  const [state, setState] = useState(city.state)
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await api('PATCH', `/cities/${city.id}`, { name, state })
          toast('City saved.')
          onDone()
        })
      }}
    >
      <div className="form-grid">
        <TextField label="City name" value={name} onChange={setName} maxLength={80} required />
        <TextField label="State name" value={state} onChange={setState} maxLength={80} required />
      </div>
      <ErrorNote text={error} />
      <div className="actions">
        <Button type="submit" variant="primary" busy={busy}>
          Save city
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

function AddCity({ onAdded }: { onAdded: () => void }) {
  const [name, setName] = useState('')
  const [state, setState] = useState('')
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          await api('POST', '/cities', { name, state })
          toast(`${name} added.`)
          setName('')
          setState('')
          onAdded()
        })
      }}
    >
      <h3>Add a city</h3>
      <div className="form-grid">
        <TextField label="City" value={name} onChange={setName} maxLength={80} required />
        <TextField label="State" value={state} onChange={setState} maxLength={80} required />
      </div>
      <ErrorNote text={error} />
      <div className="actions">
        <Button type="submit" variant="primary" icon={Plus} busy={busy}>
          Add city
        </Button>
      </div>
    </form>
  )
}

function AddProperty({
  cities,
  onClose,
  onAdded,
}: {
  cities: City[]
  onClose: () => void
  onAdded: () => void
}) {
  const [name, setName] = useState('')
  const [cityId, setCityId] = useState('')
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <Dialog title="Add a property" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api('POST', '/properties', { name, city_id: cityId })
            toast(`${name} added.`)
            onAdded()
            onClose()
          })
        }}
      >
        <TextField label="Property name" value={name} onChange={setName} maxLength={120} required />
        <SelectField
          label="Located in"
          value={cityId}
          onChange={setCityId}
          required
          options={[
            ['', 'Choose a city'],
            ...cities.map((c) => [c.id, `${c.name}, ${c.state}`] as const),
          ]}
        />
        <ErrorNote text={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Add property
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
