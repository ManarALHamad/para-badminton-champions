import { test, expect } from '@playwright/test'

import { preview, type PreviewServer } from 'vite'
let server: PreviewServer
test.beforeAll(async () => {
  server = await preview({
    preview: { host: '127.0.0.1', port: 4190, strictPort: true },
  })
})
test.afterAll(async () => {
  await server?.close()
})

for (const touch of [false, true]) {
  test(touch ? 'Touch controls' : 'Keyboard controls', async ({ browser }) => {
    const page = await browser.newPage({
      hasTouch: touch,
      viewport: touch
        ? { width: 390, height: 844 }
        : { width: 1240, height: 720 },
    })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto('/')
    await page.click('#next')
    await expect(page.locator('#location')).toHaveText('Emerald Hall')
    await page.click('#settings')
    await page.check('#simple')
    await page.check('#reduced')
    await page.selectOption('#speed', '.75')
    await page.click('#preferences form button')
    await page.reload()
    await expect(page.locator('#simple')).toBeChecked()
    await expect(page.locator('#speed')).toHaveValue('.75')
    await page.click('#training')
    await expect(page.locator('#training-level')).toHaveValue('Easy')
    await page.click('#start-training')
    const ring = page.locator('#mode')
    await expect(ring).toContainText('TRAINING')
    if (touch) {
      const session = await page.context().newCDPSession(page)
      const bounds = await page.locator('#pad').boundingBox()
      if (!bounds) throw Error('Missing touch controls')
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: bounds.x + bounds.width - 8, y: bounds.y + bounds.height / 2 }],
      })
      await page.waitForTimeout(600)
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
      await page.tap('#swing')
      await page.tap('#pause')
    } else {
      await page.keyboard.down('d')
      await page.waitForTimeout(600)
      await page.keyboard.up('d')
      await page.keyboard.press('Space')
      await page.keyboard.press('Escape')
    }
    await expect(page.locator('#paused')).toBeVisible()
    await page.click('#restart')
    await expect(ring).toContainText('RALLY 0')
    await page.click('#pause')
    await page.click('#resume')
    await page.click('#pause')
    await page.click('#exit')
    await page.click('#play')
    await page.click('#free')
    await expect(ring).toHaveText('Free play')
    expect(errors).toEqual([])
    await page.close()
  })
}

test('play through to results, replay, pause and return to menu', async ({
  page,
}) => {
  test.setTimeout(180000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 800, height: 480 })
  await page.goto('/')
  await page.click('#settings')
  await page.selectOption('#speed', '1.25')
  await page.check('#single')
  await page.click('#preferences form button')
  await page.click('#play')
  await page.selectOption('#difficulty', 'Hard')
  await page.click('#start')
  await expect(page.locator('#swing')).toHaveText('Serve', { timeout: 20000 })
  await page.keyboard.press('Space')
  await expect(page.locator('#swing')).toHaveText('Hit')
  await expect(page.locator('#shots')).toBeHidden()
  // Allow the opponent to play out the match, serving on any AI faults.
  for (let i = 0; i < 10; i++) {
    await page.waitForFunction(
      () =>
        document.querySelector('#results').open ||
        document.querySelector('#swing').textContent === 'Serve',
      null,
      { timeout: 105000 },
    )
    if (await page.isVisible('#results')) break
    await page.click('#swing')
  }
  await expect(page.locator('#scores')).toContainText('Game 1')
  await page.click('#again')
  await expect(page.locator('#point0')).toHaveText('0')
  await page.click('#pause')
  await page.click('#exit')
  await expect(page.locator('#play')).toBeVisible()
  expect(errors).toEqual([])
})

test('remap Hit and serve using a standard gamepad', async ({ page }) => {
  await page.addInitScript(() => {
    const pressed = new Set<number>()
    document.addEventListener('padpress', (e) =>
      pressed.add((e as CustomEvent).detail),
    )
    const buttons = Array.from({ length: 16 }, (_, i) => ({
      get pressed() {
        return pressed.has(i)
      },
    }))
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [{ connected: true, axes: [0, 0], buttons }],
    })
  })
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto('/')
  await page.click('#settings')
  await page.click('summary')
  await page.getByRole('button', { name: 'Hit · Space', exact: true }).click()
  await page.keyboard.press('h')
  await expect(
    page.getByRole('button', { name: 'Hit · H', exact: true }),
  ).toBeVisible()
  await page.click('#preferences form button')
  await page.click('#play')
  await page.selectOption('#format', 'standard')
  await page.click('#start')
  await expect(page.locator('#call')).toContainText('Serve · H', {
    timeout: 20000,
  })
  await page.evaluate(() =>
    document.dispatchEvent(new CustomEvent('padpress', { detail: 0 })),
  )
  await expect(page.locator('#swing')).toHaveText('Hit')
  await page.evaluate(() =>
    document.dispatchEvent(new CustomEvent('padpress', { detail: 9 })),
  )
  await expect(page.locator('#paused')).toBeVisible()
})
