import { useState } from 'react'
import { DoorOpen, SearchX } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import type { Property, Unit } from '../../lib/client'
import { propertyHref, unitHref } from '../../lib/router'
import { SearchField, SelectField } from '../../ui/Field'
import { EmptyState } from '../../ui/Layout'
import { Table, type Column } from '../../ui/Table'
import { KIND_LABEL, options, rupees, STATUS_LABEL } from './format'
import { StatusBadge } from './StatusBadge'

const INACTIVE = 'inactive'

/** Search, filters and list. With `properties` it also shows and filters by property. */
export function UnitsTable({
  units,
  properties,
  initialStatus = '',
}: {
  units: Unit[]
  properties?: Property[]
  initialStatus?: string
}) {
  const { can } = useWorkspace()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState(initialStatus)
  const [kind, setKind] = useState('')
  const [propertyId, setPropertyId] = useState('')
  const property = (id: string) => properties?.find((p) => p.id === id)

  const needle = search.trim().toLowerCase()
  const shown = units.filter(
    (u) =>
      (!needle ||
        `${u.name} ${property(u.property_id)?.name ?? ''}`.toLowerCase().includes(needle)) &&
      (!status || (status === INACTIVE ? !u.is_active : u.is_active && u.status === status)) &&
      (!kind || u.kind === kind) &&
      (!propertyId || u.property_id === propertyId),
  )

  const columns: Column<Unit>[] = [
    {
      label: 'Unit',
      primary: true,
      render: (u) => <a href={unitHref(u.property_id, u.id)}>{u.name}</a>,
    },
    { label: 'Type', render: (u) => KIND_LABEL[u.kind] },
    ...(properties
      ? [
          {
            label: 'Property',
            render: (u: Unit) => (
              <a href={propertyHref(u.property_id)}>{property(u.property_id)?.name}</a>
            ),
          },
        ]
      : []),
    { label: 'Guests', render: (u) => u.capacity ?? '—' },
    { label: 'Status', render: (u) => <StatusBadge unit={u} /> },
    ...(can('qr.view')
      ? [
          {
            label: 'QR code',
            render: (u: Unit) => (
              <a href={unitHref(u.property_id, u.id)} aria-label={`View QR code for ${u.name}`}>
                View
              </a>
            ),
          },
        ]
      : []),
    {
      label: 'Price per night',
      align: 'right',
      render: (u) => (u.base_rate ? rupees(u.base_rate) : '—'),
    },
  ]

  if (units.length === 0) {
    return (
      <EmptyState icon={DoorOpen} title="No units yet">
        Units are the rooms, apartments and suites guests stay in.
      </EmptyState>
    )
  }
  return (
    <>
      {(units.length > 1 || status) && (
        <div className="filters pad">
          <SearchField label="Search units" value={search} onChange={setSearch} />
          {properties && properties.length > 1 && (
            <SelectField
              hideLabel
              label="Filter by property"
              value={propertyId}
              onChange={setPropertyId}
              options={[['', 'All properties'], ...properties.map((p) => [p.id, p.name] as const)]}
            />
          )}
          <SelectField
            hideLabel
            label="Filter by status"
            value={status}
            onChange={setStatus}
            options={[
              ['', 'All statuses'],
              ...options(STATUS_LABEL),
              ...(can('unit.view_inactive') ? [[INACTIVE, 'Inactive'] as const] : []),
            ]}
          />
          <SelectField
            hideLabel
            label="Filter by type"
            value={kind}
            onChange={setKind}
            options={[['', 'All types'], ...options(KIND_LABEL)]}
          />
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState icon={SearchX} title="No units match">
          Try a different search or filter.
        </EmptyState>
      ) : (
        <Table caption="Units" columns={columns} rows={shown} rowKey={(u) => u.id} />
      )}
    </>
  )
}
