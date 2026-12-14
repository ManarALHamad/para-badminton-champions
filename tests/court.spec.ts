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
  test(touch ? 'Touch training' : 'Keyboard training', async ({ browser }) => {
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
    await page.click('#preferences button')
    await page.reload()
    await expect(page.locator('#simple')).toBeChecked()
    await expect(page.locator('#speed')).toHaveValue('.75')
    await page.click('#training')
    const ring = page.locator('#mode')
    await expect(ring).toContainText('reached 0')
    if (touch) {
      const session = await page.context().newCDPSession(page)
      const bounds = await page.locator('[data-key=ArrowRight]').boundingBox()
      if (!bounds) throw Error('Missing touch controls')
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: bounds.x + 20, y: bounds.y + 20 }],
      })
      await expect(ring).toContainText('reached 1', { timeout: 12000 })
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
      await page.tap('#swing')
      await page.tap('#pause')
    } else {
      await page.keyboard.down('d')
      await expect(ring).toContainText('reached 1', { timeout: 12000 })
      await page.keyboard.up('d')
      await page.keyboard.press('Space')
      await page.keyboard.press('Escape')
    }
    await expect(page.locator('#paused')).toBeVisible()
    await page.click('#restart')
    await expect(ring).toContainText('reached 0')
    await page.click('#pause')
    await page.click('#resume')
    await page.click('#pause')
    await page.click('#exit')
    await page.click('#play')
    await expect(ring).toHaveText('Free play')
    expect(errors).toEqual([])
    await page.close()
  })
}
