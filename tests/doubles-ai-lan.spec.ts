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
  const wire = {
    latest: undefined as MatchFrame | undefined,
    renames: [] as string[],
  }
  page.on('websocket', (socket) => {
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload))
      if (message.type === 'rename') wire.renames.push(message.name)
    })
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload))
      if (message.type === 'frame') wire.latest = message.frame
    })
  })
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

// People only serve, each on their own turn; the AI plays the rallies.
async function playOut(
  latest: () => MatchFrame | undefined,
  ...people: Page[]
) {
  await expect
    .poll(
      async () => {
        const frame = latest()
        if (frame?.phase === 'Ready')
          for (const page of people)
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
      await playOut(() => wire.latest, page)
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
    await playOut(() => host.wire.latest, host.page, guest.page)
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

test('names can be edited while waiting and show on every court', async ({
  browser,
}, testInfo) => {
  test.setTimeout(120000)
  const host = await player(browser, 'Host')
  const guest = await player(browser, '', true)
  const long = 'Abdulrahman Al-Kha'
  try {
    const code = await hostRoom(host.page)
    await join(guest.page, code)
    await expect(host.page.locator('#lan-roster')).toContainText(
      'Blue 2 · Player',
    )
    const name = guest.page.getByLabel('Your name')
    await expect(name).toHaveValue('')

    // A rename by someone else leaves the host's swap and typing alone.
    await host.page.getByRole('button', { name: /Blue 1 · Host/ }).click()
    await host.page.getByLabel('Your name').fill('Sayed')
    await name.fill('<Noor>')
    await guest.page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(guest.page.getByRole('alert')).toContainText('Use letters')
    await name.fill(long)
    await expect(guest.page.getByRole('alert')).toBeHidden()
    await name.press('Enter')
    await expect(host.page.locator('#lan-roster')).toContainText(
      `Blue 2 · ${long}`,
    )
    await expect(guest.page.locator('#lan-roster')).toContainText(
      `Blue 2 · ${long} (You)`,
    )
    expect(guest.wire.renames).toEqual([long])
    await expect(host.page.getByLabel('Your name')).toHaveValue('Sayed')
    await expect(
      host.page.getByRole('button', { name: /Blue 1 · Host/ }),
    ).toHaveAttribute('aria-pressed', 'true')
    await guest.page.screenshot({ path: testInfo.outputPath('rename.png') })

    // Leaving the field is enough; Save was never pressed here.
    await addAi(host.page, 'Red 1', 'Easy')
    await expect(guest.page.locator('#lan-roster')).toContainText(
      'Blue 1 · Sayed',
    )
    await addAi(host.page, 'Red 2', 'Easy')
    await host.page.locator('#lan-start').click()
    for (const [page, own, partner] of [
      [host.page, 'Sayed', long],
      [guest.page, long, 'Sayed'],
    ] as const) {
      const labels = page.locator('#court-labels > span')
      await expect(labels.filter({ visible: true })).toHaveCount(4, {
        timeout: 15000,
      })
      await expect(labels).toHaveText([
        `${own} · You`,
        'AI 1',
        `${partner} · Partner`,
        'AI 2',
      ])
      const boxes = await labels.evaluateAll((all) =>
        all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
      )
      for (const [i, a] of boxes.entries())
        for (const b of boxes.slice(i + 1))
          expect(
            a.right <= b.left + 1 ||
              b.right <= a.left + 1 ||
              a.bottom <= b.top + 1 ||
              b.bottom <= a.top + 1,
          ).toBe(true)
      await expect(page.locator('#mode')).toContainText(`${own} / ${partner}`)
    }
    await guest.page.screenshot({ path: testInfo.outputPath('court.png') })
    await host.page.screenshot({ path: testInfo.outputPath('court-wide.png') })

    // Saved to the player's own profile for next time.
    const saved = await guest.page.evaluate(
      () => JSON.parse(localStorage.getItem('pbc.profile.v1')!).player.name,
    )
    expect(saved).toBe(long)
  } finally {
    await host.page.close()
    await guest.page.close()
  }
})

test('a swap selection is dropped when that person leaves, and a half-typed name survives the match', async ({
  browser,
}) => {
  test.setTimeout(240000)
  const host = await player(browser, 'Host')
  const first = await player(browser, 'First')
  const second = await player(browser, 'Second')
  try {
    const code = await hostRoom(host.page)
    await join(first.page, code)
    const seat = (name: RegExp) => host.page.getByRole('button', { name })
    await seat(/Blue 2 · First/).click()
    await expect(seat(/Blue 2 · First/)).toHaveAttribute('aria-pressed', 'true')
    await first.page.locator('#lan-back').click()
    await expect(seat(/Blue 2 · Open seat/)).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await join(second.page, code)
    await expect(seat(/Blue 2 · Second/)).toHaveAttribute(
      'aria-pressed',
      'false',
    )

    await addAi(host.page, 'Red 1', 'Easy')
    await addAi(host.page, 'Red 2', 'Easy')
    const typing = second.page.getByLabel('Your name')
    await typing.fill('Half typed')
    await host.page.locator('#lan-start').click()
    await expect(
      second.page.locator('#court-labels .local-athlete'),
    ).toHaveText('Second · You', { timeout: 15000 })
    // Not saved, so neither the room nor the profile has it yet.
    const saved = () =>
      second.page.evaluate(
        () => JSON.parse(localStorage.getItem('pbc.profile.v1')!).player.name,
      )
    expect(await saved()).toBe('Second')
    await playOut(() => host.wire.latest, host.page, second.page)
    await host.page.locator('#lan-lobby').click()
    await expect(typing).toHaveValue('Half typed')
    await second.page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(seat(/Blue 2 · Half typed/)).toBeVisible()
    expect(await saved()).toBe('Half typed')
  } finally {
    for (const { page } of [host, first, second]) await page.close()
  }
})

test('the Doubles waiting room fits every screen without scrolling', async ({
  browser,
}, testInfo) => {
  test.setTimeout(120000)
  const host = await player(browser, 'Abdulrahman Al-Kha')
  const guest = await player(browser, 'Guest')
  try {
    const code = await hostRoom(host.page)
    await join(guest.page, code)
    await addAi(host.page, 'Red 1', 'Medium')
    for (const [width, height] of [
      [1920, 950],
      [1366, 650],
      [1024, 768],
      [960, 600],
      [768, 1024],
      [932, 430],
      [844, 390],
      [844, 340],
      [667, 375],
      [667, 325],
      [600, 900],
      [568, 320],
      [430, 932],
      [390, 844],
      [390, 664],
      [375, 667],
      [360, 640],
      [320, 568],
    ])
      for (const { page } of [host, guest]) {
        await page.setViewportSize({ width, height })
        const box = await page.locator('#lan-room').evaluate((el) => {
          const outside = [...el.querySelectorAll('button, select, input')]
            .filter((node) => node.getClientRects().length)
            .filter((node) => {
              const r = node.getBoundingClientRect()
              return (
                r.top < 0 ||
                r.left < 0 ||
                r.bottom > innerHeight ||
                r.right > innerWidth ||
                r.height < 44 ||
                node.scrollWidth > node.clientWidth + 1
              )
            })
          return {
            scrolls: el.scrollHeight > el.clientHeight + 1,
            overflows: el.scrollWidth > el.clientWidth + 1,
            outside: outside.map((node) => node.id || node.textContent),
          }
        })
        const who = page === host.page ? 'host' : 'guest'
        await page.screenshot({
          path: testInfo.outputPath(`${width}x${height}-${who}.png`),
        })
        expect
          .soft(box, `${who} at ${width}x${height}`)
          .toEqual({ scrolls: false, overflows: false, outside: [] })
      }
  } finally {
    await host.page.close()
    await guest.page.close()
  }
})
