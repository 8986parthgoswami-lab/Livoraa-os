import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import type { Entry, Role } from '../../lib/client'
import { isAppleMobile } from '../../lib/pwa'
import { addDays, todayIn } from '../bookings/format'

const CAPABILITIES: Record<string, string[]> = {
  owner: ['property.view', 'booking.view', 'booking.create', 'booking.manage', 'ical.manage'],
  reception: ['property.view', 'booking.view', 'booking.create'],
}
const PROPERTY = { id: 'p1', name: 'Garden House', timezone: 'Asia/Kolkata', is_active: true }
const unit = (id: string, name: string, rate: string | null = '2500.00') => ({
  id,
  property_id: 'p1',
  name,
  kind: 'room',
  is_active: true,
  capacity: 3,
  base_rate: rate,
  amenities: [],
  status: 'vacant_ready',
})
const TODAY = todayIn('Asia/Kolkata')
const SAVED: Entry = {
  id: 'b9',
  property_id: 'p1',
  unit_id: 'u1',
  kind: 'booking',
  status: 'confirmed',
  start_date: TODAY,
  end_date: addDays(TODAY, 1),
  reference: 'LV-1009',
  guest_name: 'Asha',
  guest_phone: null,
  guests_count: 2,
  source: 'airbnb',
  total_amount: '2500.00',
  notes: null,
  reason: null,
  overlapping: false,
  alert: null,
  alert_dismissed: false,
}

type Reply = [status: number, body: unknown]

/** Fake API. Availability answers with `free` (unit ids) for any dates. */
function signedIn(role: Role, { free = ['u1', 'u2'], more = {} as Record<string, Reply> } = {}) {
  const calls: { key: string; body: unknown }[] = []
  const routes: Record<string, Reply> = {
    'GET /api/auth/me': [
      200,
      {
        id: `me-${role}`,
        full_name: 'Test Person',
        role,
        business_name: 'Test Business',
        capabilities: CAPABILITIES[role],
        must_change_password: false,
      },
    ],
    'GET /api/properties': [200, [PROPERTY]],
    'GET /api/cities': [200, []],
    'GET /api/properties/p1/units': [200, [unit('u1', '101'), unit('u2', '102', null)]],
    'GET /api/conflicts': [200, []],
    'GET /api/bookings/summary': [200, { arrivals: [], departures: [], open_bookings: 0 }],
    'GET /api/bookings?tab=upcoming&offset=0': [200, { bookings: [], more: false }],
    'POST /api/bookings': [201, SAVED],
    ...more,
  }
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const key = `${init.method} ${url}`
    calls.push({ key, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
    const route =
      routes[key] ??
      (key.startsWith('GET /api/availability') ? [200, free.map((id) => ({ id }))] : undefined)
    if (!route) return Promise.reject(new TypeError(`unexpected ${key}`))
    const [status, body] = route
    return Promise.resolve(new Response(JSON.stringify(body), { status }))
  })
  return calls
}

const open = (hash: string) => {
  window.history.replaceState(null, '', hash)
  render(<App />)
}
const posted = (calls: ReturnType<typeof signedIn>) =>
  calls.filter((c) => c.key === 'POST /api/bookings').map((c) => c.body)

/** Opens Quick Add Booking from the phone tab bar: two taps. */
async function quickBooking() {
  await userEvent.click(await screen.findByRole('button', { name: 'Quick actions' }))
  const sheet = within(screen.getByRole('dialog', { name: 'Quick actions' }))
  await userEvent.click(sheet.getByRole('button', { name: /Add booking/ }))
  return within(await screen.findByRole('dialog', { name: 'New booking' }))
}

afterEach(() => vi.unstubAllGlobals())

