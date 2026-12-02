import { useState } from 'react'
import { api, type AuditEntry } from '../../lib/client'
import { ROLE_LABEL } from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { changesIn } from './describe'

const PAGE = 50

const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.logout': 'Signed out',
  'auth.login_failed': 'Failed sign-in attempt',
  'auth.password_changed': 'Changed their password',
  'business.created': 'Business created',
  'city.created': 'Added a city',
  'city.updated': 'Updated a city',
  'property.created': 'Added a property',
  'property.updated': 'Updated a property',
  'unit.created': 'Added a unit',
  'unit.updated': 'Updated a unit',
  'unit.status_changed': 'Changed a unit’s status',
  'unit.qr_replaced': 'Replaced a QR code',
  'photo.added': 'Added a photo or logo',
  'photo.deleted': 'Deleted a photo',
  'team.member_added': 'Added a team member',
  'team.member_updated': 'Updated a team member',
  'team.password_reset': 'Reset a team member’s password',
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

export function Activity() {
  const first = useLoad<AuditEntry[]>(`/audit?limit=${PAGE}`)
  const [older, setOlder] = useState<AuditEntry[]>([])
  const [finished, setFinished] = useState(false)
  const { busy, error, run } = useAction()
  const rows = [...(first.data ?? []), ...older]
  const last = rows.at(-1)

  return (
    <section className="card" aria-labelledby="activity-heading">
      <h2 id="activity-heading">Activity</h2>
      {(first.error ?? error) && (
        <p role="alert" className="error">
          {first.error ?? error}
        </p>
      )}
      {!first.data && !first.error && <p className="muted">Loading…</p>}
      <ul className="list">
        {rows.map((r) => (
          <li key={r.id} className="item">
            <strong>{ACTION_LABEL[r.action] ?? r.action}</strong>
            {r.subject && r.subject !== r.actor_name && <span className="block">{r.subject}</span>}
            <ul className="changes">
              {changesIn(r).map((c) => (
                <li key={c.label}>
                  <span className="muted">{c.label}: </span>
                  {c.after === undefined ? (
                    'changed (value not recorded)'
                  ) : (
                    <>
                      {c.before !== undefined && (
                        <>
                          <del>
                            <span className="visually-hidden">old </span>
                            {c.before}
                          </del>
                          <span aria-hidden="true"> → </span>
                          <span className="visually-hidden">new </span>
                        </>
                      )}
                      <strong>{c.after}</strong>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <span className="muted block">
              {r.actor_name ?? 'System'}
              {r.actor_role && ` (${ROLE_LABEL[r.actor_role]})`} · {formatTime(r.created_at)}
            </span>
          </li>
        ))}
      </ul>
      {last && !finished && rows.length % PAGE === 0 && (
        <button
          type="button"
          className="button-quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const page = await api<AuditEntry[]>(
                'GET',
                `/audit?limit=${PAGE}&before_id=${last.id}`,
              )
              setOlder((o) => [...o, ...page])
              setFinished(page.length < PAGE)
            })
          }
        >
          Show older
        </button>
      )}
    </section>
  )
}
