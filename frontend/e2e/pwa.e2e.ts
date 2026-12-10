import { expect, test } from './support'

test.describe('installable app', () => {
  test('manifest, icons and iPhone tags are served', async ({ page, request }) => {
    await page.goto('/')
    const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
      display: string
      start_url: string
      icons: { src: string; sizes: string; purpose: string }[]
    }
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/')
    expect(manifest.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(
      expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']),
    )
    for (const icon of [...manifest.icons.map((i) => i.src), '/apple-touch-icon.png']) {
      const res = await request.get(icon)
      expect(res.status(), icon).toBe(200)
    }
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      'href',
      '/apple-touch-icon.png',
    )
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
      'content',
      'yes',
    )
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      'content',
      /viewport-fit=cover/,
    )
  })

  test('service worker keeps app files only, never API answers', async ({ page, browserName }) => {
    test.skip(
      browserName === 'webkit',
      'Playwright WebKit on Windows does not run service workers reliably; checked on a real iPhone instead.',
    )
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.evaluate(() => navigator.serviceWorker.ready)
    // A second load goes through the now-active worker.
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')
    const cached = await page.evaluate(async () => {
      const urls: string[] = []
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        urls.push(...(await cache.keys()).map((r) => new URL(r.url).pathname))
      }
      return urls
    })
    expect(cached.some((u) => u.startsWith('/assets/'))).toBe(true)
    expect(cached.filter((u) => u.startsWith('/api/'))).toEqual([])
  })

  test('first screen on a slow 4G phone connection', async ({ page, browserName }, info) => {
    test.skip(
      browserName !== 'chromium' || info.project.name !== 'android-small',
      'Measured once, on the small Android size',
    )
    const cdp = await page.context().newCDPSession(page)
    // Lighthouse's "slow 4G": 1.6 Mbit/s down, 750 kbit/s up, 150 ms round trip. Cold cache.
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    })
    const started = Date.now()
    await page.goto('/#/overview')
    await expect(page.locator('.kpi', { hasText: 'Open bookings' })).toBeVisible()
    await expect(
      page.locator('.kpi', { hasText: 'Open bookings' }).locator('.kpi-figure'),
    ).toHaveText(/^\d+$/)
    const ms = Date.now() - started
    console.log(`[metric] ${info.project.name} · Overview with figures on slow 4G, cold: ${ms} ms`)
    info.annotations.push({ type: 'metric', description: `Overview on slow 4G, cold: ${ms} ms` })
    expect(ms).toBeLessThan(3000)
  })
})
