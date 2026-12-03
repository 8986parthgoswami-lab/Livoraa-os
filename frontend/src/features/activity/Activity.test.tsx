import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { AuditEntry } from '../../lib/client'
import { Activity } from './Activity'
import { changesIn } from './describe'

const entry = (action: string, details: Record<string, unknown>): AuditEntry => ({
  id: 1,
  action,
  entity_type: 'unit',
  actor_name: 'Test manager',
  actor_role: 'manager',
  subject: 'Garden House · 101',
  details,
  names: { c1: 'Testville', c2: 'Lakeside', p1: 'Garden House' },
  created_at: '2026-12-03T06:00:00Z',
})

afterEach(() => vi.unstubAllGlobals())

it('shows what changed, old and new values, who and when', async () => {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(
      new Response(JSON.stringify([entry('unit.updated', { base_rate: ['2500.00', '1800.5'] })])),
    ),
  )
  render(<Activity />)
  expect(await screen.findByText('Garden House · 101')).toBeInTheDocument()
  expect(screen.getByText(/₹2,500\.00/).closest('del')).not.toBeNull()
  expect(screen.getByText('₹1,800.50')).toBeInTheDocument()
  expect(screen.getByText(/Test manager \(Manager\) · .*2026/)).toBeInTheDocument()
})

it.each<[string, Record<string, unknown>, unknown]>([
  [
    'unit.status_changed',
    { status: ['vacant_ready', 'blocked'], source: 'manual', property_id: 'p1' },
    [{ label: 'Status', before: 'Vacant – Ready', after: 'Blocked' }],
  ],
  [
    'unit.updated',
    { amenities: [[], ['AC', 'TV']], tax_rate: [null, '5.00'] },
    [
      { label: 'Amenities', before: 'None', after: 'AC, TV' },
      { label: 'Tax rate', before: 'Not set', after: '5%' },
    ],
  ],
  [
    'property.updated',
    { city_id: ['c1', 'c2'], checkin_time: [null, '14:00:00'], is_active: [true, false] },
    [
      { label: 'City', before: 'Testville', after: 'Lakeside' },
      { label: 'Check-in from', before: 'Not set', after: '14:00' },
      { label: 'Active', before: 'Yes', after: 'No' },
    ],
  ],
  // Private details, and entries made before values were recorded.
  ['property.updated', { caretaker_phone: 'changed' }, [{ label: 'Caretaker phone' }]],
  // A new record has no old values; two amenities must not look like old and new.
  [
    'unit.created',
    { name: '101', capacity: null, amenities: ['AC', 'TV'], base_rate: '2500' },
    [
      { label: 'Name', after: '101' },
      { label: 'Amenities', after: 'AC, TV' },
      { label: 'Price per night', after: '₹2,500.00' },
    ],
  ],
  // Re-saving the same amount written differently is not a change.
  ['unit.updated', { base_rate: ['1800.00', '1800'] }, []],
  [
    'photo.added',
    { purpose: 'logo', replaced: true },
    [{ label: 'Type', after: 'Logo (replaced the old one)' }],
  ],
  ['photo.deleted', { purpose: 'photo' }, [{ label: 'Type', after: 'Photo' }]],
  ['auth.login', { method: 'password' }, []],
])('describes %s %j', (action, details, expected) => {
  expect(changesIn(entry(action, details))).toEqual(expected)
})

it('filters loaded entries by words, person and action', async () => {
  const rows = [
    entry('unit.updated', { base_rate: ['2500.00', '1800.5'] }),
    { ...entry('city.created', { name: 'Testville' }), id: 2, actor_name: 'Owner', subject: null },
  ]
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(rows))))
  render(<Activity />)
  await userEvent.type(await screen.findByLabelText('Search activity'), '1,800')
  expect(screen.getByText('1 of 2 loaded entries match.')).toBeInTheDocument()
  expect(screen.getByText('Garden House · 101')).toBeInTheDocument()
  await userEvent.clear(screen.getByLabelText('Search activity'))
  await userEvent.selectOptions(screen.getByLabelText('Filter by person'), 'Owner')
  expect(screen.queryByText('Garden House · 101')).toBeNull()
  await userEvent.selectOptions(screen.getByLabelText('Filter by action'), 'unit.updated')
  expect(screen.getByText('Nothing matches')).toBeInTheDocument()
})
