import { useId, useState, type ReactNode } from 'react'
import { api, type City, type Property } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { ConfirmButton, Dialog } from '../../ui/Dialog'
import { SelectField, TextField } from '../../ui/Field'
import { ErrorNote } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { changedFields, indianPhoneProblem } from './format'

export function DetailsForm({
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
  // What this form started from. Comparing with a refreshed property instead would send back old
  // values and undo someone else's change.
  const [base] = useState(property)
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
  const toast = useToast()
  const colorId = useId()
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }))
  const save = (body: object) =>
    run(async () => {
      if (Object.keys(body).length > 0) await api('PATCH', `/properties/${property.id}`, body)
      toast('Saved.')
      onSaved()
      onClose()
    })

  const { name, city_id, ...details } = form
  const changes = changedFields(
    {
      ...base,
      checkin_time: base.checkin_time?.slice(0, 5) ?? null,
      checkout_time: base.checkout_time?.slice(0, 5) ?? null,
    },
    canAdmin ? { name, city_id, ...details } : details,
  )
  const unsaved = Object.keys(changes).length > 0 ? ' Unsaved changes here will be lost.' : ''

  return (
    <Dialog title="Edit details" subtitle={base.name} variant="editor" onClose={onClose}>
      <form
        className="editor"
        onSubmit={(e) => {
          e.preventDefault()
          void save(changes)
        }}
      >
        <div className="editor-scroll">
          {canAdmin && (
            <Section title="Basic Information">
              <div className="form-grid">
                <TextField
                  label="Property name"
                  value={form.name}
                  onChange={set('name')}
                  maxLength={120}
                  required
                />
                <SelectField
                  label="Located in"
                  value={form.city_id}
                  onChange={set('city_id')}
                  required
                  options={cities.map((c) => [c.id, `${c.name}, ${c.state}`] as const)}
                />
              </div>
            </Section>
          )}
          <Section title="Location & Map">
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
          </Section>
          <Section title="Caretaker">
            <div className="form-grid">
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
                placeholder="98765 43210"
                // A number saved before this check existed must not block other edits.
                check={(v) => (v === (base.caretaker_phone ?? '') ? '' : indianPhoneProblem(v))}
              />
            </div>
          </Section>
          <Section title="Stay Details">
            <div className="form-grid">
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
            </div>
          </Section>
          <Section title="Guest Instructions">
            <TextField
              label="Check-in instructions"
              value={form.checkin_instructions}
              onChange={set('checkin_instructions')}
              maxLength={4000}
              long
            />
            <TextField
              label="House rules"
              hint="Kept in the activity log. Do not type passwords or guest details here."
              value={form.house_rules}
              onChange={set('house_rules')}
              maxLength={4000}
              long
            />
          </Section>
          <Section title="Branding">
            <div className="field">
              <label htmlFor={colorId}>Brand color</label>
              <div className="color-row">
                <input
                  id={colorId}
                  type="color"
                  value={form.accent_color || '#344f3d'}
                  onChange={(e) => set('accent_color')(e.target.value)}
                />
                <span className="secondary">{form.accent_color || 'Not set'}</span>
              </div>
            </div>
          </Section>
          {canAdmin && (
            <div className={`zone ${property.is_active ? 'zone-danger' : ''}`}>
              <div>
                <h3>{property.is_active ? 'Danger zone' : 'Inactive property'}</h3>
                <p className="secondary">
                  {property.is_active
                    ? 'Hide this property from staff. Nothing is deleted.'
                    : 'Make this property visible to its staff again.'}
                </p>
              </div>
              <ConfirmButton
                label={property.is_active ? 'Deactivate property' : 'Activate property'}
                danger={property.is_active}
                title={
                  property.is_active ? `Deactivate ${property.name}?` : `Activate ${property.name}?`
                }
                body={
                  (property.is_active
                    ? 'Staff will no longer see it. Nothing is deleted, and you can activate it again.'
                    : 'It will be visible to its staff again.') + unsaved
                }
                confirmLabel={property.is_active ? 'Deactivate' : 'Activate'}
                disabled={busy}
                onConfirm={() => void save({ is_active: !property.is_active })}
              />
            </div>
          )}
        </div>
        <div className="editor-foot">
          <ErrorNote text={error} />
          <div className="editor-buttons">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" busy={busy}>
              Save details
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <div className="section" role="group" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {children}
    </div>
  )
}
