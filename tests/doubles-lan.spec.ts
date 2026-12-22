import { expect, test, type Browser, type Page } from '@playwright/test'
import { preview, type PreviewServer } from 'vite'
import { defaultPlayer } from '../src/profile'
import { perspective, type MatchFrame } from '../src/matchFrame'

let server: PreviewServer
const port = 4213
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
  return page
}

async function enter(page: Page) {
  await page.goto(url)
  await page.getByRole('button', { name: 'LAN Multiplayer' }).click()
}

async function hostRoom(page: Page, format: string) {
  await enter(page)
  await page.getByLabel('Players').selectOption('doubles', { timeout: 5000 })
  await page.getByLabel('Room mode').selectOption(format)
  await page.getByRole('button', { name: 'Host Room' }).click()
  const invite = page.locator('#lan-code')
  await expect(invite).toHaveText(/^[A-F0-9]{6}$/)
  return (await invite.textContent())!
}

async function join(page: Page, code: string) {
  await enter(page)
  await page.getByLabel('Room code').fill(code)
  await page.getByRole('button', { name: 'Join Room' }).click()
  await expect(
    page.getByRole('region', { name: 'Doubles roster' }),
  ).toBeVisible()
}

function watch(page: Page) {
  const connection = {
    latest: undefined as MatchFrame | undefined,
    opens: 0,
    hits: [] as {
      shot: string | null
      x: number
      aim?: { x: number; z: number }
    }[],
  }
  page.on('websocket', (socket) => {
    if (!socket.url().endsWith('/pbc-lan')) return
    connection.opens++
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload))
      if (message.type === 'frame') connection.latest = message.frame
    })
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload))
      if (message.type === 'hit') connection.hits.push(message)
    })
  })
  return connection
}

async function checkServe(page: Page) {
  await expect(page.locator('#swing')).toHaveText('Short serve', {
    timeout: 18000,
  })
}

