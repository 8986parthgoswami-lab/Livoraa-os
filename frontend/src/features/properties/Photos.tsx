import { useState } from 'react'
import { api, upload, type Photo } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { ErrorNote } from './shared'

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
    <label className={`button-quiet upload${busy ? ' upload-busy' : ''}`}>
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
  const [confirming, setConfirming] = useState<string | null>(null)
  const shown = photos.filter((p) => p.purpose === 'photo' && p.unit_id === (unitId ?? null))

  return (
    <section className="card" aria-labelledby="photos-heading">
      <h2 id="photos-heading">Photos</h2>
      {shown.length === 0 && <p className="muted">No photos yet.</p>}
      <ul className="photo-grid">
        {shown.map((p, i) => (
          <li key={p.id} className="stack">
            <img src={`/api${base}/${p.id}`} alt={`Photo ${i + 1}`} loading="lazy" />
            {canEdit && (
              <button
                type="button"
                className="button-quiet"
                disabled={busy}
                onClick={() => {
                  if (confirming !== p.id) return setConfirming(p.id)
                  void run(async () => {
                    await api('DELETE', `${base}/${p.id}`)
                    setConfirming(null)
                    onChanged()
                  })
                }}
              >
                {confirming === p.id ? 'Tap again to delete' : `Delete photo ${i + 1}`}
              </button>
            )}
          </li>
        ))}
      </ul>
      <ErrorNote text={error} />
      {canEdit && (
        <UploadButton
          label="Add a photo"
          busy={busy}
          onFile={(file) =>
            void run(async () => {
              await upload(`${base}${unitId ? `?unit_id=${unitId}` : ''}`, file)
              onChanged()
            })
          }
        />
      )}
    </section>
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
  const logo = photos.find((p) => p.purpose === 'logo')
  if (!logo && !canEdit) return null
  return (
    <section className="card" aria-labelledby="logo-heading">
      <h2 id="logo-heading">Logo</h2>
      {logo ? (
        <img className="logo" src={`/api${base}/${logo.id}`} alt="Property logo" />
      ) : (
        <p className="muted">No logo yet.</p>
      )}
      <ErrorNote text={error} />
      {canEdit && (
        <UploadButton
          label={logo ? 'Replace logo' : 'Add a logo'}
          busy={busy}
          onFile={(file) =>
            void run(async () => {
              await upload(`${base}?purpose=logo`, file)
              onChanged()
            })
          }
        />
      )}
    </section>
  )
}
