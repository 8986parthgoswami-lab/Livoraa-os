import { useState } from 'react'
import { Copy, Plus, RefreshCw, TriangleAlert } from 'lucide-react'
import { api, type BookingSource, type Feed, type UnitIcal } from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { ConfirmButton, Dialog } from '../../ui/Dialog'
import { SelectField, TextField } from '../../ui/Field'
import { Card, ErrorNote, Skeleton } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { formatTime } from '../activity/describe'
import { SOURCE_LABEL } from '../bookings/format'
import { count, options } from './format'

/** Two-way links between this unit and calendars on Airbnb, Booking.com and others. */
export function CalendarLinks({ path }: { path: string }) {
  const ical = useLoad<UnitIcal>(`${path}/ical`)
  const { busy, error, run } = useAction()
  const [adding, setAdding] = useState(false)
  const toast = useToast()
  const data = ical.data
  return (
    <Card title="Calendar links" subtitle="Keep dates in step with Airbnb and other sites.">
      <ErrorNote text={ical.error ?? error} />
      {!data && !ical.error && <Skeleton />}
      {data && (
        <>
          <h3>Calendars LIVORAA reads</h3>
          {data.feeds.length === 0 && <p className="secondary">None yet.</p>}
          <ul className="list">
            {data.feeds.map((f) => (
              <li key={f.id} className="stack-tight">
                <strong>{SOURCE_LABEL[f.source]}</strong>
                <span className="hint">
                  {f.host} ·{' '}
                  {f.last_success_at
                    ? `last read ${formatTime(f.last_success_at)}`
                    : 'not read yet'}
                </span>
                {f.last_error && (
                  <ErrorNote
                    text={`${f.last_error}${f.last_success_at ? ' The dates read before are kept.' : ''}`}
                  />
                )}
                <div className="actions">
                  <Button
                    icon={RefreshCw}
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const now = await api<Feed>('POST', `/ical/feeds/${f.id}/sync`)
                        if (!now.last_error) toast('Calendar read.')
                        ical.reload()
                      })
                    }
                  >
                    Read now
                  </Button>
                  <ConfirmButton
                    label="Remove"
                    danger
                    disabled={busy}
                    title={`Remove this ${SOURCE_LABEL[f.source]} calendar?`}
                    body="The dates it was holding become free here. Bookings with guest details stay."
                    confirmLabel="Remove calendar"
                    onConfirm={() =>
                      void run(async () => {
                        await api('POST', `/ical/feeds/${f.id}/remove`)
                        toast('Calendar removed.')
                        ical.reload()
                      })
                    }
                  />
                </div>
              </li>
            ))}
          </ul>
          <div className="actions">
            <Button icon={Plus} onClick={() => setAdding(true)}>
              Add calendar
            </Button>
          </div>
          {data.sync_minutes > 0 && data.feeds.length > 0 && (
            <p className="hint">
              Read again about every {count(data.sync_minutes, 'minute')}, while LIVORAA is running.
              A booking made on both sites in between can still clash; you then get an alert.
            </p>
          )}
          <h3>Calendar LIVORAA shares</h3>
          <p className="hint">
            Paste this link into the other site. It shows dates only, never guest details.
          </p>
          {!data.reachable && (
            <p className="note note-error">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>
                This will not work yet. The link points to this computer, so other sites cannot open
                it until LIVORAA is online.
              </span>
            </p>
          )}
          <p className="link-text">{data.export_url}</p>
          <div className="actions">
            <Button
              icon={Copy}
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(data.export_url)
                  toast('Link copied.')
                })
              }
            >
              Copy link
            </Button>
            <ConfirmButton
              label="Replace link"
              danger
              disabled={busy}
              title="Replace this link?"
              body="Sites that use the old link stop getting your dates until you paste in the new one."
              confirmLabel="Replace link"
              onConfirm={() =>
                void run(async () => {
                  await api('POST', `${path}/ical/replace`)
                  toast('Link replaced.')
                  ical.reload()
                })
              }
            />
          </div>
        </>
      )}
      {adding && (
        <AddFeed
          path={path}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false)
            ical.reload()
          }}
        />
      )}
    </Card>
  )
}

function AddFeed({
  path,
  onClose,
  onAdded,
}: {
  path: string
  onClose: () => void
  onAdded: () => void
}) {
  const [source, setSource] = useState<string>('airbnb')
  const [url, setUrl] = useState('')
  const { busy, error, run } = useAction()
  const toast = useToast()
  return (
    <Dialog title="Add calendar" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            const feed = await api<Feed>('POST', `${path}/ical/feeds`, { source, url: url.trim() })
            toast(feed.last_error ? 'Calendar added, but not read yet.' : 'Calendar added.')
            onAdded()
          })
        }}
      >
        <SelectField
          label="Site"
          value={source}
          onChange={(v) => setSource(v as BookingSource)}
          options={options(SOURCE_LABEL)}
        />
        <TextField
          label="iCal link"
          type="url"
          value={url}
          onChange={setUrl}
          placeholder="https://"
          maxLength={1000}
          required
          hint="On the other site, look for “Export calendar”. Treat this link like a password."
          check={(v) =>
            v === '' || v.trim().startsWith('https://') ? '' : 'The link must start with https://'
          }
        />
        <ErrorNote text={error} />
        <div className="dialog-foot">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" busy={busy}>
            Add calendar
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
