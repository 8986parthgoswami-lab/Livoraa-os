import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import type { BookingMoney, Entry, Role } from '../../lib/client'
import { addDays, todayIn } from '../bookings/format'

const CAPABILITIES: Record<string, string[]> = {
  owner: [
    'property.view',
    'booking.view',
    'booking.create',
    'booking.manage',
    'payment.record',
    'payment.manage',
    'expense.manage',
    'money.view',
    'business.manage',
  ],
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
  source: 'direct',
  total_amount: '5000.00',
  notes: null,
  reason: null,
  overlapping: false,
  alert: null,
  alert_dismissed: false,
  received: '0.00',
  balance: '5000.00',
  created_at: new Date().toISOString(),
}
const MONEY: BookingMoney = {
  total: '5000.00',
  received: '0.00',
  balance: '5000.00',
  commission: '0.00',
  net: '0.00',
  payments: [],
}
const BUSINESS = {
  name: 'Test Business',
  contact_phone: '+917440355400',
  contact_email: null,
  website: 'www.example.test',
  instagram: null,
  tagline: null,
  locations_line: null,
}
const FILE_NAME = 'Test-Business-voucher-LV-1001.pdf'

type Reply = [status: number, body: unknown] | (() => Response)

function pdf(): Response {
  return new Response(new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${FILE_NAME}"`,
    },
  })
}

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
    'GET /api/bookings/b1': [200, BOOKING],
    'GET /api/bookings/b1/money': [200, MONEY],
    'GET /api/bookings/b1/history': [200, []],
    'GET /api/bookings/b1/voucher.pdf': pdf,
    [`GET /api/payments?start=${TODAY}&end=${TODAY}`]: [
      200,
      { payments: [], gross: '0.00', commission: '0.00', net: '0.00', more: false },
    ],
    'GET /api/business': [200, BUSINESS],
    ...more,
  }
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const key = `${init.method} ${url}`
    calls.push({ key, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
    const found = routes[key]
    const route =
      Array.isArray(found) && (Array.isArray(found[0]) || typeof found[0] === 'function')
        ? (found as Reply[]).shift()
        : (found as Reply | undefined)
    if (!route) return Promise.reject(new TypeError(`unexpected ${key}`))
    if (typeof route === 'function') return Promise.resolve(route())
    const [status, body] = route
    return Promise.resolve(new Response(JSON.stringify(body), { status }))
  })
  return calls
}

const open = (hash: string) => {
  window.history.replaceState(null, '', hash)
  render(<App />)
}

let clicked: HTMLAnchorElement[]

beforeEach(() => {
  clicked = []
  URL.createObjectURL = vi.fn(() => 'blob:voucher')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'share')
  Reflect.deleteProperty(navigator, 'canShare')
  Reflect.deleteProperty(navigator, 'pdfViewerEnabled')
})

function phoneCanShare(share: (data: ShareData) => Promise<void>) {
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
  Object.defineProperty(navigator, 'share', { value: share, configurable: true })
}

async function openVoucher() {
  const documents = await screen.findByRole('region', { name: 'Documents' })
  await userEvent.click(within(documents).getByRole('button', { name: 'Open voucher' }))
  return screen.findByRole('dialog', { name: 'Booking voucher' })
}

