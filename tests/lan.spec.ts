import { test, expect, type Page } from '@playwright/test'
import { preview, type PreviewServer } from 'vite'
import WebSocket from 'ws'

let server: PreviewServer
const url = 'http://127.0.0.1:4191'

test.beforeAll(async () => {
  server = await preview({
    preview: { host: '127.0.0.1', port: 4191, strictPort: true },
  })
})
test.afterAll(async () => {
  await server?.close()
})

test('rejects LAN connections addressed to unapproved hostnames', async () => {
  const status = await new Promise<number>((resolve, reject) => {
    const peer = new WebSocket('ws://127.0.0.1:4191/pbc-lan', {
      headers: { Host: 'unapproved.invalid:4191' },
      origin: 'http://unapproved.invalid:4191',
      handshakeTimeout: 3000,
    })
    peer.on('error', reject)
    peer.once('open', () => {
      peer.close()
      resolve(101)
    })
    peer.once('unexpected-response', (_request, response) => {
      response.resume()
      resolve(response.statusCode!)
    })
  })
  expect(status).toBe(403)
})

function trackPeer(page: Page): { x: number; z: number; swing?: boolean }[] {
  const positions: ReturnType<typeof trackPeer> = []
  page.on('websocket', (socket) => {
    if (!socket.url().endsWith('/pbc-lan')) return
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload))
      if (message.type === 'pose') positions.push(message)
    })
  })
  return positions
}

async function enter(page: Page) {
  await page.goto(url)
  await page
    .getByRole('button', { name: 'LAN Multiplayer' })
    .click({ timeout: 10000 })
}

test('the room-code field fits the dialog and has visible keyboard focus on a narrow screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await enter(page)
  const field = page.getByRole('textbox', { name: 'Room code' })
  const join = page.getByRole('button', { name: 'Join Room' })
  const box = (await field.boundingBox())!
  const button = (await join.boundingBox())!
  expect(box.width).toBeCloseTo(button.width, 0)
  expect(box.height).toBeGreaterThanOrEqual(44)
  await page.getByRole('button', { name: 'Host Room' }).focus()
  await page.keyboard.press('Tab')
  await expect(field).toBeFocused()
  await expect(field).toHaveCSS('outline-color', 'rgb(192, 255, 52)')
  await expect(field).toHaveCSS('outline-style', 'solid')
})

test('the main menu opens AI singles and the LAN dialog only offers human rooms', async ({
  page,
}) => {
  const sockets: string[] = []
  page.on('websocket', (socket) => {
    if (socket.url().endsWith('/pbc-lan')) sockets.push(socket.url())
  })
  await enter(page)
  const lobby = page.getByRole('dialog', { name: 'LAN Multiplayer' })
  await expect(lobby.getByRole('button', { name: 'Play vs AI' })).toHaveCount(0)
  await expect(lobby.getByRole('button', { name: 'Host Room' })).toBeVisible()
  await expect(lobby.getByRole('button', { name: 'Join Room' })).toBeVisible()
  await lobby.getByRole('button', { name: 'Back' }).click()
  const ai = page.getByRole('button', { name: 'Play vs AI', exact: true })
  await ai.click()
  await expect(page.locator('#setup')).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(page.locator('#setup')).toBeHidden()
  await expect(ai).toBeFocused()

  await ai.click()
  await page.locator('#difficulty').selectOption('Hard')
  await page.getByRole('button', { name: 'Start match' }).click()
  await expect(page.locator('#lan-room')).toBeHidden()
  await expect(page.locator('#mode')).toContainText('Alex')
  await expect(page.locator('#swing')).toHaveText('Serve', { timeout: 15000 })
  await page.keyboard.press('Space')
  await expect(page.locator('#swing')).toHaveText('Hit')
  expect(sockets).toEqual([])
})

test('sustained slow frames lower the drawing resolution without resizing the court element', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (fn) => window.setTimeout(() => raf(fn), 45)
  })
  await page.goto(url)
  const canvas = page.locator('#court')
  await page.locator('#play').click()
  const initial = await canvas.evaluate((c: HTMLCanvasElement) => c.width)
  await page.getByRole('button', { name: 'Free play' }).click()
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width))
    .toBeLessThan(initial * 0.9)
  expect(await canvas.evaluate((c) => c.clientWidth)).toBe(1440)
})

