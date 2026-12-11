import { counter, expect, hasTabBar, makeBooking, openQuick, test } from './support'

// Milestone 4B budgets (docs/PROPOSAL_MOBILE_VOUCHERS_QUICK_OPS.md section 7.2). Typing is not
// counted; tapping into a field is. Only past stays are booked, so other tests' figures hold.
const PAYMENT_TAPS = 4
const EXPENSE_TAPS = 5

/** "₹6,000.00" as a number. */
const amount = (text: string | null) => Number((text ?? '').replace(/[^\d.]/g, ''))

test.describe.serial('owner: money', () => {
  test('payment of the full balance in four taps', async ({ page }) => {
    await makeBooking(page, {
      property: 'Garden House',
      unit: '102',
      start: -40,
      end: -38,
      total: '6000',
      guest: 'Pay Guest',
    })
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const count = counter()
    await openQuick(page, count, 'Record payment')
    const form = page.getByRole('dialog', { name: 'Record payment' })
    await count.tap(form.getByRole('button', { name: /Pay Guest/ }))
    await expect(form.getByLabel('Amount in ₹')).toHaveValue('6000')
    await count.tap(form.getByRole('button', { name: 'Save payment' }))
    await expect(form.getByText(/₹6,000\.00 recorded for LV-\d+/)).toBeVisible()
    await expect(form.getByText('Paid in full')).toBeVisible()
    const { taps } = count.done('Record payment (full balance)')
    expect(taps).toBeLessThanOrEqual(PAYMENT_TAPS)
  })

  test('partial and multiple payments keep amount, received and balance apart', async ({
    page,
  }) => {
    const id = await makeBooking(page, {
      property: 'River Flat',
      unit: 'Whole flat',
      start: -50,
      end: -47,
      total: '9000',
      guest: 'Part Guest',
    })
    await page.goto(`/#/bookings/${id}`)
    const card = page.locator('section', { has: page.getByRole('heading', { name: 'Money' }) })
    await expect(card.locator('.money-sum div', { hasText: 'Balance' })).toContainText('₹9,000.00')

    await page.getByRole('button', { name: 'Record payment' }).click()
    let form = page.getByRole('dialog', { name: 'Record payment' })
    await form.getByLabel('Amount in ₹').fill('4000')
    await form.getByRole('radio', { name: 'Cash' }).check({ force: true })
    await form.getByRole('button', { name: 'Save payment' }).click()
    await expect(form.getByText(/₹4,000\.00 recorded/)).toBeVisible()
    await form.getByRole('button', { name: 'Close' }).first().click()

    await expect(card.locator('.money-sum div', { hasText: 'Received' })).toContainText('₹4,000.00')
    await expect(card.locator('.money-sum div', { hasText: 'Balance' })).toContainText('₹5,000.00')
    await expect(card.locator('.money-sum div', { hasText: 'Booking amount' })).toContainText(
      '₹9,000.00',
    )

    await page.getByRole('button', { name: 'Record payment' }).click()
    form = page.getByRole('dialog', { name: 'Record payment' })
    await expect(form.getByLabel('Amount in ₹')).toHaveValue('5000')
    await form.getByRole('button', { name: 'Save payment' }).click()
    await expect(form.getByText('Paid in full')).toBeVisible()
    await form.getByRole('button', { name: 'Close' }).first().click()
    await expect(card.locator('.money-list li')).toHaveCount(2)
    await expect(card.locator('.money-sum div', { hasText: 'Balance' })).toContainText(
      'Paid in full',
    )
    await expect(card.locator('.money-sum div', { hasText: 'Net to you' })).toContainText(
      '₹9,000.00',
    )
  })

  test('the same payment twice needs a yes; voiding takes it out of every total', async ({
    page,
  }) => {
    const id = await makeBooking(page, {
      property: 'Garden House',
      unit: '101',
      start: -60,
      end: -58,
      total: '3000',
      guest: 'Twice Guest',
    })
    for (const second of [false, true]) {
      await page.goto(`/#/bookings/${id}`)
      await page.getByRole('button', { name: 'Record payment' }).click()
      const form = page.getByRole('dialog', { name: 'Record payment' })
      await form.getByLabel('Amount in ₹').fill('1000')
      await form.getByRole('button', { name: 'Save payment' }).click()
      if (second) {
        await expect(form.getByText(/already recorded for LV-\d+/)).toBeVisible()
        await form.getByRole('button', { name: 'Yes, record it' }).click()
      }
      await expect(form.getByText(/₹1,000\.00 recorded/)).toBeVisible()
      await form.getByRole('button', { name: 'Close' }).first().click()
      await expect(form).toBeHidden()
    }

    await page.goto('/#/money')
    await expect(page.getByRole('heading', { name: 'Money' })).toBeVisible()
    const gross = page.locator('.money-totals div', { hasText: 'Gross received' }).locator('dd')
    await expect(gross).not.toHaveText('—')
    const before = amount(await gross.textContent())
    const row = page.locator('.money-list li', { hasText: 'Twice Guest' }).first()
    await row.getByRole('button', { name: 'Void' }).click()
    const dialog = page.getByRole('dialog', { name: /Void/ })
    await dialog.getByLabel('Reason').fill('Recorded twice')
    await dialog.getByRole('button', { name: 'Void entry' }).click()
    await expect(page.getByText(/Voided by .*: Recorded twice/)).toBeVisible()
    await expect.poll(async () => amount(await gross.textContent())).toBe(before - 1000)

    // Overview's "money in today" agrees with the Money screen (no channel commission here).
    await page.goto('/#/overview')
    const moneyIn = page.locator('.kpi', { hasText: 'Money in today' }).locator('.kpi-value')
    await expect.poll(async () => amount(await moneyIn.textContent())).toBe(before - 1000)
  })

  test('expense in five taps once the property is remembered', async ({ page }) => {
    for (const [round, note] of [
      [1, 'first time: property chosen'],
      [2, 'property remembered'],
    ] as const) {
      await page.goto('/#/overview')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const count = counter()
      await openQuick(page, count, 'Add expense')
      const form = page.getByRole('dialog', { name: 'Add expense' })
      await count.type(form.getByLabel('Amount in ₹'), round === 1 ? '450' : '120')
      await count.tap(form.locator('.chip', { hasText: round === 1 ? 'Laundry' : 'Utilities' }))
      if (round === 1) await count.tap(form.locator('.chip', { hasText: 'Garden House' }))
      else await expect(form.getByRole('radio', { name: 'Garden House' })).toBeChecked()
      await count.tap(form.getByRole('button', { name: 'Save expense' }))
      await expect(page.getByText(/Expense of ₹[\d,.]+ added/)).toBeVisible()
      const { taps } = count.done(`Add expense (${note})`)
      if (round === 2) expect(taps).toBeLessThanOrEqual(EXPENSE_TAPS)
    }
    await page.goto('/#/money')
    await page.getByRole('button', { name: 'Expenses' }).click()
    await expect(page.locator('.money-totals')).toContainText('₹570.00')
  })
})

