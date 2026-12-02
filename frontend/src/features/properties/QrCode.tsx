import { useState } from 'react'
import { api, type Qr } from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { ErrorNote } from './shared'

export function QrCode({
  path,
  propertyName,
  unitName,
  canReplace,
}: {
  path: string
  propertyName: string
  unitName: string
  canReplace: boolean
}) {
  const qr = useLoad<Qr>(`${path}/qr`)
  const { busy, error, run } = useAction()
  const [confirming, setConfirming] = useState(false)

  return (
    <section className="card qr-card" aria-labelledby="qr-heading">
      <h2 id="qr-heading">QR code</h2>
      <ErrorNote text={qr.error ?? error} />
      {qr.data && (
        <>
          <div className="qr-sheet">
            <p className="qr-title">{propertyName}</p>
            <img
              className="qr"
              src={`data:image/svg+xml,${encodeURIComponent(qr.data.svg)}`}
              alt={`QR code for unit ${unitName}`}
            />
            <p>{unitName}</p>
          </div>
          <p className="muted">The guest page behind this code is not available yet.</p>
          {!qr.data.ready_to_print && (
            <p className="error">
              Do not print this for guests yet. It points to this computer, so it will not open on a
              guest’s phone.
            </p>
          )}
          <button type="button" className="button" onClick={() => window.print()}>
            Print
          </button>
        </>
      )}
      {canReplace && (
        <button
          type="button"
          className="button-quiet"
          disabled={busy}
          onClick={() => {
            if (!confirming) return setConfirming(true)
            void run(async () => {
              await api('POST', `${path}/qr/replace`)
              setConfirming(false)
              qr.reload()
            })
          }}
        >
          {confirming ? 'Tap again: printed codes will stop working' : 'Replace QR code'}
        </button>
      )}
    </section>
  )
}