describe('Booking voucher on the booking page', () => {
  it('previews the real PDF and downloads it with the server’s file name', async () => {
    const calls = signedIn('reception')
    open('/#/bookings/b1')
    const dialog = await openVoucher()
    expect(within(dialog).getByText('LV-1001 · Asha Verma')).toBeInTheDocument()
    const preview = await within(dialog).findByTitle('Booking voucher LV-1001 preview')
    expect(preview).toHaveAttribute('src', 'blob:voucher')
    expect(calls.filter((c) => c.key === 'GET /api/bookings/b1/voucher.pdf')).toHaveLength(1)

    await userEvent.click(within(dialog).getByRole('button', { name: 'Download PDF' }))
    expect(clicked.map((a) => a.download)).toEqual([FILE_NAME])
  })

  it('opens the phone’s share sheet with the PDF file', async () => {
    const share = vi.fn(() => Promise.resolve())
    phoneCanShare(share)
    signedIn('owner')
    open('/#/bookings/b1')
    const dialog = await openVoucher()
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Share' }))
    expect(share).toHaveBeenCalledOnce()
    const data = (share.mock.calls[0] as unknown as [ShareData])[0]
    expect(data.files?.map((f) => [f.name, f.type])).toEqual([[FILE_NAME, 'application/pdf']])
    expect(clicked).toEqual([])
  })

  it('downloads instead when the browser refuses to share, and says so', async () => {
    phoneCanShare(() => Promise.reject(new DOMException('No', 'NotAllowedError')))
    signedIn('owner')
    open('/#/bookings/b1')
    const dialog = await openVoucher()
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Share' }))
    await waitFor(() => expect(clicked.map((a) => a.download)).toEqual([FILE_NAME]))
    expect(await screen.findByText(/PDF was downloaded instead/)).toBeInTheDocument()
  })

  it('does nothing more when the person closes the share sheet', async () => {
    phoneCanShare(() => Promise.reject(new DOMException('Closed', 'AbortError')))
    signedIn('owner')
    open('/#/bookings/b1')
    const dialog = await openVoucher()
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Share' }))
    await new Promise((r) => setTimeout(r, 0))
    expect(clicked).toEqual([])
  })

  it('offers Open PDF where there is no share sheet (plain HTTP, most computers)', async () => {
    signedIn('owner')
    open('/#/bookings/b1')
    const dialog = await openVoucher()
    const link = await within(dialog).findByRole('link', { name: 'Open PDF' })
    expect(link).toHaveAttribute('href', 'blob:voucher')
    expect(link).toHaveAttribute('target', '_blank')
    expect(within(dialog).queryByRole('button', { name: 'Share' })).not.toBeInTheDocument()
  })

  it('explains instead of a blank preview where PDFs cannot be shown (Android)', async () => {
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: false, configurable: true })
    signedIn('owner')
    open('/#/bookings/b1')
    const dialog = await openVoucher()
    expect(await within(dialog).findByText(/cannot show a PDF inside the app/)).toBeInTheDocument()
    expect(within(dialog).queryByTitle(/preview/)).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Download PDF' })).toBeInTheDocument()
  })

  it('shows what went wrong and tries again', async () => {
    signedIn('owner', {
      'GET /api/bookings/b1/voucher.pdf': [
        [500, { detail: 'The voucher could not be made.' }],
        pdf,
      ],
    })
    open('/#/bookings/b1')
    const dialog = await openVoucher()
    expect(await within(dialog).findByText('The voucher could not be made.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }))
    expect(await within(dialog).findByTitle(/preview/)).toBeInTheDocument()
  })

  it('has no voucher for a cancelled booking', async () => {
    signedIn('owner', {
      'GET /api/bookings/b1': [200, { ...BOOKING, status: 'cancelled' }],
    })
    open('/#/bookings/b1')
    const documents = await screen.findByRole('region', { name: 'Documents' })
    expect(within(documents).getByText(/Not available for a cancelled/)).toBeInTheDocument()
    expect(within(documents).queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('Vouchers in Money', () => {
  it('finds bookings by search and check-in date and opens their voucher', async () => {
    const calls = signedIn('owner', {
      'GET /api/bookings?tab=vouchers': [200, { bookings: [BOOKING], more: false }],
      'GET /api/bookings?tab=vouchers&q=asha': [200, { bookings: [BOOKING], more: false }],
      [`GET /api/bookings?tab=vouchers&q=asha&checkin_from=${TODAY}`]: [
        200,
        { bookings: [], more: false },
      ],
    })
    open('/#/money')
    await userEvent.click(await screen.findByRole('button', { name: 'Vouchers' }))
    expect(await screen.findByText('Asha Verma')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox'), 'asha')
    await waitFor(() =>
      expect(calls.map((c) => c.key)).toContain('GET /api/bookings?tab=vouchers&q=asha'),
    )
    await userEvent.type(screen.getByLabelText('Check-in from'), TODAY)
    expect(await screen.findByText('No vouchers found')).toBeInTheDocument()

    await userEvent.clear(screen.getByLabelText('Check-in from'))
    await userEvent.click(await screen.findByRole('button', { name: 'Open voucher' }))
    const dialog = await screen.findByRole('dialog', { name: 'Booking voucher' })
    expect(await within(dialog).findByTitle(/preview/)).toBeInTheDocument()
  })
})

describe('Business details in Settings', () => {
  it('lets the owner save them, sending empty fields as not set', async () => {
    const calls = signedIn('owner', { 'PATCH /api/business': [200, BUSINESS] })
    open('/#/settings')
    const card = await screen.findByRole('region', { name: 'Business details' })
    const website = await within(card).findByLabelText('Website')
    expect(website).toHaveValue('www.example.test')
    await userEvent.clear(website)
    await userEvent.type(within(card).getByLabelText('Instagram'), '@sample.stays')
    await userEvent.click(within(card).getByRole('button', { name: 'Save details' }))
    await waitFor(() =>
      expect(calls.filter((c) => c.key === 'PATCH /api/business').map((c) => c.body)).toEqual([
        {
          contact_phone: '+917440355400',
          contact_email: null,
          website: null,
          instagram: '@sample.stays',
          tagline: null,
          locations_line: null,
        },
      ]),
    )
    expect(await screen.findByText('Business details saved.')).toBeInTheDocument()
  })

  it('is not shown to other roles', async () => {
    const calls = signedIn('reception')
    open('/#/settings')
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Business details' })).not.toBeInTheDocument()
    expect(calls.map((c) => c.key)).not.toContain('GET /api/business')
  })
})