test.describe('reception: money', () => {
  test.use({ role: 'reception' })

  test('records guest payments only; no expenses, no Money screen, no commission', async ({
    page,
  }) => {
    const id = await makeBooking(page, {
      property: 'Garden House',
      unit: '101',
      start: -80,
      end: -78,
      total: '2000',
      guest: 'Desk Guest',
    })
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('.kpi', { hasText: 'Money in today' })).toHaveCount(0)
    if (hasTabBar(page)) {
      await page
        .getByRole('navigation', { name: 'Tabs' })
        .getByRole('button', { name: 'Quick actions' })
        .click()
      const sheet = page.getByRole('dialog', { name: 'Quick actions' })
      await expect(sheet.getByRole('button', { name: /Record payment/ })).toBeVisible()
      await expect(sheet.getByRole('button', { name: /Add expense/ })).toHaveCount(0)
      await sheet.getByRole('button', { name: 'Close' }).click()
    } else {
      const row = page.getByRole('navigation', { name: 'Quick actions' })
      await expect(row.getByRole('button', { name: 'Record payment' })).toBeVisible()
      await expect(row.getByRole('button', { name: 'Add expense' })).toHaveCount(0)
      await expect(page.getByRole('navigation', { name: 'Main' })).not.toContainText('Money')
    }
    expect((await page.request.get('/api/money/today')).status()).toBe(403)

    await page.goto(`/#/bookings/${id}`)
    await page.getByRole('button', { name: 'Record payment' }).click()
    const form = page.getByRole('dialog', { name: 'Record payment' })
    await expect(form.getByLabel('Amount in ₹')).toHaveValue('2000')
    await expect(form.getByText('What is it?')).toHaveCount(0)
    await form.getByRole('button', { name: 'Save payment' }).click()
    await expect(form.getByText('Paid in full')).toBeVisible()
    await form.getByRole('button', { name: 'Close' }).first().click()
    const card = page.locator('section', { has: page.getByRole('heading', { name: 'Money' }) })
    await expect(card.locator('.money-list li')).toHaveCount(1)
    await expect(card.getByText('Commission')).toHaveCount(0)
    await expect(card.getByRole('button', { name: 'Void' })).toHaveCount(0)
  })
})
