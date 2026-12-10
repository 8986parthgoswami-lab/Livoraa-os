import { test as base, expect, type Locator, type Page } from '@playwright/test'

export const ROLES = ['owner', 'reception'] as const
export type Role = (typeof ROLES)[number]

export const authFile = (project: string, role: Role) => `e2e/.auth/${project}-${role}.json`

/** `test.use({ role: 'reception' })` signs the page in as that fake person. */
export const test = base.extend<{ role: Role }>({
  role: ['owner', { option: true }],
  storageState: async ({ role }, use, testInfo) => {
    await use(authFile(testInfo.project.name, role))
  },
})
export { expect }

/** Phones and portrait tablets get the bottom tab bar (CSS breakpoint 900px). */
export const hasTabBar = (page: Page) => (page.viewportSize()?.width ?? 0) <= 900

/**
 * Counts taps the way a person would make them: every press of a button, chip or field counts
 * once. Typing itself is not counted. Also measures the time from start to `done()`.
 */
export function counter() {
  let taps = 0
  const started = Date.now()
  return {
    async tap(target: Locator) {
      taps += 1
      await target.click()
    },
    /** Taps a field, then types into it. */
    async type(target: Locator, text: string) {
      taps += 1
      await target.click()
      await target.fill(text)
    },
    done(label: string) {
      const ms = Date.now() - started
      test
        .info()
        .annotations.push({ type: 'metric', description: `${label}: ${taps} taps, ${ms} ms` })
      console.log(`[metric] ${test.info().project.name} · ${label}: ${taps} taps, ${ms} ms`)
      return { taps, ms }
    },
    get taps() {
      return taps
    },
  }
}

/** Opens a quick action the shortest way on this screen: the + tab, or the Overview tile. */
export async function openQuick(
  page: Page,
  count: ReturnType<typeof counter>,
  action: 'Add booking' | 'Block dates',
) {
  if (hasTabBar(page)) {
    await count.tap(
      page.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: 'Quick actions' }),
    )
    await count.tap(
      page
        .getByRole('dialog', { name: 'Quick actions' })
        .getByRole('button', { name: new RegExp(action) }),
    )
  } else {
    await page.goto('/#/overview')
    await count.tap(
      page.getByRole('navigation', { name: 'Quick actions' }).getByRole('button', { name: action }),
    )
  }
}

/** Elements a finger has to hit, which are visible and smaller than `min` points. */
export async function smallTargets(page: Page, min: number) {
  return page.evaluate((min) => {
    const selector = [
      'button',
      'a.btn',
      'a.tab',
      'a.nav-item',
      '.chip > span',
      'select',
      'input:not([type=radio]):not([type=checkbox]):not([type=hidden])',
      'summary',
    ].join(',')
    const found: string[] = []
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      const box = el.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) continue
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden') continue
      // Inside a closed dialog or a hidden part of the page.
      if (el.closest('[hidden], dialog:not([open])')) continue
      if (box.height < min || box.width < min) {
        const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? ''
        found.push(
          `${el.tagName.toLowerCase()}.${el.className} "${name}" ${Math.round(box.width)}×${Math.round(box.height)}`,
        )
      }
    }
    return found
  }, min)
}

/** True when the page can be dragged sideways. */
export async function scrollsSideways(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
}
