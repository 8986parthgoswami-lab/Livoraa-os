import { useCallback, useEffect, useState } from 'react'
import { fetchSystemHealth, type CheckState, type SystemHealth } from '../../lib/api'

const LABEL: Record<CheckState, string> = {
  ok: 'Healthy',
  unavailable: 'Unavailable',
  unreachable: 'Not reachable',
}

function StatusRow({ name, state }: { name: string; state: CheckState | 'checking' }) {
  const text = state === 'checking' ? 'Checking…' : LABEL[state]
  return (
    <li className="row">
      <span>{name}</span>
      <span
        className={`badge badge-${state === 'ok' ? 'success' : state === 'checking' ? 'neutral' : 'danger'}`}
        data-testid={`status-${name.toLowerCase()}`}
      >
        {text}
      </span>
    </li>
  )
}

export function SystemStatus() {
  const [health, setHealth] = useState<SystemHealth | null>(null)
  const [checking, setChecking] = useState(true)

  // Initial check on mount; state is only set after the request resolves.
  useEffect(() => {
    let cancelled = false
    void fetchSystemHealth().then((result) => {
      if (cancelled) return
      setHealth(result)
      setChecking(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const run = useCallback(async () => {
    setChecking(true)
    setHealth(await fetchSystemHealth())
    setChecking(false)
  }, [])

  return (
    <section className="card" aria-labelledby="status-heading" aria-busy={checking}>
      <h2 id="status-heading">System status</h2>
      <p className="hint">Local development health checks for the API and database.</p>
      <ul className="list" aria-live="polite">
        <StatusRow name="API" state={checking || !health ? 'checking' : health.api} />
        <StatusRow name="Database" state={checking || !health ? 'checking' : health.database} />
      </ul>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => void run()}
        disabled={checking}
      >
        Check again
      </button>
    </section>
  )
}
