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
    'team.manage',
  ],
  manager: ['property.edit', 'property.view'],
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
}
const UNIT = { id: 'u1', property_id: 'p1', name: '101', kind: 'room', is_active: true }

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
      body: init.body ? JSON.parse(init.body as string) : undefined,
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
    ...more,
  })

afterEach(() => vi.unstubAllGlobals())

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
  ])('%s property controls', async (role, canEdit, canAdmin) => {
    signedIn(role)
    render(<App />)
    await userEvent.click(await screen.findByRole('button', { name: /Garden House/ }))
    expect(await screen.findByText('101')).toBeInTheDocument()
    const shown = (name: string) => screen.queryByRole('button', { name }) !== null
    expect(shown('Save property')).toBe(canEdit)
    expect(shown('Edit unit 101')).toBe(canEdit)
    expect(shown('Add unit')).toBe(canAdmin)
    expect(shown('Deactivate property')).toBe(canAdmin)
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
    expect(post.body).toEqual({ name: 'Suite A', kind: 'apartment_suite' })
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
})
