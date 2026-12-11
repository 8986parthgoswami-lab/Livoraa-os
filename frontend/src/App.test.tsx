import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import type { Me, Role } from './lib/client'

const CAPABILITIES: Record<Role, string[]> = {
  owner: [
    'audit.view',
    'booking.create',
    'booking.manage',
    'booking.view',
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
  manager: [
    'booking.create',
    'booking.manage',
    'booking.view',
    'property.edit',
    'property.view',
    'qr.view',
    'unit.status',
    'unit.view_inactive',
  ],
  reception: ['booking.create', 'booking.view', 'property.view'],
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
    'GET /api/audit?limit=6': [200, []],
    'GET /api/bookings/summary': [200, { arrivals: [], departures: [], open_bookings: 0 }],
    'GET /api/conflicts': [200, []],
    'GET /api/properties/p1/units': [200, [UNIT]],
    'GET /api/properties/p1/photos': [200, []],
    'GET /api/properties/p1/units/u1/qr': [200, QR],
    ...more,
  })

afterEach(() => vi.unstubAllGlobals())

async function goTo(label: string) {
  const nav = await screen.findByRole('navigation', { name: 'Main' })
  await userEvent.click(within(nav).getByRole('link', { name: label }))
}

async function openProperty() {
  await goTo('Properties')
  await userEvent.click(await screen.findByRole('link', { name: 'Garden House' }))
  await screen.findByRole('link', { name: '101' })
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
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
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
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(calls.some((c) => c.key === 'POST /api/auth/change-password')).toBe(true)
  })

  it('signs out', async () => {
    const calls = signedIn('reception', { 'POST /api/auth/logout': [204, null] })
    render(<App />)
    await goTo('Settings')
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByLabelText('Email or phone number')).toBeInTheDocument()
    expect(calls.some((c) => c.key === 'POST /api/auth/logout')).toBe(true)
  })
})

