import { test, expect, type Page } from '@playwright/test'
import { preview, type PreviewServer } from 'vite'
let server: PreviewServer
const url = 'http://127.0.0.1:4194'
test.beforeAll(async () => {
  server = await preview({
    preview: { host: '127.0.0.1', port: 4194, strictPort: true },
  })
})
test.afterAll(async () => {
  await server?.close()
})

async function edit(p: Page, name: string, sport: string, code: string) {
  await p.click('#athlete')
  await p.fill('#nickname', name)
  await p.selectOption('#sport', sport)
  await p.fill('#search', code)
  await p.selectOption('#country', code)
  await p.selectOption('#hair', 'Bun')
  await p.selectOption('#model', 'Female')
  await p.click('#confirm')
}
test('mobile and desktop customization, preview, cancellation, preferences and reload', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 375, height: 740 })
  await page.goto(url)
  await page.click('#settings')
  await page.check('#reduced')
  await page.check('#contrast')
  await page.click('#preferences form button')
  await page.click('#athlete')
  await expect(page.locator('#nation')).toContainText('BHR')
  await expect
    .poll(() =>
      page
        .locator('#nation img')
        .evaluate((i: HTMLImageElement) => i.naturalWidth),
    )
    .toBeGreaterThan(0)
  await expect
    .poll(() =>
      page.locator('#preview').evaluate((c: HTMLCanvasElement) => c.width),
    )
    .not.toBe(300)
  const before = await page.locator('#preview').screenshot()
  await page.click('#turn-left')
  expect((await page.locator('#preview').screenshot()).equals(before)).toBe(
    false,
  )
  for (const sport of ['SL3', 'SL4', 'SU5', 'SH6', 'WH1', 'WH2']) {
    await page.selectOption('#sport', sport)
    await expect(page.locator('#class-tag')).toHaveText(sport)
    await expect(page.locator('#row-wheel')).toBeVisible({
      visible: sport.startsWith('WH'),
    })
  }
  await page.fill('#nickname', 'Noor')
  await page.selectOption('#model', 'Female')
  await page.selectOption('#hair', 'Ponytail')
  for (const key of ['skin', 'jersey', 'frame', 'wheel', 'racket'])
    await page
      .locator('#row-' + key + ' input')
      .nth(2)
      .check()
  await page.fill('#search', 'Bahrain')
  await page.click('#confirm')
  await page.reload()
  await page.setViewportSize({ width: 1200, height: 750 })
  await page.click('#athlete')
  await expect(page.locator('#nickname')).toHaveValue('Noor')
  await expect(page.locator('#sport')).toHaveValue('WH2')
  await expect(page.locator('#model')).toHaveValue('Female')
  await expect(page.locator('#hair')).toHaveValue('Ponytail')
  for (const key of ['skin', 'jersey', 'frame', 'wheel', 'racket'])
    await expect(page.locator('#row-' + key + ' input').nth(2)).toBeChecked()
  await page.selectOption('#sport', 'SH6')
  await page.click('#discard')
  await expect(page.locator('#badge')).toHaveText('WH2')
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('pbc.profile.v1')!),
  )
  expect(saved.id).toBeTruthy()
  expect(saved.accessibility.contrast).toBe('true')
  await page.click('#play')
  await page.click('#start')
  await expect(page.locator('#mode')).toContainText('Noor')
  await expect(page.locator('#mode')).toContainText('BHR')
  expect(errors).toEqual([])
})
test('custom LAN athletes, incompatible class correction, scoring and rematch', async ({
  browser,
}) => {
  test.setTimeout(150000)
  const host = await browser.newPage({
    viewport: { width: 760, height: 520 },
    reducedMotion: 'reduce',
  })
  const guest = await browser.newPage({
    viewport: { width: 760, height: 520 },
    reducedMotion: 'reduce',
  })
  try {
    await host.goto(url)
    await guest.goto(url)
    await edit(host, 'Noor', 'SL4', 'BHR')
    await host.click('#lan')
    await host.selectOption('#lan-format', 'quick')
    await host.click('#lan-host')
    await expect(host.locator('#lan-code')).toHaveText(/^[A-F0-9]{6}$/)
    const code = await host.innerText('#lan-code')
    await guest.click('#lan')
    await guest.fill('#lan-input', code)
    await guest.click('#lan-join')
    await expect(guest.locator('#lan-status')).toContainText('SL4')
    await guest.click('#lan-back')
    await edit(guest, 'Leo', 'SL4', 'ITA')
    await guest.click('#lan')
    await guest.fill('#lan-input', code)
    await guest.click('#lan-join')
    for (const p of [host, guest]) {
      await expect(p.locator('#mode')).toContainText('Noor')
      await expect(p.locator('#mode')).toContainText('ITA')
    }
    for (let i = 0; i < 5; i++) {
      // Scored LAN rooms use the open court: the serve button reads Short serve.
      await expect(host.locator('#swing')).toHaveText('Short serve', {
        timeout: 15000,
      })
      await host.click('#swing')
      await expect(host.locator('#point0')).toHaveText(String(i + 1), {
        timeout: 12000,
      })
    }
    for (const p of [host, guest]) {
      await expect(p.locator('#scores')).toContainText('BHR')
      await expect(p.locator('#scores')).toContainText('Leo')
      await p.click('#again')
    }
    for (const p of [host, guest]) {
      await expect(p.locator('#results')).toBeHidden()
      await expect(p.locator('#point0')).toHaveText('0')
      await expect(p.locator('#mode')).toContainText('SL4')
    }
  } finally {
    await host.close()
    await guest.close()
  }
})
test('controller navigation and touch rotation on tablet', async ({
  browser,
}) => {
  const p = await browser.newPage({
    hasTouch: true,
    viewport: { width: 820, height: 1024 },
    reducedMotion: 'reduce',
  })
  try {
    await p.addInitScript(() => {
      let index = -1
      window.addEventListener(
        'press',
        (e) => (index = (e as CustomEvent).detail),
      )
      Object.defineProperty(navigator, 'getGamepads', {
        value: () => [
          {
            connected: true,
            buttons: Array.from({ length: 16 }, (_, i) => ({
              pressed: index === i,
            })),
          },
        ],
      })
    })
    await p.goto(url)
    await p.waitForSelector('#athlete')
    const press = async (n: number) => {
      await p.evaluate(
        (n) => window.dispatchEvent(new CustomEvent('press', { detail: n })),
        n,
      )
      await p.waitForTimeout(210)
    }
    await press(2)
    await expect(p.locator('#studio')).toBeVisible()
    await expect
      .poll(() =>
        p.locator('#preview').evaluate((c: HTMLCanvasElement) => c.width),
      )
      .not.toBe(300)
    const rect = (await p.locator('#preview').boundingBox())!
    const before = await p.locator('#preview').screenshot()
    const touch = await p.context().newCDPSession(p)
    for (const type of ['touchStart', 'touchMove', 'touchEnd'] as const)
      await touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          type === 'touchEnd'
            ? []
            : [
                {
                  x: rect.x + (type === 'touchStart' ? 120 : 221),
                  y: rect.y + 155,
                },
              ],
      })
    expect((await p.locator('#preview').screenshot()).equals(before)).toBe(
      false,
    )
    await p.focus('#sport')
    await press(15)
    await expect(p.locator('#class-tag')).toHaveText('WH2')
    await press(1)
    await expect(p.locator('#studio')).toBeHidden()
  } finally {
    await p.close()
  }
})
