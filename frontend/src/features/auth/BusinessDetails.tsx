import { useState } from 'react'
import { api, type Business } from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { TextField } from '../../ui/Field'
import { Card, ErrorNote, Skeleton } from '../../ui/Layout'
import { useToast } from '../../ui/toast'

type Field = Exclude<keyof Business, 'name'>

const FIELDS: { key: Field; label: string; type?: 'tel' | 'email'; max: number; hint?: string }[] =
  [
    { key: 'contact_phone', label: 'Phone', type: 'tel', max: 20 },
    { key: 'contact_email', label: 'Email', type: 'email', max: 254 },
    { key: 'website', label: 'Website', max: 200, hint: 'For example www.example.com' },
    { key: 'instagram', label: 'Instagram', max: 31, hint: 'Your handle, with or without @' },
    { key: 'tagline', label: 'Tagline', max: 80, hint: 'Printed under your name' },
    {
      key: 'locations_line',
      label: 'Locations line',
      max: 120,
      hint: 'Printed at the bottom, for example the cities you are in',
    },
  ]

/** The owner's brand and contact details, printed on every booking voucher. */
export function BusinessDetails() {
  const business = useLoad<Business>('/business')
  return (
    <Card
      title="Business details"
      subtitle="Printed on booking vouchers. Leave a field empty to leave it off the voucher."
    >
      <ErrorNote text={business.error} />
      {business.data ? (
        <DetailsForm business={business.data} onSaved={business.reload} />
      ) : (
        !business.error && <Skeleton rows={4} />
      )}
    </Card>
  )
}

function DetailsForm({ business, onSaved }: { business: Business; onSaved: () => void }) {
  const [values, setValues] = useState<Record<Field, string>>(
    () =>
      Object.fromEntries(FIELDS.map((f) => [f.key, business[f.key] ?? ''])) as Record<
        Field,
        string
      >,
  )
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault()
        void run(async () => {
          const body = Object.fromEntries(
            FIELDS.map((f) => [f.key, values[f.key].trim() || null]),
          ) as Record<Field, string | null>
          await api('PATCH', '/business', body)
          toast('Business details saved.')
          onSaved()
        })
      }}
    >
      <p className="secondary">
        Business name: <strong>{business.name}</strong>
      </p>
      {FIELDS.map((f) => (
        <TextField
          key={f.key}
          label={f.label}
          type={f.type}
          value={values[f.key]}
          maxLength={f.max}
          hint={f.hint}
          onChange={(v) => setValues((old) => ({ ...old, [f.key]: v }))}
        />
      ))}
      <ErrorNote text={error} />
      <div className="actions">
        <Button type="submit" variant="primary" busy={busy}>
          Save details
        </Button>
      </div>
    </form>
  )
}
