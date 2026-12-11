import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import type { Entry, Role } from '../../lib/client'
import { addDays, nightsBetween, showDates, todayIn } from './format'

const CAPABILITIES: Record<string, string[]> = {
  owner: ['property.view', 'booking.view', 'booking.create', 'booking.manage', 'ical.manage'],
  manager: ['property.view', 'booking.view', 'booking.create', 'booking.manage'],
  reception: ['property.view', 'booking.view', 'booking.create'],
}
const PROPERTY = { id: 'p1', name: 'Garden House', timezone: 'Asia/Kolkata', is_active: true }
const UNIT = {
  id: 'u1',
  property_id: 'p1',
  name: '101',
  kind: 'room',
  is_active: true,
  capacity: 2,
  base_rate: '2500.00',
  amenities: [],
  status: 'vacant_ready',
}
const TODAY = todayIn('Asia/Kolkata')
const entry = (more: Partial<Entry> = {}): Entry => ({
  id: 'b1',
  property_id: 'p1',
  unit_id: 'u1',
  kind: 'booking',
  status: 'confirmed',
  start_date: addDays(TODAY, 2),
  end_date: addDays(TODAY, 4),
  reference: 'LV-1001',
  guest_name: 'Test Guest',
  guest_phone: null,
  guests_count: 2,
  source: 'direct',
  total_amount: '5000.00',
  notes: null,
  reason: null,
  overlapping: false,
  alert: null,
  alert_dismissed: false,
  created_at: new Date().toISOString(),
  ...more,
})

type Reply = [status: number, body: unknown]

function signedIn(role: Role, more: Record<string, Reply> = {}, entries = [entry()]) {
  const calls: { key: string; body: unknown }[] = []
  const routes: Record<string, Reply> = {
    'GET /api/auth/me': [
      200,
      {
        id: 'me',
        full_name: 'Test Person',
        role,
        business_name: 'Test Business',
        capabilities: CAPABILITIES[role],
        must_change_password: false,
      },
    ],
    'GET /api/properties': [200, [PROPERTY]],
    'GET /api/cities': [200, []],
    'GET /api/properties/p1/units': [200, [UNIT]],
    'GET /api/conflicts': [200, []],
    [`GET /api/calendar?start=${TODAY}&days=14`]: [200, { start: '', end: '', entries }],
    'GET /api/bookings?tab=upcoming&offset=0': [200, { bookings: entries, more: false }],
    'GET /api/bookings/b1': [200, entry()],
    'GET /api/bookings/b1/history': [200, []],
    ...more,
  }
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const key = `${init.method} ${url}`
    calls.push({ key, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
    const route = routes[key] ?? (key.includes('/availability') ? [200, []] : undefined)
    if (!route) return Promise.reject(new TypeError(`unexpected ${key}`))
    const [status, body] = route
    return Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), { status }))
  })
  return calls
}

/** Unit 101 is free tonight. */
const FREE: Record<string, Reply> = {
  [`GET /api/availability?property_id=p1&start=${TODAY}&end=${addDays(TODAY, 1)}`]: [
    200,
    [{ id: 'u1' }],
  ],
}

const open = (hash: string) => {
  window.history.replaceState(null, '', hash)
  render(<App />)
}
const sent = (calls: ReturnType<typeof signedIn>, key: string) =>
  calls.find((c) => c.key === key)?.body

afterEach(() => vi.unstubAllGlobals())

