import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import type { Me, Role } from './lib/client'

const CAPABILITIES: Record<Role, string[]> = {
  owner: [
    'audit.view',
    'city.manage',
    'property.admin',
    'property.create',
    'property.edit',
    'property.view',
    'qr.view',
    'team.manage',
    'unit.status',
    'unit.view_inactive',
  ],
  manager: ['property.edit', 'property.view', 'qr.view', 'unit.status', 'unit.view_inactive'],
  reception: ['property.view'],
  housekeeping: [],
}

const me = (role: Role, extra: Partial<Me> = {}): Me => ({
  id: `user-${role}`,
  full_name: `Test ${role}`,
  role,
  business_name: 'Test Business',
  capabilities: CAPABILITIES[role],
  must_change_password: false,
  ...extra,
})

const CITY = { id: 'c1', name: 'Testville', state: 'Test State' }
const PROPERTY = {
  id: 'p1',
  name: 'Garden House',
  city_id: 'c1',
  timezone: 'Asia/Kolkata',
  is_active: true,
  address: '12 Test Road',
  map_link: null,
  caretaker_name: 'Test Caretaker',
  caretaker_phone: null,
  checkin_time: '14:00:00',
  checkout_time: null,
  checkin_instructions: null,
  house_rules: null,
  accent_color: null,
}
const UNIT = {
  id: 'u1',
  property_id: 'p1',
  name: '101',
  kind: 'room',
  is_active: true,
  capacity: 2,
  base_rate: '2500.00',
  tax_rate: null,
  amenities: ['AC'],
  status: 'vacant_ready',
  status_note: null,
  status_changed_at: '2026-12-03T00:00:00Z',
}
const QR = { url: 'http://localhost:5173/q/tok', svg: '<svg/>', ready_to_print: false }

interface Call {
  key: string
  headers: Record<string, string>
  body: unknown
}

type Reply = [status: number, body: unknown]

function mockApi(routes: Record<string, Reply | (() => Reply)>) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const key = `${init.method} ${url}`
    calls.push({
      key,
      headers: init.headers as Record<string, string>,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
    })
    const route = routes[key]
    if (!route) return Promise.reject(new TypeError(`unexpected ${key}`))
    const [status, body] = typeof route === 'function' ? route() : route
    return Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), { status }))
  })
  return calls
}

const signedIn = (role: Role, more: Record<string, Reply | (() => Reply)> = {}) =>
  mockApi({
    'GET /api/auth/me': [200, me(role)],
    'GET /api/properties': [200, [PROPERTY]],
    'GET /api/cities': [200, [CITY]],
    'GET /api/properties/p1/units': [200, [UNIT]],
    'GET /api/properties/p1/photos': [200, []],
    'GET /api/properties/p1/units/u1/qr': [200, QR],
    ...more,
  })

afterEach(() => vi.unstubAllGlobals())

async function openProperty() {
  await userEvent.click(await screen.findByRole('button', { name: /Garden House/ }))
  await screen.findByText('101')
}

