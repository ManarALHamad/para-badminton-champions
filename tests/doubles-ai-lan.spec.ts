import { expect, test, type Browser, type Page } from '@playwright/test'
import { preview, type PreviewServer } from 'vite'
import { defaultPlayer } from '../src/profile'
import type { MatchFrame } from '../src/matchFrame'

let server: PreviewServer
const port = 4214
const url = `http://127.0.0.1:${port}`

test.beforeAll(async () => {
  server = await preview({
    preview: { host: '127.0.0.1', port, strictPort: true },
  })
})
test.afterAll(async () => {
  await server?.close()
})

async function player(browser: Browser, name: string, touch = false) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 960, height: 600 },
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: 'reduce',
  })
  await page.addInitScript(
    (player) => {
      localStorage.setItem('pbc.profile.v1', JSON.stringify({ player }))
    },
    { ...defaultPlayer, name },
  )
  const wire = { latest: undefined as MatchFrame | undefined }
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload))
      if (message.type === 'frame') wire.latest = message.frame
    }),
  )
  return { page, wire }
}

async function hostRoom(page: Page) {
  await page.goto(url)
  await page.getByRole('button', { name: 'LAN Multiplayer' }).click()
  await page.getByLabel('Players').selectOption('doubles')
  await page.getByLabel('Room mode').selectOption('quick')
  await page.getByRole('button', { name: 'Host Room' }).click()
  await expect(page.locator('#lan-code')).toHaveText(/^[A-F0-9]{6}$/)
  return (await page.locator('#lan-code').textContent())!
}

async function join(page: Page, code: string) {
  await page.goto(url)
  await page.getByRole('button', { name: 'LAN Multiplayer' }).click()
  await page.getByLabel('Room code').fill(code)
  await page.getByRole('button', { name: 'Join Room' }).click()
  await expect(page.locator('#lan-roster')).toBeVisible()
}

async function addAi(page: Page, seat: string, level: string) {
  await page.getByLabel(`AI level for ${seat}`).selectOption(level)
  await page.getByRole('button', { name: `Add AI to ${seat}` }).click()
  await expect(
    page.getByRole('button', { name: new RegExp(`${seat} · AI \\d · ${level}`) }),
  ).toBeVisible()
}

// The host only serves; the AI plays the rallies.
async function playOut(page: Page, latest: () => MatchFrame | undefined) {
  await expect
    .poll(
      async () => {
        const frame = latest()
        if (frame?.phase === 'Ready')
          await page.locator('#swing').dispatchEvent('click', { detail: 0 })
        return frame?.phase
      },
      { timeout: 150000, intervals: [250] },
    )
    .toBe('Result')
}

for (const touch of [false, true]) {
  test(`one host fills a room with three AI and plays a match (${touch ? 'portrait touch' : 'desktop'})`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240000)
    const { page, wire } = await player(browser, 'Host', touch)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    try {
      await hostRoom(page)
      const start = page.locator('#lan-start')
      await expect(start).toBeDisabled()
      await expect(page.getByLabel('AI level for Blue 1')).toBeHidden()
      await expect(page.getByLabel('AI level for Blue 2')).toHaveValue('Medium')
      await addAi(page, 'Blue 2', 'Hard')
      await addAi(page, 'Red 1', 'Easy')
      await page.screenshot({ path: testInfo.outputPath('roster-partial.png') })
      await addAi(page, 'Red 2', 'Medium')
      await expect(start).toBeEnabled()

      // Change one level in place, and remove and re-add another.
      await page.getByLabel('AI level for Red 2').selectOption('Easy')
      await expect(
        page.getByRole('button', { name: /Red 2 · AI 3 · Easy/ }),
      ).toBeVisible()
      await page.getByRole('button', { name: 'Remove AI from Red 1' }).click()
      await expect(start).toBeDisabled()
      // An emptied seat offers the default level again.
      await expect(page.getByLabel('AI level for Red 1')).toHaveValue('Medium')
      await addAi(page, 'Red 1', 'Easy')
      const sizes = await page.locator('.lan-ai:visible > *').evaluateAll((all) =>
        all.map((el) => {
          const { left, right, height } = el.getBoundingClientRect()
          return { fits: left >= 0 && right <= innerWidth, height }
        }),
      )
      expect(sizes).toHaveLength(6)
      for (const { fits, height } of sizes) {
        expect(fits).toBe(true)
        expect(height).toBeGreaterThanOrEqual(44)
      }
      // The level picker has room for its longest label ("Medium").
      const clipped = await page
        .locator('.lan-ai:visible > select')
        .evaluateAll((all) =>
          all.map((el) => {
            const actual = el.getBoundingClientRect().width
            const { style } = el as HTMLSelectElement
            style.width = 'max-content'
            const wanted = el.getBoundingClientRect().width
            style.width = ''
            return wanted > actual + 0.5
          }),
        )
      expect(clipped).toEqual([false, false, false])
      await page.screenshot({ path: testInfo.outputPath('roster-full.png') })

      await start.click()
      await playOut(page, () => wire.latest)
      await expect(page.locator('#results')).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('results.png') })
      if (touch) {
        await page.locator('#lan-lobby').click()
        await expect(page.locator('#results')).toBeHidden()
        await expect(page.locator('#lan-roster')).toBeVisible()
        await page.getByLabel('AI level for Red 2').selectOption('Hard')
        await expect(
          page.getByRole('button', { name: /Red 2 · AI 3 · Hard/ }),
        ).toBeVisible()
        await start.click()
      } else await page.locator('#again').click()
      await expect
        .poll(() => wire.latest?.phase, { timeout: 15000 })
        .toBe('Countdown')
      expect(wire.latest?.score.points).toEqual([0, 0])
      await expect(page.locator('#results')).toBeHidden()
      expect(errors).toEqual([])
    } finally {
      await page.close()
    }
  })
}

test('two people play with AI on both teams; guests see AI but cannot manage it', async ({
  browser,
}) => {
  test.setTimeout(240000)
  const host = await player(browser, 'Host')
  const guest = await player(browser, 'Guest', true)
  try {
    const code = await hostRoom(host.page)
    await addAi(host.page, 'Blue 2', 'Medium')
    await join(guest.page, code)
    await addAi(host.page, 'Red 2', 'Hard')
    await expect(guest.page.locator('#lan-roster')).toContainText(
      'Red 2 · AI 2 · Hard',
    )
    await expect(guest.page.locator('.lan-ai:visible')).toHaveCount(0)
    await expect(guest.page.locator('#lan-start')).toBeHidden()

    await host.page.locator('#lan-start').click()
    await playOut(host.page, () => host.wire.latest)
    await expect(guest.page.locator('#results')).toBeVisible()
    await expect(host.page.locator('#lan-lobby')).toBeVisible()
    await expect(guest.page.locator('#lan-lobby')).toBeHidden()
    expect(guest.wire.latest?.score.points).toEqual(
      host.wire.latest?.score.points,
    )
    await host.page.locator('#lan-lobby').click()
    for (const { page } of [host, guest]) {
      await expect(page.locator('#results')).toBeHidden()
      await expect(page.locator('#lan-roster')).toBeVisible()
    }
  } finally {
    await host.page.close()
    await guest.page.close()
  }
})