test('four doubles clients swap, play with touch, rematch and refill a dropped seat', async ({
  browser,
}, testInfo) => {
  test.setTimeout(120000)
  const blue1 = await player(browser, 'Host')
  const touch = await player(browser, 'Touch', true)
  const red1 = await player(browser, 'River')
  const blue2 = await player(browser, 'Sky')
  const pages = [blue1, blue2, red1, touch]
  const [hostWire, partnerWire, , touchWire] = pages.map(watch)
  const errors: string[] = []
  pages.forEach((page) =>
    page.on('pageerror', (error) => errors.push(error.message)),
  )
  try {
    const code = await hostRoom(blue1, 'quick')
    const roster = blue1.getByRole('region', { name: 'Doubles roster' })
    const start = roster.getByRole('button', { name: 'Start match' })
    await expect(start).toBeDisabled()
    for (const guest of [touch, red1, blue2]) await join(guest, code)
    await expect(start).toBeEnabled()
    await expect(
      touch.getByRole('button', { name: 'Start match' }),
    ).toBeHidden()
    await roster.getByRole('button', { name: /Blue 2 · Touch/ }).click()
    await roster.getByRole('button', { name: /Red 2 · Sky/ }).click()
    await expect(
      touch.getByText('Red 2 · Touch (You)', { exact: true }),
    ).toBeVisible()
    await expect(
      blue2.getByText('Blue 2 · Sky (You)', { exact: true }),
    ).toBeVisible()
    const mobileRoster = touch.getByRole('region', { name: 'Doubles roster' })
    expect(
      await mobileRoster.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
    await touch.screenshot({ path: testInfo.outputPath('touch-roster.png') })
    await start.click()
    await Promise.all(
      pages.map(async (page, i) => {
        await expect(page.locator('#round')).toContainText('FIRST TO 5')
        await expect(page.locator('#game')).toHaveClass(/free/)
        await expect(page.locator('#mode')).toContainText(
          i < 2 ? 'Blue (You)' : 'Red (You)',
        )
        const labels = page.locator('#court-labels')
        await expect(labels.locator('span:visible')).toHaveCount(4, {
          timeout: 15000,
        })
        await expect(labels.locator('.local-athlete')).toHaveText(
          `${i < 2 ? 'Blue' : 'Red'} ${(i % 2) + 1} · You`,
        )
        await expect(labels.getByText(/Partner/)).toBeVisible()
      }),
    )
    await checkServe(blue1)
    for (const guest of pages.slice(1)) {
      await expect(guest.locator('#swing')).toHaveText('Hit')
      await expect(guest.locator('#call')).toHaveText('Host serves')
    }
    for (const page of pages) {
      await expect(page.locator('#court-labels .serving-athlete')).toHaveText(
        /Blue 1/,
      )
    }
    await blue2.bringToFront()
    await blue2.mouse.click(500, 267, { button: 'right' })
    await expect
      .poll(() => partnerWire.hits.at(-1))
      .toMatchObject({ shot: 'Smash', aim: { z: expect.any(Number) } })
    expect(partnerWire.hits.at(-1)!.aim!.z).toBeLessThan(-2)
    expect(hostWire.latest!.strokesPlayed).toBe(0)
    const scoreboard = (await touch.locator('#mode').boundingBox())!
    const call = (await touch.locator('#call').boundingBox())!
    expect(call.y).toBeGreaterThanOrEqual(scoreboard.y + scoreboard.height)
    const cdp = await touch.context().newCDPSession(touch)
    const stick = (await touch.locator('#pad').boundingBox())!
    const heavy = (await touch.locator('#heavy').boundingBox())!
    const point = {
      id: 1,
      x: stick.x + stick.width * 0.17,
      y: stick.y + stick.height / 2,
    }
    await touch.bringToFront()
    const initial = hostWire.latest!.rig.chairs[3].x
    const remoteBadge = blue1
      .locator('#court-labels')
      .getByText('Red 2', { exact: true })
    const initialBadge = await remoteBadge.evaluate(
      (node) => node.style.transform,
    )
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [point],
    })
    try {
      // Red 2's local-left joystick moves right in absolute coordinates.
      await expect
        .poll(() => hostWire.latest!.rig.chairs[3].x)
        .toBeGreaterThan(initial + 0.12)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          point,
          {
            id: 2,
            x: heavy.x + heavy.width / 2,
            y: heavy.y + heavy.height / 2,
          },
        ],
      })
      await expect
        .poll(() => touchWire.hits.at(-1))
        .toMatchObject({ shot: 'Smash', x: -1 })
      await expect(touch.locator('#pad')).toHaveClass(/active/)
    } finally {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
    }
    await expect
      .poll(() => remoteBadge.evaluate((node) => node.style.transform))
      .not.toBe(initialBadge)
    await touch.screenshot({ path: testInfo.outputPath('touch-match.png') })

    await blue1.bringToFront()
    await blue1.keyboard.press('Space')
    await expect.poll(() => hostWire.latest?.strokesPlayed).toBe(1)
    const served = hostWire.latest!
    for (const slot of [2, 3] as const) {
      const mirrored = perspective(served, 1, slot)
      const chair = served.rig.chairs[slot]
      expect(mirrored.rig.chairs[0]).toMatchObject({ x: -chair.x, z: -chair.z })
      expect(mirrored.doubles?.serverPlayer).toBe(1)
      expect(mirrored.doubles?.hitterPlayer).toBe(1)
      expect(mirrored.receiver).toBe(0)
      expect(mirrored.forecast?.landing.z).toBe(
        -(served.forecast?.landing.z ?? NaN),
      )
    }
    await touch.locator('#swing').tap()
    await expect
      .poll(() => hostWire.latest?.doubles?.hitterPlayer, { timeout: 12000 })
      .toBe(3)
    await expect.poll(() => hostWire.latest?.strokesPlayed).toBe(2)
    await expect
      .poll(() => hostWire.latest?.score.points.reduce((a, b) => a + b))
      .toBe(1)
    const whom =
      hostWire.latest!.score.server === 0
        ? blue1
        : hostWire.latest!.doubles!.serverPlayer === 3
          ? touch
          : red1
    const team =
      hostWire.latest!.score.server === 0 ? pages.slice(0, 2) : pages.slice(2)
    await Promise.all(
      pages.map((page) =>
        expect(
          page.locator(team.includes(page) ? '#point0' : '#point1'),
        ).toHaveText('1'),
      ),
    )

    // With no return, a legal serve adds a point for the serving team.
    for (let point = 2; point <= 5; point++) {
      await checkServe(whom)
      await whom.locator('#swing').dispatchEvent('click', { detail: 0 })
      await expect
        .poll(() => hostWire.latest?.score.points.reduce((a, b) => a + b), {
          timeout: 18000,
        })
        .toBe(point)
    }
    await Promise.all(
      pages.map((page) => expect(page.locator('#results')).toBeVisible()),
    )
    await blue1.getByRole('button', { name: 'Play again' }).click()
    await expect(blue1.locator('#lan-rematch-status')).toHaveText(
      'Waiting for the other players…',
    )
    for (const guest of pages.slice(1))
      await guest.getByRole('button', { name: 'Play again' }).click()
    await checkServe(blue1)
    await expect(blue1.locator('#point0')).toHaveText('0')
    await expect(touch.locator('#point0')).toHaveText('0')

    await touch.close()
    for (const page of pages.slice(0, 3)) {
      await expect(page.locator('#game')).toBeHidden()
      await expect(
        page.getByRole('region', { name: 'Doubles roster' }),
      ).toBeVisible()
      await expect(page.locator('#lan-code')).toHaveText(code)
    }
    await expect(start).toBeDisabled()
    const refill = await player(browser, 'New')
    try {
      await join(refill, code)
      await expect(
        refill.getByText('Red 2 · New (You)', { exact: true }),
      ).toBeVisible()
      await start.click()
      await expect(refill.locator('#mode')).toContainText('Red (You)')
      await expect(refill.locator('#court-labels .local-athlete')).toHaveText(
        'Red 2 · You',
      )
      expect(hostWire.opens).toBe(1)
      await blue1.close()
      await expect(refill.locator('#lan-status')).toContainText('Host left')
    } finally {
      await refill.close()
    }
    expect(errors).toEqual([])
  } finally {
    await Promise.all(pages.map((page) => page.close()))
  }
})

