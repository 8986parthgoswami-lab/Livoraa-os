import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import {
  expect,
  hasTabBar,
  HEADERS,
  makeBooking,
  scrollsSideways,
  smallTargets,
  test,
} from './support'

// Booking vouchers: a real PDF from the API, opened from the booking and from Money. Only past
// stays are booked (fake guests, test database), so other tests' figures hold.
const MIN_TARGET = 48

/** Downloads the voucher from the open voucher sheet and returns the file's name and bytes. */
async function download(page: Page) {
  const sheet = page.getByRole('dialog', { name: 'Booking voucher' })
  const waiting = page.waitForEvent('download')
  await sheet.getByRole('button', { name: 'Download PDF' }).click()
  const file = await waiting
  const path = await file.path()
  return { name: file.suggestedFilename(), bytes: await readFile(path) }
}

test.describe.serial('owner: booking voucher', () => {
  test('from the booking: preview, download a real PDF, share or open', async ({ page }) => {
    const id = await makeBooking(page, {
      property: 'Garden House',
      unit: 'Suite',
      start: -90,
      end: -88,
      total: '4500',
      guest: 'Voucher Guest',
    })
    const pay = await page.request.post(`/api/bookings/${id}/payments`, {
      headers: HEADERS,
      data: { amount: '2000', mode: 'upi', client_key: crypto.randomUUID() },
    })
    expect(pay.status()).toBe(201)

    await page.goto(`/#/bookings/${id}`)
    const documents = page.getByRole('region', { name: 'Documents' })
    await expect(documents.getByText('Booking voucher')).toBeVisible()
    await documents.getByRole('button', { name: 'Open voucher' }).click()
    const sheet = page.getByRole('dialog', { name: 'Booking voucher' })
    await expect(sheet.getByText(/LV-\d+ · Voucher Guest/)).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Download PDF' })).toBeVisible()
    // Share where this browser has a share sheet for files; otherwise Open PDF. Not pressed:
    // the system share sheet is outside the page.
    await expect(
      sheet
        .getByRole('button', { name: 'Share' })
        .or(sheet.getByRole('link', { name: 'Open PDF' })),
    ).toBeVisible()
    expect(await scrollsSideways(page)).toBe(false)
    if (hasTabBar(page)) expect(await smallTargets(page, MIN_TARGET)).toEqual([])

    const { name, bytes } = await download(page)
    expect(name).toMatch(/-voucher-LV-\d+\.pdf$/)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(5_000)
  })

  test('from Money: find the voucher by guest and download it', async ({ page }) => {
    await page.goto('/#/money')
    await page.getByRole('button', { name: 'Vouchers' }).click()
    await page.getByRole('searchbox').fill('Voucher Guest')
    const row = page.locator('.money-list li', { hasText: 'Voucher Guest' })
    await expect(row).toHaveCount(1)
    expect(await scrollsSideways(page)).toBe(false)
    if (hasTabBar(page)) expect(await smallTargets(page, MIN_TARGET)).toEqual([])
    await row.getByRole('button', { name: 'Open voucher' }).click()
    const { bytes } = await download(page)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  })
})

test.describe('reception: booking voucher', () => {
  test.use({ role: 'reception' })

  test('opens and downloads vouchers of its own property', async ({ page }) => {
    const id = await makeBooking(page, {
      property: 'Garden House',
      unit: '101',
      start: -95,
      end: -94,
      guest: 'Desk Voucher Guest',
    })
    await page.goto(`/#/bookings/${id}`)
    await page
      .getByRole('region', { name: 'Documents' })
      .getByRole('button', { name: 'Open voucher' })
      .click()
    const { bytes } = await download(page)
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  })
})