describe('dates', () => {
  it('counts nights across month ends, leap days and clock changes', () => {
    expect(addDays('2028-02-28', 2)).toBe('2028-03-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(nightsBetween('2026-03-28', '2026-03-30')).toBe(2)
    expect(showDates({ start_date: '2026-12-03', end_date: '2026-12-05' })).toContain('3 Dec 2026')
  })
  it('uses the date at the property, not on this device', () => {
    const late = new Date('2026-12-03T19:00:00Z')
    expect(todayIn('Asia/Kolkata', late)).toBe('2026-12-04')
    expect(todayIn('America/New_York', late)).toBe('2026-12-03')
  })
})

describe('calendar', () => {
  it('shows bookings and opens a new booking from a free night', async () => {
    const calls = signedIn('reception', { 'POST /api/bookings': [201, entry()], ...FREE })
    open('#/calendar')
    const bar = await screen.findByRole('link', { name: /101: Test Guest/ })
    expect(bar).toHaveAttribute('href', '#/bookings/b1')
    // Two nights are taken; the check-out day is free again.
    expect(screen.getAllByRole('button', { name: /101, .* free/ })).toHaveLength(12)
    await userEvent.click(screen.getAllByRole('button', { name: /101, .* free/ })[0])
    const dialog = await screen.findByRole('dialog', { name: 'New booking' })
    expect(within(dialog).getByLabelText('Check-in')).toHaveValue(TODAY)
    expect(within(dialog).getByText('1 night')).toBeInTheDocument()
    expect(await within(dialog).findByRole('radio', { name: /101/ })).toBeChecked()
    await userEvent.type(within(dialog).getByLabelText('Guest name'), 'Asha')
    await userEvent.click(within(dialog).getByText('More details'))
    await userEvent.clear(within(dialog).getByLabelText('Number of guests'))
    await userEvent.type(within(dialog).getByLabelText('Number of guests'), '3')
    expect(dialog).toHaveTextContent('101 is set up for 2 guests')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save booking' }))
    expect(await within(dialog).findByText('Booking LV-1001 added')).toBeInTheDocument()
    expect(sent(calls, 'POST /api/bookings')).toEqual({
      property_id: 'p1',
      unit_id: 'u1',
      start_date: TODAY,
      end_date: addDays(TODAY, 1),
      guest_name: 'Asha',
      guests_count: 3,
      source: 'direct',
      // The unit's usual price for one night, filled in for the person to check.
      total_amount: '2500',
    })
  })

  it('shows what is in the way when dates are taken', async () => {
    const clash = 'These dates overlap booking LV-1001 (Test Guest).'
    signedIn('owner', { 'POST /api/bookings': [409, { detail: clash }], ...FREE })
    open('#/calendar')
    await screen.findByRole('link', { name: /Test Guest/ })
    await userEvent.click(screen.getAllByRole('button', { name: /101, .* free/ })[0])
    const dialog = await screen.findByRole('dialog', { name: 'New booking' })
    expect(await within(dialog).findByRole('radio', { name: /101/ })).toBeChecked()
    await userEvent.type(within(dialog).getByLabelText('Guest name'), 'Asha')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save booking' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(clash)
  })

  it('reception cannot block or unblock dates', async () => {
    signedIn('reception', {}, [entry({ id: 'x', kind: 'block', reason: 'Painting' })])
    open('#/calendar')
    await userEvent.click(await screen.findByRole('button', { name: /101: Painting/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: 'Unblock' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Block dates' })).toBeNull()
  })

  it('turns an outside event into a booking', async () => {
    const calls = signedIn('manager', { 'POST /api/bookings': [201, entry()] }, [
      entry({ id: 'x', kind: 'import', source: 'airbnb', guest_name: null, reference: null }),
    ])
    open('#/calendar')
    await userEvent.click(await screen.findByRole('button', { name: /Airbnb calendar/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Add guest details' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText('Check-in')).toBeNull()
    await userEvent.type(within(dialog).getByLabelText('Guest name'), 'Asha')
    await userEvent.type(within(dialog).getByLabelText('Number of guests'), '1')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add booking' }))
    await waitFor(() =>
      expect(sent(calls, 'POST /api/bookings')).toMatchObject({
        import_id: 'x',
        source: 'airbnb',
        start_date: addDays(TODAY, 2),
      }),
    )
  })

  it('explains a double booking and can hide the alert', async () => {
    const clash = entry({ id: 'x', kind: 'import', source: 'airbnb', alert: 'overlap' })
    const calls = signedIn('manager', {
      'GET /api/conflicts': [
        200,
        [{ entry: clash, clashes: [entry()], external_start: null, external_end: null }],
      ],
      'POST /api/conflicts/x/dismiss': [204, null],
    })
    open('#/calendar')
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    expect(card).toHaveTextContent('Double booking')
    expect(await within(card).findByRole('link', { name: /LV-1001/ })).toBeInTheDocument()
    await userEvent.click(within(card).getByRole('button', { name: 'Hide alert' }))
    await waitFor(() =>
      expect(calls.some((c) => c.key === 'POST /api/conflicts/x/dismiss')).toBe(true),
    )
  })
})

describe('bookings', () => {
  it('lists, switches tab and searches', async () => {
    signedIn('reception', {
      'GET /api/bookings?tab=cancelled&offset=0': [200, { bookings: [], more: false }],
      'GET /api/bookings?tab=cancelled&offset=0&q=asha': [
        200,
        { bookings: [entry({ guest_name: 'Asha' })], more: false },
      ],
    })
    open('#/bookings')
    expect(await screen.findByRole('link', { name: 'Test Guest' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancelled' }))
    expect(await screen.findByText('No bookings here')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox'), 'asha')
    expect(await screen.findByRole('link', { name: 'Asha' })).toBeInTheDocument()
  })

  it('reception edits only the guest details', async () => {
    const calls = signedIn('reception', { 'PATCH /api/bookings/b1': [200, entry()] })
    open('#/bookings/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText('Check-in')).toBeNull()
    expect(within(dialog).queryByLabelText(/Total/)).toBeNull()
    await userEvent.type(within(dialog).getByLabelText(/Notes/), 'Late arrival')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent(calls, 'PATCH /api/bookings/b1')).toEqual({ notes: 'Late arrival' }),
    )
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull()
  })

  it('a manager cancels with a reason', async () => {
    const calls = signedIn('manager', {
      'POST /api/bookings/b1/cancel': [200, entry({ status: 'cancelled' })],
    })
    open('#/bookings/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel booking' }))
    // Too early: the guest is not due yet.
    expect(screen.queryByRole('button', { name: 'No-show' })).toBeNull()
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Plans changed')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel booking' }))
    await waitFor(() =>
      expect(sent(calls, 'POST /api/bookings/b1/cancel')).toEqual({ reason: 'Plans changed' }),
    )
  })

  it('a closed booking cannot be changed', async () => {
    signedIn('owner', { 'GET /api/bookings/b1': [200, entry({ status: 'cancelled' })] })
    open('#/bookings/b1')
    expect(await screen.findByText('Cancelled')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull()
  })

  it('shows readable history', async () => {
    signedIn('owner', {
      'GET /api/bookings/b1/history': [
        200,
        [
          {
            id: 2,
            action: 'booking.updated',
            actor_name: 'Meera',
            details: { moved: ['101', '102'], total_amount: ['5000.00', '4500'], notes: 'changed' },
            created_at: '2026-12-03T10:00:00Z',
          },
        ],
      ],
    })
    open('#/bookings/b1')
    expect(await screen.findByText('Unit: 101 → 102')).toBeInTheDocument()
    expect(screen.getByText(/Total: ₹5,000.00 → ₹4,500.00/)).toBeInTheDocument()
    expect(screen.getByText('Notes: changed')).toBeInTheDocument()
  })
})
