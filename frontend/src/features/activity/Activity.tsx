import { useState } from 'react'
import { ChevronDown, History, SearchX } from 'lucide-react'
import { api, ROLE_LABEL, type AuditEntry } from '../../lib/client'
import { useAction, useLoad } from '../../lib/hooks'
import { Button } from '../../ui/Button'
import { SearchField, SelectField, TextField } from '../../ui/Field'
import { Avatar, Card, EmptyState, ErrorNote, PageHeader, Skeleton } from '../../ui/Layout'
import { actionLabel, changesIn, formatTime, type Change } from './describe'

const PAGE = 50
const SYSTEM = 'System'

const who = (r: AuditEntry) => r.actor_name ?? SYSTEM
const unique = (values: string[]) => [...new Set(values)].sort()
/** The calendar day where the reader is, as "2026-12-03". */
const day = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function Activity() {
  const first = useLoad<AuditEntry[]>(`/audit?limit=${PAGE}`)
  const [older, setOlder] = useState<AuditEntry[]>([])
  const [finished, setFinished] = useState(false)
  const { busy, error, run } = useAction()
  const [search, setSearch] = useState('')
  const [person, setPerson] = useState('')
  const [action, setAction] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const rows = [...(first.data ?? []), ...older]
  const last = rows.at(-1)
  const more = last && !finished && rows.length % PAGE === 0
  const needle = search.trim().toLowerCase()
  const filtering = Boolean(needle || person || action || from || to)
  const shown = rows.filter((r) => {
    const changes = changesIn(r)
    const text = [
      actionLabel(r.action),
      r.subject,
      who(r),
      ...changes.flatMap((c) => [c.label, c.before, c.after]),
    ]
    return (
      (!needle || text.join(' ').toLowerCase().includes(needle)) &&
      (!person || who(r) === person) &&
      (!action || r.action === action) &&
      (!from || day(r.created_at) >= from) &&
      (!to || day(r.created_at) <= to)
    )
  })

  return (
    <>
      <PageHeader title="Activity" subtitle="Who changed what, and when." />
      <div className="filters">
        <SearchField label="Search activity" value={search} onChange={setSearch} />
        <SelectField
          hideLabel
          label="Filter by person"
          value={person}
          onChange={setPerson}
          options={[['', 'Everyone'], ...unique(rows.map(who)).map((n) => [n, n] as const)]}
        />
        <SelectField
          hideLabel
          label="Filter by action"
          value={action}
          onChange={setAction}
          options={[
            ['', 'All actions'],
            ...unique(rows.map((r) => r.action)).map((a) => [a, actionLabel(a)] as const),
          ]}
        />
        <TextField label="From date" type="date" value={from} onChange={setFrom} />
        <TextField label="To date" type="date" value={to} onChange={setTo} />
      </div>
      <ErrorNote text={first.error ?? error} />
      <Card flush>
        {!first.data && !first.error && <Skeleton rows={6} />}
        {first.data && rows.length === 0 && (
          <EmptyState icon={History} title="No activity yet">
            Changes will be listed here as they happen.
          </EmptyState>
        )}
        {rows.length > 0 && shown.length === 0 && (
          <EmptyState icon={SearchX} title="Nothing matches">
            {more
              ? 'No match in the entries loaded so far. Show older entries to look further back.'
              : 'Try a different search or filter.'}
          </EmptyState>
        )}
        <ul className="timeline">
          {shown.map((r) => (
            <li key={r.id}>
              <Entry entry={r} />
            </li>
          ))}
        </ul>
      </Card>
      {rows.length > 0 && (
        <div className="row">
          <p className="hint">
            {filtering
              ? `${shown.length} of ${rows.length} loaded entries match.`
              : `${rows.length} entries loaded.`}
          </p>
          {more && (
            <Button
              busy={busy}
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
            </Button>
          )}
        </div>
      )}
    </>
  )
}

function Entry({ entry: r }: { entry: AuditEntry }) {
  const changes = changesIn(r)
  const main = (
    <>
      <Avatar name={who(r)} />
      <span className="entry-text">
        <span className="block">
          {actionLabel(r.action)}
          {r.subject && r.subject !== r.actor_name && (
            <>
              {' · '}
              <strong>{r.subject}</strong>
            </>
          )}
        </span>
        <span className="hint">
          {who(r)}
          {r.actor_role && ` (${ROLE_LABEL[r.actor_role]})`} · {formatTime(r.created_at)}
        </span>
      </span>
    </>
  )
  if (changes.length === 0) return <div className="entry entry-main">{main}</div>
  return (
    <details className="entry">
      <summary>
        <span className="entry-main">
          {main}
          <ChevronDown className="chevron" size={18} aria-hidden="true" />
        </span>
      </summary>
      <ul className="changes">
        {changes.map((c) => (
          <li key={c.label}>
            <span className="secondary">{c.label}: </span>
            <Values change={c} />
          </li>
        ))}
      </ul>
    </details>
  )
}

function Values({ change: c }: { change: Change }) {
  if (c.after === undefined) return 'changed (value not recorded)'
  return (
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
  )
}
