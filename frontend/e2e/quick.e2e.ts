import { counter, expect, hasTabBar, openQuick, test } from './support'

// Acceptance budgets from docs/PROPOSAL_MOBILE_VOUCHERS_QUICK_OPS.md section 7.2, for the parts
// built in Milestone 4A. Typing is not counted; tapping into a field is.
const BOOKING_TAPS = 8

test.describe.serial('owner: quick add booking', () => {
  test('first booking from Home, on one screen', async ({ page }) => {
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E')
    const count = counter()
    await openQuick(page, count, 'Add booking')
    const form = page.getByRole('dialog', { name: 'New booking' })
    // The main button stays on screen without scrolling, on every size.
    await expect(form.getByRole('button', { name: 'Save booking' })).toBeInViewport()
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
    await expect(form.getByLabel('Check-in')).toHaveValue(today)

    await count.tap(form.locator('.chip', { hasText: 'Garden House' }))
    await count.tap(form.locator('.chip', { hasText: '101' }))
    await expect(form.getByLabel(/Total for the stay/)).toHaveValue('2500')
    await count.type(form.getByLabel('Guest name'), 'Asha Verma')
    await count.type(form.getByLabel('Phone (optional)'), '9876543210')
    await count.tap(form.getByRole('button', { name: 'Save booking' }))
    await expect(form.getByText(/Booking LV-\d+ added/)).toBeVisible()
    const { taps } = count.done('Quick add booking (first time)')
    expect(taps).toBeLessThanOrEqual(BOOKING_TAPS)

    await form.getByRole('link', { name: 'Open booking' }).click()
    await expect(page.getByRole('heading', { name: 'Asha Verma' })).toBeVisible()

    // Second booking on the same phone: the property is remembered and 101 is taken tonight.
    // (Same browser session on purpose: remembered choices live on the device.)
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    {
      const count = counter()
      await openQuick(page, count, 'Add booking')
      const form = page.getByRole('dialog', { name: 'New booking' })
      await expect(form.getByRole('radio', { name: 'Garden House' })).toBeChecked()
      await expect(form.getByRole('radio', { name: /101.*Booked/ })).toBeDisabled()
      await count.tap(form.locator('.chip', { hasText: '102' }))
      await count.tap(form.locator('.chip', { hasText: 'Airbnb' }))
      await count.type(form.getByLabel('Guest name'), 'Ravi Kumar')
      await count.tap(form.getByRole('button', { name: 'Save booking' }))
      await expect(form.getByText(/Booking LV-\d+ added/)).toBeVisible()
      const { taps } = count.done('Quick add booking (remembered property)')
      expect(taps).toBeLessThanOrEqual(BOOKING_TAPS)
      await form.getByRole('button', { name: 'Close' }).click()

      // The open screen updated itself, with no reload.
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(
        page.locator('.kpi', { hasText: 'Open bookings' }).locator('.kpi-figure'),
      ).toHaveText('2')
    }
  })
})

test.describe.serial('owner: what the bookings changed', () => {
  test('both stays are on the calendar and in the bookings list', async ({ page }) => {
    await page.goto('/#/calendar')
    await expect(page.getByRole('link', { name: /101: Asha Verma/ })).toBeVisible()
    await expect(page.getByRole('link', { name: /102: Ravi Kumar/ })).toBeVisible()
    await page.goto('/#/bookings')
    await expect(page.getByRole('link', { name: 'Asha Verma' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Ravi Kumar' })).toBeVisible()
  })

  test('the server refuses a second booking of 101 tonight', async ({ page }) => {
    // The screen's "Booked" label is only a hint; the API and database decide.
    const headers = { 'X-Livoraa-Request': '1' }
    const properties = (await (await page.request.get('/api/properties')).json()) as {
      id: string
      name: string
    }[]
    const garden = properties.find((p) => p.name === 'Garden House')!
    const units = (await (await page.request.get(`/api/properties/${garden.id}/units`)).json()) as {
      id: string
      name: string
    }[]
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000)
      .toISOString()
      .slice(0, 10)
    const res = await page.request.post('/api/bookings', {
      headers,
      data: {
        property_id: garden.id,
        unit_id: units.find((u) => u.name === '101')!.id,
        start_date: today,
        end_date: tomorrow,
        guest_name: 'Clash Test',
        guests_count: 1,
        source: 'direct',
      },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(409)
  })

  test('block dates from Quick Actions', async ({ page }) => {
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const count = counter()
    await openQuick(page, count, 'Block dates')
    const form = page.getByRole('dialog', { name: 'Block dates' })
    await form.getByLabel('Property').selectOption({ label: 'Garden House' })
    await form.getByLabel('Unit').selectOption({ label: 'Suite' })
    const from = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
    const to = new Date(Date.now() + 22 * 86_400_000).toISOString().slice(0, 10)
    await form.getByLabel('Check-in').fill(from)
    await form.getByLabel('Check-out').fill(to)
    await form.getByLabel('Reason').fill('Painting')
    await form.getByRole('button', { name: 'Block dates' }).click()
    await expect(page.getByText('Dates blocked.')).toBeVisible()
    count.done('Block dates (menu only, form taps not counted)')
  })
})

test.describe('reception', () => {
  test.use({ role: 'reception' })

  test('adds a booking in their one property; cannot block dates', async ({ page }) => {
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    if (hasTabBar(page)) {
      await page
        .getByRole('navigation', { name: 'Tabs' })
        .getByRole('button', { name: 'Quick actions' })
        .click()
      const sheet = page.getByRole('dialog', { name: 'Quick actions' })
      await expect(sheet.getByRole('button', { name: /Block dates/ })).toHaveCount(0)
      await sheet.getByRole('button', { name: 'Close' }).click()
    } else {
      await expect(
        page
          .getByRole('navigation', { name: 'Quick actions' })
          .getByRole('button', { name: 'Block dates' }),
      ).toHaveCount(0)
    }
    const count = counter()
    await openQuick(page, count, 'Add booking')
    const form = page.getByRole('dialog', { name: 'New booking' })
    // Only one property is assigned, so there is nothing to choose.
    await expect(form.getByRole('group', { name: 'Property' })).toHaveCount(0)
    await count.tap(form.locator('.chip', { hasText: 'Suite' }))
    await count.type(form.getByLabel('Guest name'), 'Meera Joshi')
    await count.tap(form.getByRole('button', { name: 'Save booking' }))
    await expect(form.getByText(/Booking LV-\d+ added/)).toBeVisible()
    const { taps } = count.done('Quick add booking (reception, one property)')
    expect(taps).toBeLessThanOrEqual(BOOKING_TAPS)
  })
})
