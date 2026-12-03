import { useState } from 'react'
import { api, type Property, type UnitKind } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { SelectField, TextField } from '../../ui/Field'
import { ErrorNote } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { KIND_LABEL, options } from './format'

export function AddUnit({
  properties,
  onClose,
  onAdded,
}: {
  /** More than one lets the person choose. */
  properties: Property[]
  onClose: () => void
  onAdded: () => void
}) {
  const [propertyId, setPropertyId] = useState(properties.length === 1 ? properties[0].id : '')
  const [name, setName] = useState('')
  const [kind, setKind] = useState<UnitKind>('room')
  const [capacity, setCapacity] = useState('')
  const [rate, setRate] = useState('')
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <Dialog title="Add a unit" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await api('POST', `/properties/${propertyId}/units`, {
              name,
              kind,
              capacity: capacity.trim() ? Number(capacity) : null,
              base_rate: rate.trim() || null,
            })
            toast(`${name} added.`)
            onAdded()
            onClose()
          })
        }}
      >
        {properties.length > 1 && (
          <SelectField
            label="Property"
            value={propertyId}
            onChange={setPropertyId}
            required
            options={[['', 'Choose a property'], ...properties.map((p) => [p.id, p.name] as const)]}
          />
        )}
        <TextField
          label="Unit name or number"
          value={name}
          onChange={setName}
          maxLength={80}
          placeholder="101"
          required
        />
        <SelectField
          label="Type"
          value={kind}
          onChange={(v) => setKind(v as UnitKind)}
          options={options(KIND_LABEL)}
        />
        <div className="form-grid">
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
        </div>
        <ErrorNote text={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Add unit
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