test('doubles touchscreen steering keeps its vertical axis with Simplified controls saved', async ({
  browser,
}) => {
  const host = await player(browser, 'Host')
  const touch = await player(browser, 'Touch', true)
  const guests = await Promise.all(
    ['River', 'Sky'].map((name) => player(browser, name)),
  )
  const hostWire = watch(host)
  const simplified = touch.getByRole('checkbox', { name: 'Simplified controls' })
  try {
    await touch.goto(url)
    await expect(touch.locator('#loading')).toBeHidden({ timeout: 15000 })
    await touch.locator('#settings').click()
    await simplified.check()
    await touch.getByRole('button', { name: 'Done' }).click()

    const code = await hostRoom(host, 'free')
    // Join navigates again, so the setting used in the match is loaded from storage.
    for (const guest of [touch, ...guests]) await join(guest, code)
    await expect(
      touch.getByText('Blue 2 · Touch (You)', { exact: true }),
    ).toBeVisible()
    await host.locator('#lan-start').click()
    await checkServe(host)

    await touch.bringToFront()
    const pad = touch.locator('#pad')
    await expect(pad).toBeVisible()
    const stick = (await pad.boundingBox())!
    const startZ = hostWire.latest!.rig.chairs[1].z
    const cdp = await touch.context().newCDPSession(touch)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: stick.x + stick.width / 2, y: stick.y + stick.height * 0.17 },
      ],
    })
    try {
      await expect(pad).toHaveClass(/active/)
      // Local up drives Blue 2 toward the net on the authoritative court.
      await expect
        .poll(() => hostWire.latest!.rig.chairs[1].z)
        .toBeLessThan(startZ - 0.12)
    } finally {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
    }

    await touch.locator('#pause').click()
    await touch.locator('#exit').click()
    await touch.locator('#settings').click()
    await expect(simplified).toBeChecked()
    await touch.getByRole('button', { name: 'Done' }).click()
    await touch.locator('#play').click()
    await touch.getByRole('button', { name: 'Free play', exact: true }).click()
    await expect(pad).toHaveClass(/\bsimple\b/)
  } finally {
    await Promise.all([host, touch, ...guests].map((page) => page.close()))
  }
})

for (const [format, label] of [
  ['standard', 'BEST OF 3'],
  ['free', 'NO LIMIT'],
]) {
  test(`doubles ${label} keeps its format and open-court controls`, async ({
    browser,
  }) => {
    const host = await player(browser, 'Host')
    const guests = await Promise.all(
      ['Sky', 'River', 'Touch'].map((name) => player(browser, name)),
    )
    try {
      const code = await hostRoom(host, format)
      for (const guest of guests) await join(guest, code)
      await host.locator('#lan-start').click()
      for (const page of [host, ...guests]) {
        await expect(page.locator('#round')).toContainText(label)
        await expect(page.locator('#game')).toHaveClass(/free/)
        await expect(page.locator('#shots')).toBeHidden()
      }
      await checkServe(host)
    } finally {
      await Promise.all([host, ...guests].map((page) => page.close()))
    }
  })
}
