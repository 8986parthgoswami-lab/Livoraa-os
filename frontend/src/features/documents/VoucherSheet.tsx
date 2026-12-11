import { useEffect, useState } from 'react'
import { Download, ExternalLink, RotateCw, Share2 } from 'lucide-react'
import { errorText, getFile, type Entry } from '../../lib/client'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { ErrorNote, Skeleton } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { canShareFile, canShowPdf, saveFile, shareFile } from './share'

type Booking = Pick<Entry, 'id' | 'reference' | 'guest_name'>

/**
 * The booking voucher: a preview of the real PDF with Download and Share. The PDF is made by the
 * server from the booking's current details each time this opens, so it is never out of date.
 */
export function VoucherSheet({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const [state, setState] = useState<{ file?: File; url?: string; error?: string }>({})
  const [attempt, setAttempt] = useState(0)
  const toast = useToast()

  useEffect(() => {
    let cancelled = false
    let url: string | undefined
    getFile(`/bookings/${encodeURIComponent(booking.id)}/voucher.pdf`).then(
      (file) => {
        if (cancelled) return
        url = URL.createObjectURL(file)
        setState({ file, url })
      },
      (error: unknown) => !cancelled && setState({ error: errorText(error) }),
    )
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [booking.id, attempt])

  const { file, url, error } = state
  const title = `Booking voucher ${booking.reference ?? ''}`.trim()
  return (
    <Dialog
      title="Booking voucher"
      subtitle={[booking.reference, booking.guest_name].filter(Boolean).join(' · ')}
      variant="editor"
      onClose={onClose}
    >
      <div className="editor">
        <div className="editor-scroll voucher-body">
          {error ? (
            <div className="voucher-problem">
              <ErrorNote text={error} />
              <Button
                icon={RotateCw}
                onClick={() => {
                  setState({})
                  setAttempt((n) => n + 1)
                }}
              >
                Try again
              </Button>
            </div>
          ) : !file || !url ? (
            <Skeleton rows={6} label="Preparing the voucher…" />
          ) : canShowPdf() ? (
            <iframe className="voucher-preview" src={url} title={`${title} preview`} />
          ) : (
            <p className="secondary voucher-problem">
              This browser cannot show a PDF inside the app. Use <strong>Open PDF</strong> to see
              it, or share or download it below.
            </p>
          )}
        </div>
        {file && url && (
          <div className="editor-foot voucher-foot">
            <Button icon={Download} onClick={() => saveFile(file)}>
              Download PDF
            </Button>
            {canShareFile(file) ? (
              <Button
                variant="primary"
                icon={Share2}
                onClick={() =>
                  void shareFile(file, title).then((result) => {
                    if (result === 'saved') {
                      toast('Sharing did not open here, so the PDF was downloaded instead.')
                    }
                  })
                }
              >
                Share
              </Button>
            ) : (
              // No share sheet (plain HTTP, most computers): the browser's own PDF viewer has
              // share and print buttons.
              <a className="btn btn-primary" href={url} target="_blank" rel="noopener">
                <ExternalLink size={16} aria-hidden="true" />
                Open PDF
              </a>
            )}
          </div>
        )}
      </div>
    </Dialog>
  )
}
