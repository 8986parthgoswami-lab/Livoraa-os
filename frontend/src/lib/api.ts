// Minimal typed client for the health endpoints. Business API clients arrive from Milestone 1.

export type CheckState = 'ok' | 'unavailable' | 'unreachable'

export interface SystemHealth {
  api: CheckState
  database: CheckState
}

const TIMEOUT_MS = 5000

async function getJson(path: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(path, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  return { status: res.status, body }
}

function field(body: unknown, key: string): unknown {
  return typeof body === 'object' && body !== null
    ? (body as Record<string, unknown>)[key]
    : undefined
}

export async function fetchSystemHealth(): Promise<SystemHealth> {
  let api: CheckState = 'unreachable'
  try {
    const live = await getJson('/api/health')
    api = live.status === 200 && field(live.body, 'status') === 'ok' ? 'ok' : 'unavailable'
  } catch {
    return { api: 'unreachable', database: 'unreachable' }
  }
  if (api !== 'ok') return { api, database: 'unreachable' }

  try {
    const ready = await getJson('/api/health/ready')
    const database: CheckState =
      ready.status === 200 && field(ready.body, 'database') === 'ok' ? 'ok' : 'unavailable'
    return { api, database }
  } catch {
    return { api, database: 'unreachable' }
  }
}
