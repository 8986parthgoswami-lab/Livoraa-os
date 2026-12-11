import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import type { BookingMoney, Entry, Role } from '../../lib/client'
import { addDays, todayIn } from '../bookings/format'

const MONEY_ROLES = ['payment.record', 'payment.manage', 'expense.manage', 'money.view']
const CAPABILITIES: Record<string, string[]> = {
  owner: ['property.view', 'booking.view', 'booking.create', 'booking.manage', ...MONEY_ROLES],
  reception: ['property.view', 'booking.view', 'booking.create', 'payment.record'],
}
const PROPERTY = { id: 'p1', name: 'Garden House', timezone: 'Asia/Kolkata', is_active: true }
const TODAY = todayIn('Asia/Kolkata')
const BOOKING: Entry = {
  id: 'b1',
  property_id: 'p1',
  unit_id: 'u1',
  kind: 'booking',
  status: 'confirmed',
  start_date: TODAY,
  end_date: addDays(TODAY, 2),
  reference: 'LV-1001',
  guest_name: 'Asha Verma',
  guest_phone: null,
  guests_count: 2,
  source: 'airbnb',
  total_amount: '5000.00',
  notes: null,
  reason: null,
  overlapping: false,
  alert: null,
  alert_dismissed: false,
  received: '2000.00',
  balance: '3000.00',
  created_at: new Date().toISOString(),
}
const MONEY: BookingMoney = {
  total: '5000.00',
  received: '2000.00',
  balance: '3000.00',
  commission: '0.00',
  net: '2000.00',
  payments: [
    {
      id: 'pay1',
      booking_id: 'b1',
      booking_reference: 'LV-1001',
      guest_name: 'Asha Verma',
      property_id: 'p1',
      kind: 'guest',
      amount: '2000.00',
      deducted: '0.00',
      mode: 'upi',
      party: null,
      paid_on: TODAY,
      reference: 'UPI-77',
      note: null,
      recorded_by_name: 'Test Person',
      created_at: new Date().toISOString(),
      voided_at: null,
      voided_by_name: null,
      void_reason: null,
    },
  ],
}
const PAID: BookingMoney = { ...MONEY, received: '5000.00', balance: '0.00', net: '5000.00' }

type Reply = [status: number, body: unknown]

