import { test, expect, type Page } from '@playwright/test'
import { preview, type PreviewServer } from 'vite'

let server: PreviewServer
const url = 'http://127.0.0.1:4192'

test.beforeAll(async () => {
  server = await preview({
    preview: { host: '127.0.0.1', port: 4192, strictPort: true },
  })
})
test.afterAll(async () => {
  await server?.close()
})

async function openSetup(page: Page) {
  await page.goto(url)
  await page.locator('#play').click()
  await expect(page.locator('#setup')).toBeVisible()
}

test('clicking the singles backdrop returns to the menu, but clicks inside do not', async ({
  page,
}) => {
  await openSetup(page)
  await page.getByRole('heading', { name: 'Singles' }).click()
  await expect(page.locator('#setup')).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(page.locator('#setup')).toBeHidden()
  await expect(page.locator('#play')).toBeFocused()
})

test('clicking outside nested settings returns to pause, then outside pause resumes', async ({
  page,
}) => {
  await openSetup(page)
  await page.getByRole('button', { name: 'Free play' }).click()
  await page.keyboard.press('Escape')
  await page.locator('#options').click()
  await expect(page.locator('#preferences')).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(page.locator('#preferences')).toBeHidden()
  await expect(page.locator('#paused')).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(page.locator('#paused')).toBeHidden()
  await expect(page.locator('#mode')).toHaveText('Free play')
  await page.keyboard.press('Escape')
  await expect(page.locator('#paused')).toBeVisible()
})

test('the setup checkbox uses the game accent and still works with its label', async ({
  page,
}) => {
  await openSetup(page)
  const checkbox = page.getByRole('checkbox', { name: 'Automatic movement' })
  await page
    .locator('#setup label')
    .filter({ hasText: 'Automatic movement' })
    .click()
  await expect(checkbox).toBeChecked()
  await expect(checkbox).toHaveCSS('background-color', 'rgb(192, 255, 52)')
})