describe('quick actions', () => {
  it('owners get Add booking and Block dates, on the tab bar and on Overview', async () => {
    signedIn('owner')
    open('#/overview')
    const row = within(await screen.findByRole('navigation', { name: 'Quick actions' }))
    expect(row.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Add booking',
      'Block dates',
    ])
    const tabs = within(screen.getByRole('navigation', { name: 'Tabs' }))
    expect(tabs.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
    expect(tabs.getByRole('link', { name: 'Calendar' })).toHaveAttribute('href', '#/calendar')
    await userEvent.click(tabs.getByRole('button', { name: 'Quick actions' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Quick actions' }))
    await userEvent.click(sheet.getByRole('button', { name: /Block dates/ }))
    expect(await screen.findByRole('dialog', { name: 'Block dates' })).toBeInTheDocument()
  })

  it('reception gets Add booking only', async () => {
    signedIn('reception')
    open('#/overview')
    await userEvent.click(await screen.findByRole('button', { name: 'Quick actions' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Quick actions' }))
    expect(sheet.getByRole('button', { name: /Add booking/ })).toBeInTheDocument()
    expect(sheet.queryByRole('button', { name: /Block dates/ })).toBeNull()
  })
})

describe('quick add booking', () => {
  it('needs only a guest name when one unit is free, and fills in the rest', async () => {
    const calls = signedIn('owner', { free: ['u1'] })
    open('#/overview')
    const form = await quickBooking()
    // The only property, today, one night and the only free unit are already chosen.
    expect(form.getByRole('radio', { name: /Today/ })).toBeChecked()
    expect(await form.findByRole('radio', { name: /101/ })).toBeChecked()
    expect(form.getByRole('radio', { name: /102.*Booked/ })).toBeDisabled()
    expect(form.getByLabelText(/Total for the stay/)).toHaveValue('2500')
    await userEvent.type(form.getByLabelText('Guest name'), 'Asha')
    await userEvent.click(form.getByRole('button', { name: 'Save booking' }))
    expect(await form.findByText('Booking LV-1009 added')).toBeInTheDocument()
    expect(form.getByRole('link', { name: 'Open booking' })).toHaveAttribute(
      'href',
      '#/bookings/b9',
    )
    expect(posted(calls)).toEqual([
      {
        property_id: 'p1',
        unit_id: 'u1',
        start_date: TODAY,
        end_date: addDays(TODAY, 1),
        guest_name: 'Asha',
        guests_count: 2,
        source: 'direct',
        total_amount: '2500',
      },
    ])
  })

  it('counts nights with the stepper and keeps a typed price', async () => {
    const calls = signedIn('owner', { free: ['u1'] })
    open('#/overview')
    const form = await quickBooking()
    await userEvent.click(form.getByRole('radio', { name: /Tomorrow/ }))
    await userEvent.click(form.getByRole('button', { name: 'More nights' }))
    await userEvent.click(form.getByRole('button', { name: 'More nights' }))
    expect(form.getByText('3 nights')).toBeInTheDocument()
    expect(await form.findByRole('radio', { name: /101/ })).toBeChecked()
    expect(form.getByLabelText(/Total for the stay/)).toHaveValue('7500')
    expect(calls.map((c) => c.key)).toContain(
      `GET /api/availability?property_id=p1&start=${addDays(TODAY, 1)}&end=${addDays(TODAY, 4)}`,
    )
    await userEvent.clear(form.getByLabelText(/Total for the stay/))
    await userEvent.type(form.getByLabelText(/Total for the stay/), '7000')
    await userEvent.click(form.getByRole('button', { name: 'Fewer nights' }))
    // A price the person typed is never replaced.
    expect(form.getByLabelText(/Total for the stay/)).toHaveValue('7000')
  })

  it('asks for a unit when more than one is free', async () => {
    const calls = signedIn('owner')
    open('#/overview')
    const form = await quickBooking()
    expect(await form.findByRole('radio', { name: /102/ })).not.toBeChecked()
    expect(form.getByRole('radio', { name: /101/ })).not.toBeChecked()
    await userEvent.type(form.getByLabelText('Guest name'), 'Asha')
    await userEvent.click(form.getByRole('button', { name: 'Save booking' }))
    expect(await form.findByText('Choose one.')).toBeInTheDocument()
    expect(posted(calls)).toEqual([])
  })

  it('refuses a phone number that is not valid', async () => {
    const calls = signedIn('owner', { free: ['u1'] })
    open('#/overview')
    const form = await quickBooking()
    await form.findByRole('radio', { name: /101/ })
    await userEvent.type(form.getByLabelText('Guest name'), 'Asha')
    await userEvent.type(form.getByLabelText('Phone (optional)'), '12345')
    await userEvent.click(form.getByRole('button', { name: 'Save booking' }))
    expect(await form.findByText(/10-digit Indian mobile/)).toBeInTheDocument()
    expect(posted(calls)).toEqual([])
  })

  it('remembers unit and source for the next booking, for this person only', async () => {
    const calls = signedIn('owner')
    open('#/overview')
    let form = await quickBooking()
    await userEvent.click(await form.findByRole('radio', { name: /102/ }))
    await userEvent.click(form.getByRole('radio', { name: 'Airbnb' }))
    await userEvent.type(form.getByLabelText('Guest name'), 'Asha')
    await userEvent.click(form.getByRole('button', { name: 'Save booking' }))
    await form.findByText('Booking LV-1009 added')
    await userEvent.click(form.getByRole('button', { name: 'Close' }))

    form = await quickBooking()
    expect(await form.findByRole('radio', { name: /102/ })).toBeChecked()
    expect(form.getByRole('radio', { name: 'Airbnb' })).toBeChecked()
    // No usual price for 102, so no total is guessed.
    expect(form.getByLabelText(/Total for the stay/)).toHaveValue('')
    expect(posted(calls)[0]).not.toHaveProperty('total_amount')
    // Stored under this person's id, and never guest details.
    const stored = window.localStorage.getItem('livoraa:quick:me-owner') ?? ''
    expect(JSON.parse(stored)).toEqual({ propertyId: 'p1', unitId: 'u2', source: 'airbnb' })
  })

  it('refreshes the bookings list after saving, without leaving the screen', async () => {
    const calls = signedIn('owner', { free: ['u1'] })
    open('#/bookings')
    await screen.findByRole('heading', { name: 'Bookings' })
    const loads = () => calls.filter((c) => c.key.startsWith('GET /api/bookings?')).length
    const before = loads()
    await userEvent.click(screen.getByRole('button', { name: 'New booking' }))
    const form = within(await screen.findByRole('dialog', { name: 'New booking' }))
    await form.findByRole('radio', { name: /101/ })
    await userEvent.type(form.getByLabelText('Guest name'), 'Asha')
    await userEvent.click(form.getByRole('button', { name: 'Save booking' }))
    await form.findByText('Booking LV-1009 added')
    await waitFor(() => expect(loads()).toBeGreaterThan(before))
  })
})

describe('install help', () => {
  it('recognises iPhones and iPads, including iPads that report a Mac', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'
    expect(isAppleMobile(iphone, 5)).toBe(true)
    expect(isAppleMobile(mac, 5)).toBe(true)
    expect(isAppleMobile(mac, 0)).toBe(false)
    expect(isAppleMobile('Mozilla/5.0 (Linux; Android 15) Chrome/140', 5)).toBe(false)
  })

  it('shows the Add to Home Screen steps on an iPhone', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
    )
    signedIn('reception')
    open('#/settings')
    const card = within(
      (await screen.findByRole('heading', { name: 'Install on this phone' })).closest('section')!,
    )
    expect(card.getByText('Add to Home Screen')).toBeInTheDocument()
    expect(card.getByText(/points/)).toBeInTheDocument()
  })
})