test('hosting immediately replaces the join form with a selectable invite code', async ({
  page,
}) => {
  await enter(page)
  const host = page.getByRole('button', { name: 'Host Room' })
  const formBoxesAfterClick = await host.evaluate((button) => {
    button.click()
    return document.getElementById('lan-join-form')!.getClientRects().length
  })
  expect(formBoxesAfterClick).toBe(0)
  await expect(host).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'Cancel hosting' }),
  ).toBeFocused()
  const code = page.locator('#lan-code')
  await expect(
    page.locator('#lan-invite').getByText('Room code', { exact: true }),
  ).toBeVisible()
  await expect(code).toBeVisible()
  await expect(code).toHaveText(/^[A-F0-9]{6}$/)
  await expect(page.locator('#lan-status')).toContainText('Waiting')
  await code.dblclick()
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(
    await code.textContent(),
  )
})

test('two browsers share a serve, shuttle and score in a LAN match', async ({
  browser,
}) => {
  const host = await browser.newPage()
  const guest = await browser.newPage()
  try {
    await enter(host)
    await host.getByLabel('Room mode').selectOption('quick')
    await host.getByRole('button', { name: 'Host Room' }).click()
    await expect(host.locator('#lan-code')).toHaveText(/^[A-F0-9]{6}$/)
    await enter(guest)
    await guest
      .getByLabel('Room code')
      .fill((await host.locator('#lan-code').textContent())!)
    await guest.getByRole('button', { name: 'Join Room' }).click()
    await expect(host.locator('#mode')).toContainText('Blue (You)')
    await expect(guest.locator('#mode')).toContainText('Red (You)')
    await expect(host.locator('#swing')).toHaveText('Short serve', {
      timeout: 12000,
    })
    await expect(guest.locator('#call')).toHaveText('Blue serves')
    // Scored rooms use the open court: no shot grid, two hits, no lane.
    await expect(host.locator('#game')).toHaveClass(/free/)
    await expect(host.locator('#shots')).toBeHidden()
    await host.bringToFront()
    await host.keyboard.press('Space')
    await expect(host.locator('#swing')).toHaveText('Hit')
    await expect(guest.locator('#call')).toHaveText(/Serve|Hit now|Clear|Drop/)
    await expect(host.locator('#point0')).toHaveText('1', { timeout: 15000 })
    await expect(guest.locator('#point1')).toHaveText('1')
    await expect(host.locator('#call')).toContainText('Blue +1')
    await expect(guest.locator('#call')).toContainText('Blue +1')
  } finally {
    await host.close()
    await guest.close()
  }
})

test('free practice rooms show the circles, move players live and can rejoin after leaving', async ({
  browser,
}) => {
  const host = await browser.newPage()
  const guest = await browser.newPage({ reducedMotion: 'reduce' })
  try {
    await enter(host)
    await host.getByLabel('Room mode').selectOption('standard')
    await host.getByRole('button', { name: 'Host Room' }).click()
    await expect(host.locator('#lan-code')).toHaveText(/^[A-F0-9]{6}$/)
    const code = (await host.locator('#lan-code').textContent())!
    await expect(host.locator('#lan-status')).toContainText('Waiting')

    await enter(guest)
    await guest.getByLabel('Room code').fill(code)
    await guest.getByRole('button', { name: 'Join Room' }).click()
    for (const [page, color] of [
      [host, 'Blue'],
      [guest, 'Red'],
    ] as const) {
      await expect(page.locator('#mode')).toContainText(`${color} (You)`)
      await expect(page.locator('#court')).toBeVisible()
    }
    await expect(host.locator('#game')).toHaveClass(/free/)
    await expect(host.locator('#shots')).toBeHidden()

    const guestCourt = guest.locator('#court')
    const beforeMove = await guestCourt.screenshot()
    await host.bringToFront()
    await host.keyboard.down('d')
    try {
      await expect
        .poll(async () => (await guestCourt.screenshot()).equals(beforeMove), {
          timeout: 10000,
        })
        .toBe(false)
    } finally {
      await host.keyboard.up('d')
    }
    // No circles: the server can serve from wherever they rolled to.
    await expect(host.locator('#swing')).toHaveText('Short serve', {
      timeout: 12000,
    })
    await host.keyboard.press('Space')
    await expect(host.locator('#swing')).toHaveText('Hit')

    await guest.close()
    await expect(host.locator('#lan-status')).toContainText('Waiting')
    await expect(host.locator('#lan-code')).toHaveText(code)
    await expect(host.getByRole('textbox', { name: 'Room code' })).toBeHidden()
    const replacement = await browser.newPage()
    try {
      await enter(replacement)
      await replacement.getByLabel('Room code').fill(code)
      await replacement.getByRole('button', { name: 'Join Room' }).click()
      await expect(host.locator('#mode')).toContainText('Blue (You)')
      await expect(replacement.locator('#mode')).toContainText('Red (You)')
      await host.close()
      await expect(replacement.locator('#lan-status')).toContainText(
        'Host left',
      )
    } finally {
      await replacement.close()
    }
  } finally {
    await host.close()
    await guest.close()
  }
})