describe('signing in', () => {
  it('shows the server message on failure, then signs in', async () => {
    let ok = false
    const calls = mockApi({
      'GET /api/auth/me': [401, { detail: 'Please sign in' }],
      'POST /api/auth/login': () =>
        ok ? [200, me('manager')] : [401, { detail: 'Incorrect sign-in details' }],
      'GET /api/properties': [200, [PROPERTY]],
      'GET /api/cities': [200, [CITY]],
    })
    render(<App />)
    await userEvent.type(await screen.findByLabelText('Email or phone number'), 'x@example.test')
    await userEvent.type(screen.getByLabelText('Password'), 'secret')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect sign-in details')
    ok = true
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Garden House')).toBeInTheDocument()
    const login = calls.find((c) => c.key === 'POST /api/auth/login')!
    expect(login.headers['X-Livoraa-Request']).toBe('1')
    expect(login.body).toEqual({ identifier: 'x@example.test', password: 'secret' })
  })

  it('does not mistake a server outage for being signed out', async () => {
    mockApi({ 'GET /api/auth/me': [500, null], 'GET /api/health': [500, null] })
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  })

  it('returns to sign-in when the session ends mid-use', async () => {
    signedIn('manager', { 'GET /api/properties': [401, { detail: 'Please sign in' }] })
    render(<App />)
    expect(await screen.findByLabelText('Email or phone number')).toBeInTheDocument()
  })

  it('forces a temporary password to be replaced before anything else', async () => {
    let changed = false
    const calls = mockApi({
      'GET /api/auth/me': () => [200, me('reception', { must_change_password: !changed })],
      'POST /api/auth/change-password': () => {
        changed = true
        return [204, null]
      },
      'GET /api/properties': [200, [PROPERTY]],
      'GET /api/cities': [200, [CITY]],
    })
    render(<App />)
    await userEvent.type(await screen.findByLabelText('Temporary password'), 'temp')
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(/^New password/), 'copper-rain-47')
    await userEvent.type(screen.getByLabelText('Repeat new password'), 'different')
    expect(screen.getByRole('alert')).toHaveTextContent('do not match')
    expect(screen.getByRole('button', { name: 'Save password' })).toBeDisabled()
    await userEvent.clear(screen.getByLabelText('Repeat new password'))
    await userEvent.type(screen.getByLabelText('Repeat new password'), 'copper-rain-47')
    await userEvent.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByText('Garden House')).toBeInTheDocument()
    expect(calls.some((c) => c.key === 'POST /api/auth/change-password')).toBe(true)
  })

  it('signs out', async () => {
    const calls = signedIn('reception', { 'POST /api/auth/logout': [204, null] })
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Account' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByLabelText('Email or phone number')).toBeInTheDocument()
    expect(calls.some((c) => c.key === 'POST /api/auth/logout')).toBe(true)
  })
})

describe('each role sees only what it needs', () => {
  it.each<[Role, string[]]>([
    ['owner', ['Properties', 'Team', 'Activity', 'Account']],
    ['manager', ['Properties', 'Account']],
    ['reception', ['Properties', 'Account']],
  ])('%s tabs', async (role, expected) => {
    signedIn(role)
    render(<App />)
    const nav = await screen.findByRole('navigation')
    const labels = within(nav)
      .getAllByRole('button')
      .map((b) => b.textContent)
    expect(labels).toEqual(expected)
  })

  it('housekeeping gets one screen and requests no property data', async () => {
    const calls = signedIn('housekeeping')
    render(<App />)
    expect(await screen.findByText('You are signed in')).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(calls.every((c) => c.key === 'GET /api/auth/me')).toBe(true)
  })

  it.each<[Role, boolean, boolean]>([
    ['owner', true, true],
    ['manager', true, false],
    ['reception', false, false],
  ])('%s property and unit controls', async (role, canEdit, canAdmin) => {
    const calls = signedIn(role)
    render(<App />)
    await openProperty()
    const shown = (name: string) => screen.queryByRole('button', { name }) !== null
    expect(screen.getByText('12 Test Road')).toBeInTheDocument()
    expect(shown('Edit details')).toBe(canEdit)
    expect(shown('Add unit')).toBe(canAdmin)
    if (canEdit) {
      await userEvent.click(screen.getByRole('button', { name: 'Edit details' }))
      expect(screen.queryByLabelText('Property name') !== null).toBe(canAdmin)
      expect(shown('Deactivate property')).toBe(canAdmin)
    }
    await userEvent.click(screen.getByRole('button', { name: /101/ }))
    expect(await screen.findByRole('heading', { name: '101' })).toBeInTheDocument()
    expect(shown('Save unit')).toBe(canEdit)
    expect(shown('Save status')).toBe(canEdit)
    expect(shown('Deactivate unit')).toBe(canAdmin)
    expect(shown('Replace QR code')).toBe(canAdmin)
    expect(screen.queryByLabelText('Tax rate (%)') !== null).toBe(canAdmin)
    expect(screen.queryByLabelText('Unit name or number') !== null).toBe(canAdmin)
    if (canEdit) expect(await screen.findByRole('img', { name: /QR code/ })).toBeInTheDocument()
    else expect(calls.some((c) => c.key.endsWith('/qr'))).toBe(false)
  })
})

