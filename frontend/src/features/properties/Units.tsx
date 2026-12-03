import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { useUnits } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { Card, ErrorNote, PageHeader, Skeleton } from '../../ui/Layout'
import { AddUnit } from './AddUnit'
import { UnitsTable } from './UnitsTable'

/** Every unit in every property this person can open. */
export function Units({ status }: { status: string }) {
  const { can, properties, error } = useWorkspace()
  const units = useUnits(properties?.map((p) => p.id))
  const [adding, setAdding] = useState(false)
  const problem = error ?? units.error
  return (
    <>
      <PageHeader title="Units" subtitle="Every room, apartment and suite in one place.">
        {can('property.admin') && !!properties?.length && (
          <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
            Add unit
          </Button>
        )}
      </PageHeader>
      <Card flush>
        {problem ? (
          <ErrorNote text={problem} />
        ) : units.data ? (
          <UnitsTable units={units.data} properties={properties} initialStatus={status} />
        ) : (
          <Skeleton rows={5} />
        )}
      </Card>
      {adding && properties && (
        <AddUnit properties={properties} onClose={() => setAdding(false)} onAdded={units.reload} />
      )}
    </>
  )
}
