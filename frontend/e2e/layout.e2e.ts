import { expect, hasTabBar, scrollsSideways, smallTargets, test } from './support'

const SCREENS = [
  'overview',
  'calendar',
  'bookings',
  'money',
  'properties',
  'units',
  'team',
  'activity',
  'settings',
]
// Apple's minimum is 44 points; the proposal promises 48 on touch screens for our controls.
const MIN_TARGET = 48

test.describe('layout on every screen', () => {
  for (const screen of SCREENS) {
    test(`${screen}: no sideways scrolling; buttons big enough to tap`, async ({ page }) => {
      await page.goto(`/#/${screen}`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      // Let lists and figures load before measuring.
      await page.waitForLoadState('networkidle')
      expect(await scrollsSideways(page)).toBe(false)

      const tabs = page.getByRole('navigation', { name: 'Tabs' })
      if (hasTabBar(page)) {
        await expect(tabs).toBeVisible()
        const small = await smallTargets(page, MIN_TARGET)
        // Known limit: the 7-day calendar grid (PRD 3.3) has day cells narrower than 48 points on
        // phones. They stay at least 36 wide and 48 tall, and the date can be changed in the form.
        expect(small.filter((s) => !s.startsWith('button.cal-cell'))).toEqual([])
        const cells = await page
          .locator('button.cal-cell')
          .evaluateAll((els) =>
            els.map((e) => e.getBoundingClientRect()).map((b) => [b.width, b.height]),
          )
        for (const [w, h] of cells) {
          expect(w).toBeGreaterThanOrEqual(36)
          expect(h).toBeGreaterThanOrEqual(48)
        }
        // Nothing at the end of the page hides behind the tab bar.
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        const bar = await tabs.boundingBox()
        const last = await page.locator('main > *').last().boundingBox()
        if (bar && last) expect(last.y + last.height).toBeLessThanOrEqual(bar.y + 1)
      } else {
        await expect(tabs).toBeHidden()
        await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      }
    })
  }

  test('large money figures never push the page sideways', async ({ page }) => {
    await page.goto('/#/overview')
    await expect(page.locator('.kpi-money').first()).toContainText('₹')
    await page.waitForLoadState('networkidle')
    // Lakhs of rupees in every money card (as after a busy day across properties).
    await page.evaluate(() => {
      for (const e of document.querySelectorAll('.kpi-money .kpi-value')) {
        e.textContent = '₹12,34,567.00'
      }
    })
    expect(await scrollsSideways(page)).toBe(false)
    if (hasTabBar(page)) {
      await page
        .getByRole('navigation', { name: 'Tabs' })
        .getByRole('button', { name: 'Quick actions' })
        .click({ timeout: 5000 })
      await expect(page.getByRole('dialog', { name: 'Quick actions' })).toBeVisible()
    }
  })

  test('quick booking form: fits, big targets, Save always visible', async ({ page }) => {
    await page.goto('/#/overview')
    await page
      .getByRole('navigation', { name: 'Quick actions' })
      .getByRole('button', { name: 'Add booking' })
      .click()
    const form = page.getByRole('dialog', { name: 'New booking' })
    await expect(form.locator('.chip').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(await scrollsSideways(page)).toBe(false)
    if (hasTabBar(page)) expect(await smallTargets(page, MIN_TARGET)).toEqual([])
    // Both date fields are full-size, filled in and side by side or stacked, never squashed.
    for (const label of ['Check-in', 'Check-out']) {
      const field = form.getByLabel(label)
      await expect(field).not.toHaveValue('')
      const box = (await field.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(hasTabBar(page) ? MIN_TARGET : 40)
      expect(box.width).toBeGreaterThanOrEqual(130)
    }
    const save = form.getByRole('button', { name: 'Save booking' })
    await expect(save).toBeInViewport()
    // Scroll the form to the end: the button is still there.
    await form.locator('.editor-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(save).toBeInViewport()
    // On phones the form fills the screen. (On tablets it is a centred window; the page behind
    // cannot be tapped while it is open either way.)
    const size = page.viewportSize()!
    if (size.width <= 640) {
      const box = await form.boundingBox()
      expect(box?.width).toBeGreaterThanOrEqual(size.width - 1)
    }
  })

  for (const [action, title, button] of [
    ['Record payment', 'Record payment', ''],
    ['Add expense', 'Add expense', 'Save expense'],
  ] as const) {
    test(`${title.toLowerCase()} form: fits, big targets`, async ({ page }) => {
      await page.goto('/#/overview')
      await page
        .getByRole('navigation', { name: 'Quick actions' })
        .getByRole('button', { name: action })
        .click()
      const form = page.getByRole('dialog', { name: title })
      await expect(form.getByRole('heading', { name: title })).toBeVisible()
      await page.waitForLoadState('networkidle')
      expect(await scrollsSideways(page)).toBe(false)
      if (hasTabBar(page)) expect(await smallTargets(page, MIN_TARGET)).toEqual([])
      if (button) await expect(form.getByRole('button', { name: button })).toBeInViewport()
    })
  }
})
