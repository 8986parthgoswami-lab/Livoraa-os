import type { Unit } from '../../lib/client'
import { Badge } from '../../ui/Layout'
import { STATUS_LABEL, STATUS_TONE } from './format'

export function StatusBadge({ unit }: { unit: Unit }) {
  return unit.is_active ? (
    <Badge tone={STATUS_TONE[unit.status]}>{STATUS_LABEL[unit.status]}</Badge>
  ) : (
    <Badge>Inactive</Badge>
  )
}
