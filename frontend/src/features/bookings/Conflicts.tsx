import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useWorkspace } from '../../app/workspace'
import { api, type CalendarAlert, type Entry, type Unit } from '../../lib/client'
import { useAction } from '../../lib/hooks'
import { bookingHref } from '../../lib/router'
import { Button } from '../../ui/Button'
import { Card, ErrorNote } from '../../ui/Layout'
import { useToast } from '../../ui/toast'
import { entryTitle, showDates, SOURCE_LABEL } from './format'

/** A long list must not push the calendar off a phone screen. */
const FEW = 2

const sourceOf = (e: Entry) => SOURCE_LABEL[e.source ?? 'other']

function Name({ entry }: { entry: Entry }) {
  return entry.kind === 'booking' ? (
    <a href={bookingHref(entry.id)}>
      {entry.reference} ({entry.guest_name})
    </a>
  ) : (
    <>{entryTitle(entry)}</>
  )
}

function Explain({ alert: a }: { alert: CalendarAlert }) {
  const e = a.entry
  if (e.alert === 'overlap') {
    return (
      <>
        {sourceOf(e)} has {showDates(e)}, but those dates are already held
        {a.clashes.length > 0 && ' by '}
        {a.clashes.map((c, i) => (
          <span key={c.id}>
            {i > 0 && ', '}
            <Name entry={c} />
          </span>
        ))}
        . Move or cancel one of them.
      </>
    )
  }
  if (e.alert === 'removed_at_source') {
    return (
      <>
        <Name entry={e} /> is no longer in the {sourceOf(e)} calendar. If the guest cancelled,
        cancel the booking here too.
      </>
    )
  }
  return (
    <>
      {sourceOf(e)} changed the dates of <Name entry={e} />
      {a.external_start && a.external_end && (
        <> to {showDates({ start_date: a.external_start, end_date: a.external_end })}</>
      )}
      . Here it is still {showDates(e)}.
    </>
  )
}

/** Nothing at all when there are no open alerts. */
export function Conflicts({
  alerts,
  error,
  units,
  onChanged,
}: {
  alerts?: CalendarAlert[]
  error?: string
  units?: Unit[]
  onChanged: () => void
}) {
  const { can, properties } = useWorkspace()
  const action = useAction()
  const toast = useToast()
  const [all, setAll] = useState(false)
  if (error) return <ErrorNote text={`Could not check for double bookings: ${error}`} />
  if (!alerts?.length) return null
  return (
    <Card title="Needs attention" className="card-alert">
      <ErrorNote text={action.error} />
      <ul className="list">
        {(all ? alerts : alerts.slice(0, FEW)).map((a) => (
          <li key={a.entry.id} className="row row-wrap">
            <span className="alert-text">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>
                <strong className="block">
                  {a.entry.alert === 'overlap' ? 'Double booking' : 'Calendar change'} ·{' '}
                  {units?.find((u) => u.id === a.entry.unit_id)?.name},{' '}
                  {properties?.find((p) => p.id === a.entry.property_id)?.name}
                </strong>
                <Explain alert={a} />
              </span>
            </span>
            {can('booking.manage') && (
              <Button
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    await api('POST', `/conflicts/${a.entry.id}/dismiss`)
                    toast('Alert hidden.')
                    onChanged()
                  })
                }
              >
                Hide alert
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!all && alerts.length > FEW && (
        <div className="actions">
          <Button onClick={() => setAll(true)}>Show all {alerts.length}</Button>
        </div>
      )}
    </Card>
  )
}