describe('units', () => {
  const openUnit = async () => {
    await openProperty()
    await userEvent.click(screen.getByRole('button', { name: /101/ }))
  }

  it('a manager saves only what changed', async () => {
    const calls = signedIn('manager', {
      'PATCH /api/properties/p1/units/u1': [200, { ...UNIT, base_rate: '1800.00' }],
    })
    render(<App />)
    await openUnit()
    const rate = screen.getByLabelText('Price per night (₹)')
    await userEvent.clear(rate)
    await userEvent.type(rate, '1800')
    await userEvent.type(screen.getByLabelText(/^Amenities/), ', Wi-Fi')
    await userEvent.click(screen.getByRole('button', { name: 'Save unit' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(calls.find((c) => c.key.startsWith('PATCH'))!.body).toEqual({
      base_rate: '1800',
      amenities: ['AC', 'Wi-Fi'],
    })
  })

  it('changes status and shows a refusal from the server', async () => {
    const calls = signedIn('manager', {
      'PUT /api/properties/p1/units/u1/status': [403, { detail: 'Not allowed here' }],
    })
    render(<App />)
    await openUnit()
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'blocked')
    await userEvent.type(screen.getByLabelText('Note (optional)'), 'Leak')
    await userEvent.click(screen.getByRole('button', { name: 'Save status' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Not allowed here')
    expect(calls.find((c) => c.key.startsWith('PUT'))!.body).toEqual({
      status: 'blocked',
      note: 'Leak',
    })
  })

  it('warns that a localhost QR code must not be printed', async () => {
    signedIn('owner')
    render(<App />)
    await openUnit()
    expect(await screen.findByText(/Do not print this for guests yet/)).toBeInTheDocument()
  })

  it('replacing a QR code needs a second tap', async () => {
    const calls = signedIn('owner', {
      'POST /api/properties/p1/units/u1/qr/replace': [204, null],
    })
    render(<App />)
    await openUnit()
    const posts = () => calls.filter((c) => c.key.endsWith('/qr/replace')).length
    await userEvent.click(screen.getByRole('button', { name: 'Replace QR code' }))
    expect(posts()).toBe(0)
    await userEvent.click(screen.getByRole('button', { name: /^Tap again/ }))
    await waitFor(() => expect(posts()).toBe(1))
  })

  it('uploads a unit photo as raw bytes', async () => {
    const calls = signedIn('manager', {
      'POST /api/properties/p1/photos?unit_id=u1': [201, {}],
    })
    render(<App />)
    await openUnit()
    const file = new File(['x'], 'room.jpg', { type: 'image/jpeg' })
    await userEvent.upload(screen.getByLabelText('Add a photo'), file)
    await waitFor(() => expect(calls.some((c) => c.body === file)).toBe(true))
  })
})

describe('owner tasks', () => {
  it('adds a unit and refreshes the list', async () => {
    const units = [UNIT]
    const calls = signedIn('owner', {
      'GET /api/properties/p1/units': () => [200, units],
      'POST /api/properties/p1/units': () => {
        const unit = { ...UNIT, id: 'u2', name: 'Suite A', kind: 'apartment_suite' }
        units.push(unit)
        return [201, unit]
      },
    })
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: /Garden House/ }))
    await userEvent.type(await screen.findByLabelText('Unit name or number'), 'Suite A')
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'apartment_suite')
    await userEvent.click(screen.getByRole('button', { name: 'Add unit' }))
    expect(await screen.findByText('Suite A')).toBeInTheDocument()
    const post = calls.find((c) => c.key === 'POST /api/properties/p1/units')!
    expect(post.body).toEqual({
      name: 'Suite A',
      kind: 'apartment_suite',
      capacity: null,
      base_rate: null,
    })
  })

  it('adds a team member and shows the temporary password once', async () => {
    const member = {
      id: 'm1',
      full_name: 'New Person',
      role: 'reception',
      email: null,
      phone: '+919876500000',
      is_active: true,
      property_ids: ['p1'],
    }
    const calls = signedIn('owner', {
      'GET /api/team': [200, [member]],
      'POST /api/team': [201, { member, temporary_password: 'temp-pass-xyz' }],
    })
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Team' }))
    await userEvent.type(await screen.findByLabelText('Full name'), 'New Person')
    await userEvent.type(screen.getByLabelText('Phone number'), '9876500000')
    await userEvent.click(screen.getByLabelText('Garden House'))
    await userEvent.click(screen.getByRole('button', { name: 'Add team member' }))
    expect(await screen.findByText('temp-pass-xyz')).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/team')!.body).toEqual({
      full_name: 'New Person',
      role: 'reception',
      email: null,
      phone: '9876500000',
      property_ids: ['p1'],
    })
    await userEvent.click(screen.getByRole('button', { name: 'I have noted it' }))
    await waitFor(() => expect(screen.queryByText('temp-pass-xyz')).not.toBeInTheDocument())
  })

  it('groups properties by city and renames a city', async () => {
    const calls = signedIn('owner', {
      'GET /api/cities': [200, [CITY, { id: 'c2', name: 'Lakeside', state: 'Test State' }]],
      'GET /api/properties': [
        200,
        [PROPERTY, { ...PROPERTY, id: 'p2', name: 'Lake House', city_id: 'c2' }],
      ],
      'PATCH /api/cities/c2': [200, {}],
    })
    render(<App />)
    const lakeside = await screen.findByRole('region', { name: 'Lakeside' })
    expect(within(lakeside).getByText('Lake House')).toBeInTheDocument()
    expect(within(lakeside).queryByText('Garden House')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Edit city Lakeside' }))
    await userEvent.type(screen.getByLabelText('City name'), ' North')
    await userEvent.click(screen.getByRole('button', { name: 'Save city' }))
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PATCH /api/cities/c2')?.body).toEqual({
        name: 'Lakeside North',
        state: 'Test State',
      }),
    )
  })
})

