import { Printer, RefreshCw, TriangleAlert } from 'lucide-react'
import { api, type Qr } from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { ConfirmButton } from '../../ui/Dialog'
import { Card, ErrorNote, Skeleton } from '../../ui/Layout'
import { useToast } from '../../ui/toast'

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
  const toast = useToast()

  return (
    <Card title="QR code" subtitle="The guest page behind this code is not available yet.">
      <ErrorNote text={qr.error ?? error} />
      {!qr.data && !qr.error && <Skeleton />}
      {qr.data && (
        <>
          <div className="qr-sheet">
            <p>{propertyName}</p>
            <img
              className="qr"
              src={`data:image/svg+xml,${encodeURIComponent(qr.data.svg)}`}
              alt={`QR code for unit ${unitName}`}
            />
            <p>{unitName}</p>
          </div>
          {!qr.data.ready_to_print && (
            <p className="note note-error">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>
                Do not print this for guests yet. It points to this computer, so it will not open on
                a guest’s phone.
              </span>
            </p>
          )}
        </>
      )}
      <div className="actions">
        {qr.data && (
          <Button icon={Printer} onClick={() => window.print()}>
            Print
          </Button>
        )}
        {canReplace && (
          <ConfirmButton
            label="Replace QR code"
            icon={RefreshCw}
            title="Replace this QR code?"
            body="Codes already printed for this unit will stop working. This cannot be undone."
            confirmLabel="Replace code"
            danger
            disabled={busy}
            onConfirm={() =>
              void run(async () => {
                await api('POST', `${path}/qr/replace`)
                toast('QR code replaced.')
                qr.reload()
              })
            }
          />
        )}
      </div>
    </Card>
  )
}
