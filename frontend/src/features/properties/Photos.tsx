import { ImageIcon, ImagePlus } from 'lucide-react'
import { api, upload, type Photo } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { ConfirmButton } from '../../ui/Dialog'
import { Card, EmptyState, ErrorNote } from '../../ui/Layout'
import { useToast } from '../../ui/toast'

function UploadButton({
  label,
  busy,
  onFile,
}: {
  label: string
  busy: boolean
  onFile: (file: File) => void
}) {
  return (
    <label className={`btn btn-secondary upload${busy ? ' upload-busy' : ''}`}>
      <ImagePlus size={16} aria-hidden="true" />
      {busy ? 'Saving…' : label}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="visually-hidden"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    </label>
  )
}

export function Photos({
  propertyId,
  unitId,
  photos,
  canEdit,
  onChanged,
}: {
  propertyId: string
  unitId?: string
  photos: Photo[]
  canEdit: boolean
  onChanged: () => void
}) {
  const base = `/properties/${propertyId}/photos`
  const { busy, error, run } = useAction()
  const toast = useToast()
  const shown = photos.filter((p) => p.purpose === 'photo' && p.unit_id === (unitId ?? null))

  return (
    <Card
      title="Photos"
      action={
        canEdit && (
          <UploadButton
            label="Add a photo"
            busy={busy}
            onFile={(file) =>
              void run(async () => {
                await upload(`${base}${unitId ? `?unit_id=${unitId}` : ''}`, file)
                toast('Photo added.')
                onChanged()
              })
            }
          />
        )
      }
    >
      <ErrorNote text={error} />
      {shown.length === 0 ? (
        <EmptyState icon={ImageIcon} title="No photos yet" compact>
          {canEdit && 'JPEG, PNG or WebP, up to 8 MB each.'}
        </EmptyState>
      ) : (
        <ul className="photo-grid">
          {shown.map((p, i) => (
            <li key={p.id}>
              <img src={`/api${base}/${p.id}`} alt={`Photo ${i + 1}`} loading="lazy" />
              {canEdit && (
                <ConfirmButton
                  label={`Delete photo ${i + 1}`}
                  title={`Delete photo ${i + 1}?`}
                  body="The photo will be removed. This cannot be undone."
                  confirmLabel="Delete photo"
                  danger
                  disabled={busy}
                  onConfirm={() =>
                    void run(async () => {
                      await api('DELETE', `${base}/${p.id}`)
                      toast('Photo deleted.')
                      onChanged()
                    })
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function Logo({
  propertyId,
  photos,
  canEdit,
  onChanged,
}: {
  propertyId: string
  photos: Photo[]
  canEdit: boolean
  onChanged: () => void
}) {
  const base = `/properties/${propertyId}/photos`
  const { busy, error, run } = useAction()
  const toast = useToast()
  const logo = photos.find((p) => p.purpose === 'logo')
  if (!logo && !canEdit) return null
  return (
    <Card title="Logo">
      {logo ? (
        <img className="logo" src={`/api${base}/${logo.id}`} alt="Property logo" />
      ) : (
        <p className="secondary">No logo yet.</p>
      )}
      <ErrorNote text={error} />
      {canEdit && (
        <div className="actions">
          <UploadButton
            label={logo ? 'Replace logo' : 'Add a logo'}
            busy={busy}
            onFile={(file) =>
              void run(async () => {
                await upload(`${base}?purpose=logo`, file)
                toast('Logo saved.')
                onChanged()
              })
            }
          />
        </div>
      )}
    </Card>
  )
}