describe('safe editing', () => {
  it('does not undo a price someone else changed while the form was open', async () => {
    let unit = { ...UNIT }
    const calls = signedIn('owner', {
      'GET /api/properties/p1/units': () => [200, [unit]],
      'PUT /api/properties/p1/units/u1/status': () => {
        unit = { ...unit, base_rate: '3000.00', status: 'blocked', status_changed_at: 'later' }
        return [200, unit]
      },
      'PATCH /api/properties/p1/units/u1': () => [200, { ...unit, capacity: 4 }],
    })
    render(<App />)
    await openProperty()
    await userEvent.click(screen.getByRole('button', { name: /101/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save status' }))
    await screen.findByText('₹3,000.00')
    const guests = screen.getByLabelText('Number of guests')
    await userEvent.clear(guests)
    await userEvent.type(guests, '4')
    await userEvent.click(screen.getByRole('button', { name: 'Save unit' }))
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PATCH /api/properties/p1/units/u1')?.body).toEqual({
        capacity: 4,
      }),
    )
    await screen.findByText('Saved.')
    await userEvent.type(screen.getByLabelText('Tax rate (%)'), '5')
    await userEvent.click(screen.getByRole('button', { name: 'Save unit' }))
    await waitFor(() => {
      const saves = calls.filter((c) => c.key === 'PATCH /api/properties/p1/units/u1')
      expect(saves.at(-1)?.body).toEqual({ tax_rate: '5' })
    })
  })

  it('asks twice before deactivating a unit', async () => {
    const key = 'PATCH /api/properties/p1/units/u1'
    const calls = signedIn('owner', { [key]: [200, { ...UNIT, is_active: false }] })
    render(<App />)
    await openProperty()
    await userEvent.click(screen.getByRole('button', { name: /101/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate unit' }))
    expect(calls.some((c) => c.key === key)).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'Tap again to deactivate' }))
    await waitFor(() =>
      expect(calls.find((c) => c.key === key)?.body).toEqual({ is_active: false }),
    )
  })

  it('edits a team member’s contact details and sends only what changed', async () => {
    const member = {
      id: 'm1',
      full_name: 'Old Name',
      role: 'reception',
      email: 'r@example.test',
      phone: null,
      is_active: true,
      property_ids: ['p1'],
    }
    const calls = signedIn('owner', {
      'GET /api/team': [200, [member]],
      'PATCH /api/team/m1': [200, member],
    })
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Team' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Old Name' }))
    const name = screen.getByLabelText('Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'New Name')
    await userEvent.type(screen.getByLabelText('Phone'), '9876500000')
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(calls.find((c) => c.key === 'PATCH /api/team/m1')?.body).toEqual({
        full_name: 'New Name',
        phone: '9876500000',
      }),
    )
  })
})
