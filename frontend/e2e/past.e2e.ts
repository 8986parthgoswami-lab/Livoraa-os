import { counter, day, expect, HEADERS, makeBooking, openQuick, test } from './support'

// Owner decision 2026-12-10: stays may be entered up to two years late, with separate check-in
// and check-out fields, labelled "Past stay — entered late" and kept out of Upcoming.
// Only past stays are made here, so the open-bookings figures of other tests do not change.

test.describe.serial('past stays entered late', () => {
  test('entered with the two date fields, labelled, and listed with past stays', async ({
    page,
  }) => {
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const count = counter()
    await openQuick(page, count, 'Add booking')
    const form = page.getByRole('dialog', { name: 'New booking' })
    const checkIn = form.getByLabel('Check-in')
    const checkOut = form.getByLabel('Check-out')
    // On the phone these are the system date pickers; here the picked value is typed in.
    expect(await checkIn.getAttribute('type')).toBe('date')
    await count.type(checkIn, day(-100))
    await count.type(checkOut, day(-98))
    await expect(form.getByText(/^Past stay — entered late/)).toBeVisible()
    await count.tap(form.locator('.chip', { hasText: 'Garden House' }))
    // A past date does not make a unit unavailable.
    await expect(form.getByRole('radio', { name: /Suite/ })).toBeEnabled()
    await count.tap(form.locator('.chip', { hasText: 'Suite' }))
    await count.type(form.getByLabel('Guest name'), 'Late Entry Guest')
    await count.tap(form.getByRole('button', { name: 'Save booking' }))
    await expect(form.getByText(/Booking LV-\d+ added/)).toBeVisible()
    await expect(form.getByText('Past stay — entered late')).toBeVisible()
    count.done('Past stay entered late (both dates chosen)')

    await form.getByRole('link', { name: 'Open booking' }).click()
    await expect(page.getByRole('heading', { name: 'Late Entry Guest' })).toBeVisible()
    await expect(page.getByText('Past stay — entered late')).toBeVisible()
    // When it was entered is shown apart from the stay dates.
    const year = new Date().getFullYear().toString()
    await expect(page.locator('.facts div', { hasText: 'Entered' })).toContainText(year)

    await page.goto('/#/bookings')
    await expect(page.getByRole('heading', { name: 'Bookings' })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expect(page.getByRole('link', { name: 'Late Entry Guest' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Completed' }).click()
    await expect(page.getByRole('link', { name: 'Late Entry Guest' })).toBeVisible()
    await expect(page.getByText('Past stay — entered late').first()).toBeVisible()
  })

  test('a unit taken in the past shows as Booked, apart from the past-stay note', async ({
    page,
  }) => {
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await openQuick(page, counter(), 'Add booking')
    const form = page.getByRole('dialog', { name: 'New booking' })
    await form.getByLabel('Check-in').fill(day(-99))
    await form.getByLabel('Check-out').fill(day(-97))
    await form.locator('.chip', { hasText: 'Garden House' }).click()
    await expect(form.getByRole('radio', { name: /Suite.*Booked/ })).toBeDisabled()
    await expect(form.getByRole('radio', { name: /101/ })).toBeEnabled()
    await expect(form.getByText(/^Past stay — entered late/)).toBeVisible()
    // The server refuses the overlap whatever the screen shows.
    const props = (await (await page.request.get('/api/properties')).json()) as {
      id: string
      name: string
    }[]
    const garden = props.find((p) => p.name === 'Garden House')!
    const units = (await (await page.request.get(`/api/properties/${garden.id}/units`)).json()) as {
      id: string
      name: string
    }[]
    const res = await page.request.post('/api/bookings', {
      headers: HEADERS,
      data: {
        property_id: garden.id,
        unit_id: units.find((u) => u.name === 'Suite')!.id,
        start_date: day(-99),
        end_date: day(-97),
        guest_name: 'Clash',
        guests_count: 1,
        source: 'direct',
      },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(409)
  })

  test('dates of a past stay can be changed; check-out must stay after check-in', async ({
    page,
  }) => {
    const id = await makeBooking(page, {
      property: 'River Flat',
      unit: 'Whole flat',
      start: -200,
      end: -198,
      guest: 'Edit Dates Guest',
    })
    await page.goto(`/#/bookings/${id}`)
    await page.getByRole('button', { name: 'Edit' }).click()
    const form = page.getByRole('dialog', { name: /Edit booking/ })
    await form.getByLabel('Check-in').fill(day(-205))
    await form.getByLabel('Check-out').fill(day(-206))
    await form.getByRole('button', { name: /Save/ }).click()
    await expect(form).toBeVisible()
    await form.getByLabel('Check-out').fill(day(-203))
    await form.getByRole('button', { name: /Save/ }).click()
    await expect(form).toBeHidden()
    await expect(page.getByText(/2 nights/).first()).toBeVisible()
    const saved = (await (await page.request.get(`/api/bookings/${id}`)).json()) as {
      start_date: string
      end_date: string
    }
    expect([saved.start_date, saved.end_date]).toEqual([day(-205), day(-203)])
  })
})