test('an unknown room is rejected and joining can be retried', async ({
  page,
}) => {
  await enter(page)
  await page.getByLabel('Room code').fill('ABCDEF')
  await page.getByRole('button', { name: 'Join Room' }).click()
  await expect(page.locator('#lan-status')).toContainText('Room not found')
  await expect(page.getByRole('button', { name: 'Join Room' })).toBeEnabled()
})

test('only a click wholly on the LAN backdrop dismisses the dialog', async ({
  page,
}) => {
  await enter(page)
  const dialog = page.getByRole('dialog', { name: 'LAN Multiplayer' })
  const field = dialog.getByRole('textbox', { name: 'Room code' })
  await field.click()
  await field.fill('ABC123')
  await expect(field).toBeFocused()
  const { x, y } = (await dialog.boundingBox())!
  const padding = { x: x + 15, y: y + 35 }
  await page.mouse.click(padding.x, padding.y)
  await expect(dialog).toBeVisible()
  await page.mouse.move(padding.x, padding.y)
  await page.mouse.down()
  await page.mouse.move(5, 5, { steps: 5 })
  await page.mouse.up()
  await expect(dialog).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'LAN Multiplayer' }),
  ).toBeFocused()
})

for (const method of ['Cancel hosting', 'Escape', 'backdrop'] as const) {
  test(`${method} releases an unpaired hosted room`, async ({ page }) => {
    await enter(page)
    const connecting = page.waitForEvent('websocket', (ws) =>
      ws.url().endsWith('/pbc-lan'),
    )
    await page.getByRole('button', { name: 'Host Room' }).click()
    const code = page.locator('#lan-code')
    await expect(code).toHaveText(/^[A-F0-9]{6}$/)
    const invite = (await code.textContent())!
    const socket = await connecting
    if (method === 'Escape') await page.keyboard.press('Escape')
    else if (method === 'backdrop') await page.mouse.click(5, 5)
    else await page.getByRole('button', { name: method }).click()
    await expect(
      page.getByRole('dialog', { name: 'LAN Multiplayer' }),
    ).toBeHidden()
    await expect.poll(() => socket.isClosed()).toBe(true)
    await page.getByRole('button', { name: 'LAN Multiplayer' }).click()
    await page.getByRole('textbox', { name: 'Room code' }).fill(invite)
    await page.getByRole('button', { name: 'Join Room' }).click()
    await expect(page.locator('#lan-status')).toContainText('Room not found')
  })
}

test('backdrop closes only the top dialog and dismissing pause resumes play', async ({
  page,
}) => {
  await page.goto(url)
  await page.getByRole('button', { name: 'Controls' }).click()
  await expect(page.getByRole('dialog', { name: 'Controls' })).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(page.getByRole('dialog', { name: 'Controls' })).toBeHidden()
  await page.getByRole('button', { name: 'Training' }).click()
  await page.getByRole('button', { name: 'Start training' }).click()
  await page.getByRole('button', { name: 'Pause' }).click()
  const paused = page.locator('#paused')
  await paused.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeHidden()
  await expect(paused).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(paused).toBeHidden()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeFocused()
  await page.keyboard.press('p')
  await expect(paused).toBeVisible()
})

test('the lobby offers Free movement (no limit), Quick and Standard, and Free movement never ends', async ({
  browser,
}) => {
  const host = await browser.newPage()
  const guest = await browser.newPage()
  try {
    await enter(host)
    const options = await host
      .locator('#lan-format option')
      .allTextContents()
    expect(options).toEqual([
      'Free movement · No limit',
      'Quick match · First to 5',
      'Standard · Best of 3',
    ])
    await expect(host.locator('#lan-format')).toHaveValue('free')
    await host.getByRole('button', { name: 'Host Room' }).click()
    await expect(host.locator('#lan-code')).toHaveText(/^[A-F0-9]{6}$/)
    await enter(guest)
    await guest
      .getByLabel('Room code')
      .fill((await host.locator('#lan-code').textContent())!)
    await guest.getByRole('button', { name: 'Join Room' }).click()
    await expect(host.locator('#round')).toContainText('NO LIMIT', {
      timeout: 15000,
    })
    await expect(guest.locator('#round')).toContainText('NO LIMIT')
  } finally {
    await host.close()
    await guest.close()
  }
})
