import { expect, test, type Page } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'

let server: ViteDevServer
let url: string

test.beforeAll(async () => {
  server = await createServer({
    server: { host: '127.0.0.1', port: 0, strictPort: true },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string')
    throw new Error('Vite did not bind a port')
  url = `http://127.0.0.1:${address.port}`
})
test.afterAll(async () => {
  await server?.close()
})

async function openSettings(page: Page) {
  await expect(page.locator('#loading')).toBeHidden({ timeout: 15000 })
  await page.locator('#settings').click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await expect(settings).toBeVisible()
  return settings
}

for (const [device, viewport] of [
  ['desktop', { width: 1280, height: 800 }],
  ['narrow', { width: 320, height: 568 }],
] as const) {
  test.describe(device, () => {
    test.use({ viewport })

    test('new profiles default to 0.75× without overriding saved settings', async ({
      page,
    }) => {
      await page.goto(url)
      const settings = await openSettings(page)
      const speed = settings.getByRole('combobox', { name: 'Game speed' })
      const contrast = settings.getByRole('checkbox', { name: 'High contrast' })
      const audio = settings.getByRole('checkbox', {
        name: 'Incoming audio cue',
      })
      await expect(speed.locator('option:checked')).toHaveText('0.75×')
      await speed.selectOption({ label: '1×' })
      await contrast.check()
      await audio.uncheck()
      await page.reload()
      await openSettings(page)
      await expect(speed.locator('option:checked')).toHaveText('1×')
      await expect(contrast).toBeChecked()
      await expect(audio).not.toBeChecked()
    })

    test('groups settings without duplicates and keeps Done in view', async ({
      page,
    }) => {
      await page.goto(url)
      const settings = await openSettings(page)
      const gameplay = settings.getByRole('region', { name: 'Gameplay' })
      const controls = settings.getByRole('region', {
        name: 'Controls & accessibility',
      })
      const audiovisual = settings.getByRole('region', { name: 'Audiovisual' })
      const done = settings.getByRole('button', { name: 'Done' })
      await expect(
        gameplay.getByRole('combobox', { name: 'Game speed' }),
      ).toBeFocused()
      await expect(
        gameplay.getByRole('combobox', { name: 'Timing window' }),
      ).toBeVisible()
      await expect(
        controls.getByRole('checkbox', { name: 'Simplified controls' }),
      ).toHaveAccessibleDescription(/Move left and right only/)
      await expect(settings.getByRole('checkbox')).toHaveCount(13)
      await expect(settings.getByRole('combobox')).toHaveCount(2)
      await expect(
        controls.getByRole('checkbox', { name: 'Mouse aiming' }),
      ).toBeChecked()
      await expect(done).toBeInViewport({ ratio: 1 })

      const controlsBox = (await controls.boundingBox())!
      const audiovisualBox = (await audiovisual.boundingBox())!
      if (device === 'desktop') {
        expect(audiovisualBox.y).toBeCloseTo(controlsBox.y)
        expect(audiovisualBox.x).toBeGreaterThan(controlsBox.x)
      } else {
        expect(audiovisualBox.x).toBeCloseTo(controlsBox.x)
        expect(audiovisualBox.y).toBeGreaterThan(controlsBox.y)
      }

      await controls
        .getByText('Keyboard controls', { exact: true })
        .press('Enter')
      await expect(
        controls.locator('#bindings').getByRole('button').first(),
      ).toBeVisible()
      await audiovisual
        .getByRole('checkbox', { name: 'Sound effects' })
        .scrollIntoViewIfNeeded()
      await expect(done).toBeInViewport({ ratio: 1 })
      expect(
        await settings.locator('.settings-content').evaluate((scrollArea) => {
          return scrollArea.scrollWidth <= scrollArea.clientWidth
        }),
      ).toBe(true)

      await done.click()
      await expect(settings).toBeHidden()
      await expect(page.locator('#settings')).toBeFocused()
    })
  })
}
