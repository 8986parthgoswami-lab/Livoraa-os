import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SystemStatus } from './SystemStatus'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockFetch(routes: Record<string, () => Response | Promise<Response>>) {
  const fn = vi.fn((input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    const handler = routes[url]
    if (!handler) return Promise.reject(new TypeError(`unexpected ${url}`))
    return Promise.resolve(handler())
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

describe('SystemStatus', () => {
  it('shows both checks healthy when API and database are up', async () => {
    mockFetch({
      '/api/health': () => jsonResponse(200, { status: 'ok', service: 'livoraa-os-api' }),
      '/api/health/ready': () => jsonResponse(200, { status: 'ok', database: 'ok' }),
    })
    render(<SystemStatus />)
    await waitFor(() => expect(screen.getByTestId('status-database')).toHaveTextContent('Healthy'))
    expect(screen.getByTestId('status-api')).toHaveTextContent('Healthy')
  })

  it('reports database unavailable when readiness returns 503', async () => {
    mockFetch({
      '/api/health': () => jsonResponse(200, { status: 'ok', service: 'livoraa-os-api' }),
      '/api/health/ready': () =>
        jsonResponse(503, { status: 'unavailable', database: 'unavailable' }),
    })
    render(<SystemStatus />)
    await waitFor(() =>
      expect(screen.getByTestId('status-database')).toHaveTextContent('Unavailable'),
    )
    expect(screen.getByTestId('status-api')).toHaveTextContent('Healthy')
  })

  it('reports both unreachable when the API cannot be contacted, and can retry', async () => {
    const fetchMock = mockFetch({
      '/api/health': () => Promise.reject(new TypeError('Failed to fetch')),
    })
    render(<SystemStatus />)
    await waitFor(() => expect(screen.getByTestId('status-api')).toHaveTextContent('Not reachable'))
    expect(screen.getByTestId('status-database')).toHaveTextContent('Not reachable')

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })
})
