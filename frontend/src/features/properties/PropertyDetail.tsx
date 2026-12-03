import { useEffect, useState } from 'react'
import { ExternalLink, Pencil, Plus, SearchX } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import type { Photo, Property, Unit } from '../../lib/client'
import { useLoad } from '../../lib/hooks'
import { propertyHref } from '../../lib/router'
import { Button } from '../../ui/Button'
import { Badge, Card, EmptyState, ErrorNote, Fact, PageHeader, Skeleton } from '../../ui/Layout'
import { AddUnit } from './AddUnit'
import { DetailsForm } from './DetailsForm'
import { Logo, Photos } from './Photos'
import { UnitDetail } from './UnitDetail'
import { UnitsTable } from './UnitsTable'

export function PropertyDetail({
  property,
  unitId,
  onUnitName,
}: {
  property: Property
  unitId?: string
  /** Tells the breadcrumb which unit is open. */
  onUnitName: (name: string) => void
}) {
  const { can, cities, reloadProperties } = useWorkspace()
  const path = `/properties/${property.id}`
  const units = useLoad<Unit[]>(`${path}/units`)
  const photos = useLoad<Photo[]>(`${path}/photos`)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)

  const unit = units.data?.find((u) => u.id === unitId)
  const unitName = unit?.name ?? ''
  useEffect(() => onUnitName(unitName), [unitName, onUnitName])

  if (unitId) {
    if (unit) {
      return (
        <>
          <UnitDetail
            key={unit.id}
            unit={unit}
            propertyName={property.name}
            photos={photos.data ?? []}
            onSaved={units.reload}
            onPhotosChanged={photos.reload}
          />
          <ErrorNote text={photos.error} />
        </>
      )
    }
    return (
      <Card>
        <ErrorNote text={units.error} />
        {!units.data && !units.error && <Skeleton />}
        {units.data && (
          <EmptyState
            icon={SearchX}
            title="This unit is not available"
            action={
              <a className="btn btn-secondary" href={propertyHref(property.id)}>
                Back to {property.name}
              </a>
            }
          >
            It may have been deactivated, or you may not have access to it.
          </EmptyState>
        )}
      </Card>
    )
  }

  const city = cities?.find((c) => c.id === property.city_id)
  const time = (t: string | null) => t?.slice(0, 5)
  const cover = photos.data?.find((p) => p.purpose === 'photo' && p.unit_id === null)
  const canAdd = can('property.admin')
  const hasStay =
    property.checkin_time ??
    property.checkout_time ??
    property.checkin_instructions ??
    property.house_rules
  return (
    <>
      <PageHeader
        title={property.name}
        subtitle={city && `${city.name}, ${city.state}`}
        badge={property.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
      >
        {can('property.edit') && (
          <Button icon={Pencil} onClick={() => setEditing(true)}>
            Edit details
          </Button>
        )}
        {canAdd && (
          <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
            Add unit
          </Button>
        )}
      </PageHeader>
      {cover && (
        <div className="cover cover-wide">
          <img src={`/api${path}/photos/${cover.id}`} alt="" />
        </div>
      )}
      <div className="split">
        <div className="stack">
          <Card title="Units" flush>
            <ErrorNote text={units.error} />
            {!units.data && !units.error && <Skeleton />}
            {units.data && <UnitsTable units={units.data} />}
          </Card>
          <ErrorNote text={photos.error} />
          {photos.data && (
            <Photos
              propertyId={property.id}
              photos={photos.data}
              canEdit={can('property.edit')}
              onChanged={photos.reload}
            />
          )}
        </div>
        <div className="stack">
          <Card title="Location">
            {property.address || property.map_link ? (
              <dl className="facts">
                <Fact label="Address">{property.address}</Fact>
                <Fact label="Map">
                  {property.map_link && (
                    <a href={property.map_link} target="_blank" rel="noopener noreferrer">
                      Open map <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  )}
                </Fact>
              </dl>
            ) : (
              <p className="secondary">No address yet.</p>
            )}
          </Card>
          <Card title="Stay">
            {hasStay ? (
              <dl className="facts">
                <Fact label="Check-in from">{time(property.checkin_time)}</Fact>
                <Fact label="Check-out by">{time(property.checkout_time)}</Fact>
                <Fact label="Check-in instructions">{property.checkin_instructions}</Fact>
                <Fact label="House rules">{property.house_rules}</Fact>
              </dl>
            ) : (
              <p className="secondary">No check-in times or house rules yet.</p>
            )}
          </Card>
          <Card title="Caretaker">
            {property.caretaker_name || property.caretaker_phone ? (
              <dl className="facts">
                <Fact label="Name">{property.caretaker_name}</Fact>
                <Fact label="Phone">
                  {property.caretaker_phone && (
                    <a href={`tel:${property.caretaker_phone}`}>{property.caretaker_phone}</a>
                  )}
                </Fact>
              </dl>
            ) : (
              <p className="secondary">No caretaker yet.</p>
            )}
          </Card>
          {photos.data && (
            <Logo
              propertyId={property.id}
              photos={photos.data}
              canEdit={can('property.edit')}
              onChanged={photos.reload}
            />
          )}
        </div>
      </div>
      {editing && (
        <DetailsForm
          property={property}
          cities={cities ?? []}
          canAdmin={canAdd}
          onClose={() => setEditing(false)}
          onSaved={reloadProperties}
        />
      )}
      {adding && (
        <AddUnit properties={[property]} onClose={() => setAdding(false)} onAdded={units.reload} />
      )}
    </>
  )
}