describe('each role sees only what it needs', () => {
  it.each<[Role, string[]]>([
    [
      'owner',
      ['Overview', 'Calendar', 'Bookings', 'Properties', 'Units', 'Team', 'Activity', 'Settings'],
    ],
    ['manager', ['Overview', 'Calendar', 'Bookings', 'Properties', 'Units', 'Settings']],
    ['reception', ['Overview', 'Calendar', 'Bookings', 'Properties', 'Units', 'Settings']],
  ])('%s menu', async (role, expected) => {
    signedIn(role)
    render(<App />)
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const labels = within(nav)
      .getAllByRole('link')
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
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    }
    await userEvent.click(screen.getByRole('link', { name: '101' }))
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
    await userEvent.click(screen.getByRole('link', { name: '101' }))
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

  it('replacing a QR code needs a confirmation', async () => {
    const calls = signedIn('owner', {
      'POST /api/properties/p1/units/u1/qr/replace': [204, null],
    })
    render(<App />)
    await openUnit()
    const posts = () => calls.filter((c) => c.key.endsWith('/qr/replace')).length
    await userEvent.click(screen.getByRole('button', { name: 'Replace QR code' }))
    expect(posts()).toBe(0)
    await userEvent.click(screen.getByRole('button', { name: 'Replace code' }))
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
    await openProperty()
    await userEvent.click(screen.getByRole('button', { name: 'Add unit' }))
    const form = within(screen.getByRole('dialog', { name: 'Add a unit' }))
    await userEvent.type(await screen.findByLabelText('Unit name or number'), 'Suite A')
    await userEvent.selectOptions(form.getByLabelText('Type'), 'apartment_suite')
    await userEvent.click(form.getByRole('button', { name: 'Add unit' }))
    expect(await screen.findByRole('link', { name: 'Suite A' })).toBeInTheDocument()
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
    await goTo('Team')
    await userEvent.click(await screen.findByRole('button', { name: 'Add team member' }))
    await userEvent.type(await screen.findByLabelText('Full name'), 'New Person')
    await userEvent.type(screen.getByLabelText('Phone number'), '9876500000')
    await userEvent.click(screen.getByLabelText('Garden House'))
    await userEvent.click(screen.getByRole('button', { name: 'Add member' }))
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
    await goTo('Properties')
    const lakeside = await screen.findByRole('region', { name: 'Lakeside' })
    expect(within(lakeside).getByText('Lake House')).toBeInTheDocument()
    expect(within(lakeside).queryByText('Garden House')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Manage cities' }))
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
    await userEvent.click(screen.getByRole('link', { name: '101' }))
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

  describe('editing a property', () => {
    const KEY = 'PATCH /api/properties/p1'
    const open = async (role: Role, extra = {}) => {
      const calls = signedIn(role, {
        'GET /api/properties': [200, [{ ...PROPERTY, ...extra }]],
        [KEY]: [200, PROPERTY],
      })
      render(<App />)
      await openProperty()
      await userEvent.click(screen.getByRole('button', { name: 'Edit details' }))
      return { saves: () => calls.filter((c) => c.key === KEY).map((c) => c.body) }
    }
    const save = () => userEvent.click(screen.getByRole('button', { name: 'Save details' }))

    it('keeps every field, in labelled sections', async () => {
      await open('owner')
      const inside = (section: string, labels: string[]) => {
        const group = within(screen.getByRole('group', { name: section }))
        for (const label of labels) expect(group.getByLabelText(label)).toBeInTheDocument()
      }
      inside('Basic Information', ['Property name', 'Located in'])
      inside('Location & Map', ['Address', 'Map link'])
      inside('Caretaker', ['Caretaker name', 'Caretaker phone'])
      inside('Stay Details', ['Check-in from', 'Check-out by'])
      inside('Guest Instructions', ['Check-in instructions', 'House rules'])
      inside('Branding', ['Brand color'])
    })

    it('a manager gets no owner fields and no danger zone', async () => {
      await open('manager')
      expect(screen.queryByRole('group', { name: 'Basic Information' })).toBeNull()
      expect(screen.queryByText('Danger zone')).toBeNull()
      expect(screen.getAllByRole('group')).toHaveLength(5)
    })

    it.each(['98765 43210', '098765-43210', '+91 98765 43210', '+91 (771) 222-3333'])(
      'accepts the caretaker phone %s and sends only that, as typed',
      async (phone) => {
        const { saves } = await open('owner')
        await userEvent.type(screen.getByLabelText('Caretaker phone'), phone)
        await save()
        await waitFor(() => expect(saves()).toEqual([{ caretaker_phone: phone }]))
      },
    )

    it.each(['12345', '5876543210', '98765432101', '+91 12345 67890', '+1 202 555 0123', 'abc'])(
      'refuses the caretaker phone %s and sends nothing',
      async (phone) => {
        const { saves } = await open('owner')
        const field = screen.getByLabelText('Caretaker phone')
        await userEvent.type(field, phone)
        await save()
        expect(screen.getByText(/10-digit Indian mobile/)).toBeInTheDocument()
        expect(field).toHaveFocus()
        expect(saves()).toEqual([])
      },
    )

    it('an older saved number does not block other edits, and can be cleared', async () => {
      const { saves } = await open('owner', { caretaker_phone: '+12025550123' })
      await userEvent.type(screen.getByLabelText('Caretaker name'), ' Two')
      await save()
      await waitFor(() => expect(saves()).toEqual([{ caretaker_name: 'Test Caretaker Two' }]))
      await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }))
      await userEvent.clear(screen.getByLabelText('Caretaker phone'))
      await save()
      await waitFor(() => expect(saves().at(-1)).toEqual({ caretaker_phone: null }))
    })

    it('asks before deactivating, and warns about unsaved changes', async () => {
      const { saves } = await open('owner')
      await userEvent.type(screen.getByLabelText('House rules'), 'Quiet')
      await userEvent.click(screen.getByRole('button', { name: 'Deactivate property' }))
      expect(screen.getByText(/Unsaved changes here will be lost/)).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Keep as it is' }))
      expect(screen.getByLabelText('House rules')).toHaveValue('Quiet')
      expect(saves()).toEqual([])
      await userEvent.click(screen.getByRole('button', { name: 'Deactivate property' }))
      await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
      await waitFor(() => expect(saves()).toEqual([{ is_active: false }]))
    })
  })

  it('asks twice before deactivating a unit', async () => {
    const key = 'PATCH /api/properties/p1/units/u1'
    const calls = signedIn('owner', { [key]: [200, { ...UNIT, is_active: false }] })
    render(<App />)
    await openProperty()
    await userEvent.click(screen.getByRole('link', { name: '101' }))
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate unit' }))
    expect(calls.some((c) => c.key === key)).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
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
    await goTo('Team')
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

describe('redesigned screens', () => {
  it('overview counts only real, active units and invents nothing else', async () => {
    signedIn('owner', {
      'GET /api/properties': [200, [PROPERTY, { ...PROPERTY, id: 'p2', is_active: false }]],
      'GET /api/properties/p1/units': [
        200,
        [
          UNIT,
          { ...UNIT, id: 'u2', name: '102', status: 'occupied' },
          { ...UNIT, id: 'u3', name: '103', status: 'occupied', is_active: false },
        ],
      ],
      'GET /api/bookings/summary': [200, { arrivals: [], departures: [], open_bookings: 7 }],
    })
    render(<App />)
    expect(await screen.findByText('50%')).toBeInTheDocument()
    const value = (label: string) => screen.getByText(label).nextElementSibling?.textContent
    expect(value('Occupied units')).toBe('1')
    expect(value('Available units')).toBe('1')
    await waitFor(() => expect(value('Open bookings')).toBe('7'))
    expect(value('Today’s check-ins')).toBe('0')
    expect(value('Today’s check-outs')).toBe('0')
    // No placeholder figures: money appears only for roles that may see it, from real entries.
    expect(screen.queryByText('Pending payments')).toBeNull()
  })

  it.each<[Role, boolean, boolean]>([
    ['owner', true, true],
    ['manager', true, false],
    ['reception', false, false],
  ])('%s property list controls', async (role, canEdit, canAdmin) => {
    signedIn(role)
    render(<App />)
    await goTo('Properties')
    await screen.findByRole('link', { name: 'Garden House' })
    const shown = (name: string) => screen.queryByRole('button', { name }) !== null
    expect(shown('Manage cities')).toBe(canAdmin)
    expect(shown('Add property')).toBe(canAdmin)
    expect(shown('Edit Garden House')).toBe(canEdit)
    await goTo('Units')
    await screen.findByRole('link', { name: '101' })
    expect(shown('Add unit')).toBe(canAdmin)
  })

  it('shows no totals when units could not be loaded', async () => {
    signedIn('owner', { 'GET /api/properties/p1/units': [500, null] })
    render(<App />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Occupied units').nextElementSibling).toHaveTextContent('—')
  })

  it('a manager opening an owner-only address lands on the overview', async () => {
    window.location.hash = '#/team'
    const calls = signedIn('manager')
    render(<App />)
    expect(await screen.findByText('Occupancy overview')).toBeInTheDocument()
    expect(calls.some((c) => /team|audit/.test(c.key))).toBe(false)
  })

  it('opens a unit from its address and says so when it is not available', async () => {
    window.location.hash = '#/properties/p1/units/u1'
    signedIn('reception')
    render(<App />)
    expect(await screen.findByRole('heading', { name: '101' })).toBeInTheDocument()
    window.location.hash = '#/properties/p1/units/gone'
    expect(await screen.findByText('This unit is not available')).toBeInTheDocument()
    window.location.hash = '#/properties/gone'
    expect(await screen.findByText('This property is not available')).toBeInTheDocument()
  })

  it('filters units and offers the inactive filter only to roles that may see them', async () => {
    signedIn('reception', {
      'GET /api/properties/p1/units': [
        200,
        [UNIT, { ...UNIT, id: 'u2', name: 'Suite A', status: 'blocked' }],
      ],
    })
    render(<App />)
    await goTo('Units')
    const status = await screen.findByLabelText('Filter by status')
    expect(within(status).queryByRole('option', { name: 'Inactive' })).toBeNull()
    await userEvent.selectOptions(status, 'blocked')
    expect(screen.getByRole('link', { name: 'Suite A' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '101' })).toBeNull()
    await userEvent.type(screen.getByLabelText('Search units'), 'zzz')
    expect(screen.getByText('No units match')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /QR/ })).toBeNull()
  })

  it('shows a problem under the field and sends nothing', async () => {
    const calls = signedIn('owner')
    render(<App />)
    await openProperty()
    await userEvent.click(screen.getByRole('link', { name: '101' }))
    const guests = screen.getByLabelText('Number of guests')
    await userEvent.clear(guests)
    await userEvent.type(guests, 'abc')
    await userEvent.click(screen.getByRole('button', { name: 'Save unit' }))
    expect(screen.getByText(/Use digits only/)).toBeInTheDocument()
    expect(guests).toHaveAccessibleDescription(/Use digits only/)
    expect(guests).toHaveFocus()
    expect(calls.some((c) => c.key.startsWith('PATCH'))).toBe(false)
    await userEvent.type(guests, '4')
    expect(screen.queryByText(/Use digits only/)).toBeNull()
  })

  it('cancelling a confirmation changes nothing', async () => {
    const calls = signedIn('owner')
    render(<App />)
    await openProperty()
    await userEvent.click(screen.getByRole('link', { name: '101' }))
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate unit' }))
    await userEvent.click(screen.getByRole('button', { name: 'Keep as it is' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(calls.some((c) => c.key.startsWith('PATCH'))).toBe(false)
  })

  it('opens and closes the phone menu', async () => {
    signedIn('reception')
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'More' }))
    const drawer = within(screen.getByRole('dialog', { name: 'Menu' }))
    expect(drawer.queryByRole('link', { name: 'Team' })).toBeNull()
    await userEvent.click(drawer.getByRole('link', { name: 'Units' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await screen.findByRole('heading', { name: 'Units' })).toBeInTheDocument()
  })

  it('switches property, marks the current one, and works from the keyboard', async () => {
    const lake = { ...PROPERTY, id: 'p2', name: 'Lake House', is_active: false }
    signedIn('owner', {
      'GET /api/properties': [200, [PROPERTY, lake]],
      'GET /api/properties/p2/units': [200, []],
      'GET /api/properties/p2/photos': [200, []],
    })
    render(<App />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Switch property: All properties' }),
    )
    expect(screen.getByRole('link', { name: 'All properties' })).toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: /Lake House\s*Inactive/ })).toBeInTheDocument()
    await userEvent.keyboard('{ArrowUp}')
    expect(document.activeElement).toHaveTextContent('Lake House')
    await userEvent.keyboard('{ArrowDown}{ArrowUp}{Enter}')
    expect(await screen.findByRole('heading', { name: 'Lake House' })).toBeInTheDocument()
    const trigger = screen.getByRole('button', { name: 'Switch property: Lake House' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(trigger)
    await userEvent.keyboard('{ArrowDown}{Escape}')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()
  })

  it('signs out from the profile menu and leaves no address behind', async () => {
    window.location.hash = '#/units'
    signedIn('manager', { 'POST /api/auth/logout': [204, null] })
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: 'Profile menu' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByLabelText('Email or phone number')).toBeInTheDocument()
    expect(window.location.hash).toBe('')
  })
})