/** Fake API. A list of replies is used in turn, for a route answered differently each time. */
function signedIn(role: Role, more: Record<string, Reply | Reply[]> = {}) {
  const calls: { key: string; body: unknown }[] = []
  const routes: Record<string, Reply | Reply[]> = {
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
    'GET /api/properties/p1/units': [200, []],
    'GET /api/conflicts': [200, []],
    'GET /api/bookings/summary': [200, { arrivals: [], departures: [], open_bookings: 0 }],
    'GET /api/money/today': [
      200,
      { properties: [], money_in: '5400.00', spent: '650.00', due: '5500.00', due_count: 2 },
    ],
    'GET /api/bookings?tab=due': [200, { bookings: [BOOKING], more: false }],
    'GET /api/bookings/b1': [200, BOOKING],
    'GET /api/bookings/b1/money': [200, MONEY],
    'GET /api/bookings/b1/history': [200, []],
    'POST /api/bookings/b1/payments': [201, PAID],
    'POST /api/expenses': [201, {}],
    ...more,
  }
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const key = `${init.method} ${url}`
    calls.push({ key, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
    const found = routes[key]
    const route = Array.isArray(found?.[0]) ? (found as Reply[]).shift() : (found as Reply)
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
const sent = (calls: ReturnType<typeof signedIn>, key: string) =>
  calls.filter((c) => c.key === key).map((c) => c.body as Record<string, unknown>)

async function quick(action: RegExp, title: string) {
  await userEvent.click(await screen.findByRole('button', { name: 'Quick actions' }))
  const sheet = within(screen.getByRole('dialog', { name: 'Quick actions' }))
  await userEvent.click(sheet.getByRole('button', { name: action }))
  return within(await screen.findByRole('dialog', { name: title }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('record payment', () => {
  it('takes the balance in four taps: +, Record payment, the booking, Save', async () => {
    const calls = signedIn('owner')
    open('#/overview')
    const form = await quick(/Record payment/, 'Record payment')
    await userEvent.click(await form.findByRole('button', { name: /Asha Verma.*Due ₹3,000\.00/ }))
    expect(await form.findByLabelText('Amount in ₹')).toHaveValue('3000')
    expect(form.getByText('The balance due.')).toBeInTheDocument()
    expect(form.getByRole('radio', { name: 'UPI' })).toBeChecked()
    expect(form.getByLabelText('Date paid')).toHaveValue(TODAY)
    await userEvent.click(form.getByRole('button', { name: 'Save payment' }))
    expect(await form.findByText('₹3,000.00 recorded for LV-1001')).toBeInTheDocument()
    expect(form.getByText('Paid in full')).toBeInTheDocument()
    const [body] = sent(calls, 'POST /api/bookings/b1/payments')
    expect(body).toMatchObject({
      kind: 'guest',
      amount: '3000',
      mode: 'upi',
      paid_on: TODAY,
      allow_duplicate: false,
    })
    expect(body.client_key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-/)
    expect(body).not.toHaveProperty('deducted')
  })

  it('asks before recording what looks like the same payment twice', async () => {
    const calls = signedIn('owner', {
      'POST /api/bookings/b1/payments': [
        [
          409,
          {
            detail: {
              code: 'possible_duplicate',
              message: '₹3,000.00 was already recorded for LV-1001 on this day.',
            },
          },
        ],
        [201, PAID],
      ],
    })
    open('#/bookings/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }))
    const form = within(await screen.findByRole('dialog', { name: 'Record payment' }))
    await userEvent.click(await form.findByRole('button', { name: 'Save payment' }))
    expect(await form.findByText(/already recorded for LV-1001/)).toBeInTheDocument()
    await userEvent.click(form.getByRole('button', { name: 'Yes, record it' }))
    await form.findByText('₹3,000.00 recorded for LV-1001')
    const [first, second] = sent(calls, 'POST /api/bookings/b1/payments')
    expect([first.allow_duplicate, second.allow_duplicate]).toEqual([false, true])
    // The same form key both times, so a retry can never add a second entry.
    expect(second.client_key).toBe(first.client_key)
  })

  it('works out the commission a channel kept back', async () => {
    const calls = signedIn('owner')
    open('#/bookings/b1')
    await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }))
    const form = within(await screen.findByRole('dialog', { name: 'Record payment' }))
    await userEvent.click(await form.findByRole('radio', { name: 'Payout from Airbnb' }))
    const received = form.getByLabelText('Amount received in ₹')
    await userEvent.clear(received)
    await userEvent.type(received, '2550')
    expect(form.getByLabelText(/Commission kept back/)).toHaveValue('450')
    expect(form.getByLabelText('Paid by')).toHaveValue('Airbnb')
    expect(form.getByRole('radio', { name: 'Bank transfer' })).toBeChecked()
    await userEvent.click(form.getByRole('button', { name: 'Save payment' }))
    await form.findByText(/recorded for LV-1001/)
    expect(sent(calls, 'POST /api/bookings/b1/payments')[0]).toMatchObject({
      kind: 'channel',
      amount: '2550',
      deducted: '450',
      party: 'Airbnb',
      mode: 'bank',
    })
  })

  it('reception records guest money only and never sees commission or net', async () => {
    signedIn('reception', {
      'GET /api/bookings/b1/money': [200, { ...MONEY, commission: null, net: null }],
    })
    open('#/bookings/b1')
    const card = within((await screen.findByRole('heading', { name: 'Money' })).closest('section')!)
    expect(await card.findByText('Booking amount')).toBeInTheDocument()
    expect(card.getByText('₹3,000.00')).toBeInTheDocument()
    expect(card.queryByText('Commission')).toBeNull()
    expect(card.queryByText('Net to you')).toBeNull()
    expect(card.queryByRole('button', { name: 'Void' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    const form = within(await screen.findByRole('dialog', { name: 'Record payment' }))
    await form.findByLabelText('Amount in ₹')
    expect(form.queryByText('What is it?')).toBeNull()
  })
})

describe('add expense', () => {
  it('amount, category, Save; method remembered for next time', async () => {
    const calls = signedIn('owner')
    open('#/overview')
    let form = await quick(/Add expense/, 'Add expense')
    await userEvent.type(form.getByLabelText('Amount in ₹'), '450')
    await userEvent.click(form.getByRole('radio', { name: 'Laundry' }))
    await userEvent.click(form.getByRole('radio', { name: 'UPI' }))
    await userEvent.click(form.getByRole('button', { name: 'Save expense' }))
    expect(await screen.findByText('Expense of ₹450.00 added.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add expense' })).toBeNull())
    expect(sent(calls, 'POST /api/expenses')[0]).toMatchObject({
      property_id: 'p1',
      category: 'laundry',
      amount: '450',
      mode: 'upi',
      spent_on: TODAY,
    })
    form = await quick(/Add expense/, 'Add expense')
    expect(form.getByRole('radio', { name: 'UPI' })).toBeChecked()
    expect(form.getByLabelText('Amount in ₹')).toHaveValue('')
  })

  it('needs a category', async () => {
    const calls = signedIn('owner')
    open('#/overview')
    const form = await quick(/Add expense/, 'Add expense')
    await userEvent.type(form.getByLabelText('Amount in ₹'), '450')
    await userEvent.click(form.getByRole('button', { name: 'Save expense' }))
    expect(await form.findByText('Choose one.')).toBeInTheDocument()
    expect(sent(calls, 'POST /api/expenses')).toEqual([])
  })
})

describe('overview money', () => {
  it('owners see today’s money, linked to the lists behind it', async () => {
    signedIn('owner')
    open('#/overview')
    const moneyIn = await screen.findByRole('link', { name: 'Money in today' })
    expect(moneyIn).toHaveAttribute('href', '#/money')
    await waitFor(() => expect(moneyIn.closest('.kpi')).toHaveTextContent('₹5,400.00'))
    const due = screen.getByRole('link', { name: 'Balances due' })
    expect(due).toHaveAttribute('href', '#/bookings?tab=due')
    expect(due.closest('.kpi')).toHaveTextContent('2 bookings')
  })

  it('reception sees no money figures', async () => {
    const calls = signedIn('reception')
    open('#/overview')
    await screen.findByText('Open bookings')
    expect(screen.queryByText('Money in today')).toBeNull()
    expect(calls.some((c) => c.key === 'GET /api/money/today')).toBe(false)
  })
})
