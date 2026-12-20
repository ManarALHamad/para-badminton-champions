import { expect, test } from '@playwright/test'
import { dt } from '../src/flight'
import { Match } from '../src/match'
import { movement } from '../src/movement'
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

const aid = { automatic: false, simple: false, single: false, window: 1 }

async function training(level: 'Easy' | 'Medium' | 'Hard' = 'Medium') {
  const rig = await movement()
  const m = new Match(rig, level, true, () => {}, () => 0.5, false, true)
  m.practice()
  return { rig, m }
}

test('training is an endless free-roam game against the AI with a rally counter', async () => {
  const { rig, m } = await training('Easy')
  try {
    expect(m.free).toBe(true)
    expect(m.bot).not.toBeNull()
    m.step(3.1, 0, 0, aid)
    expect(m.phase).toBe('Ready')
    // The player is the server, so the first shuttle is theirs.
    expect(m.score.server).toBe(0)
    // Roaming is not restricted: roll wide and almost to the net; nothing resets.
    m.step(2.5, 1, -0.6, aid)
    expect(Math.abs(rig.chairs[0].x)).toBeGreaterThan(1.9)
    const before = { ...rig.chairs[0] }
    m.press(null, aid, 0)
    expect(m.strokesPlayed).toBe(1)
    expect(m.rally).toBe(1)
    // Play on until a point; the player's chair is never moved by the game.
    for (let i = 0; i < 2000 && m.phase !== 'Point'; i++) m.step(dt, 0, 0, aid)
    expect(m.phase).toBe('Point')
    expect(m.message).toContain('shots')
    expect(m.best).toBeGreaterThanOrEqual(1)
    expect(rig.chairs[0].x).toBeCloseTo(before.x, 1)
    expect(rig.chairs[0].z).toBeCloseTo(before.z, 1)
  } finally {
    rig.dispose()
  }
})

test('the AI returns the shuttle across the whole court and points never end the game', async () => {
  const { rig, m } = await training('Medium')
  try {
    m.step(3.1, 0, 0, aid)
    let aiHits = 0,
      points = 0
    for (let i = 0; i < 60000 && points < 6; i++) {
      if (m.phase === 'Ready' && m.score.server === 0) m.press(null, aid, 0)
      // Return every shuttle while it is in reach by pressing near contact.
      if (m.phase === 'Rally' && m.receiver === 0 && m.forecast && !m.pending) {
        const left = m.forecast.intercept.time - m.flight
        if (left < 0.25 && left > 0) m.press(null, aid, 0)
      }
      const phase = m.phase,
        strokes = m.strokesPlayed
      m.step(dt, 0, 0, aid)
      if (m.strokesPlayed > strokes && m.hitBy === 1) aiHits++
      if (phase !== 'Point' && m.phase === 'Point') points++
    }
    expect(aiHits).toBeGreaterThan(0)
    expect(points).toBeGreaterThanOrEqual(6)
    expect(m.phase).not.toBe('Result')
    expect(m.score.winner).toBeNull()
    expect(Math.max(...m.score.points)).toBeGreaterThanOrEqual(1)
  } finally {
    rig.dispose()
  }
})

test('the browser shows the Training dialog, plays a rally against Alex and restarts', async ({
  page,
}) => {
  await page.goto('/')
  await page.click('#training')
  await expect(page.locator('#training-setup')).toBeVisible()
  await page.selectOption('#training-level', 'Easy')
  await page.click('#start-training')
  await expect(page.locator('#mode')).toContainText('TRAINING')
  await expect(page.locator('#game')).toHaveClass(/free/)
  await expect(page.locator('#shots')).toBeHidden()
  await expect(page.locator('#swing')).toHaveText('Short serve', {
    timeout: 20000,
  })
  await page.mouse.click(600, 300, { button: 'right' })
  await expect(page.locator('#swing')).toHaveText('Hit')
  // Alex answers: the call shows our heavy serve first, then the rally or a point.
  await expect(page.locator('#point0, #point1').first()).toBeVisible()
  await expect(page.locator('#call')).toHaveText(/\+1|Hit now|Out|Smash|Clear|Drop|Drive|Defense|Serve/, {
    timeout: 15000,
  })
  await page.click('#retry')
  await expect(page.locator('#mode')).toContainText('RALLY 0')
})

test('the court is redrawn every frame in Training, before and after the serve', async ({
  page,
}) => {
  // A local match changes in place, so the view must not skip frames for it.
  await page.addInitScript(() => {
    ;(window as any).__renders = 0
    const clear = WebGL2RenderingContext.prototype.clear
    WebGL2RenderingContext.prototype.clear = function (...a) {
      ;(window as any).__renders++
      return clear.apply(this, a)
    }
  })
  await page.goto('/')
  await page.click('#training')
  await page.click('#start-training')
  await expect(page.locator('#swing')).toHaveText('Short serve', {
    timeout: 20000,
  })
  const renders = async (ms: number) => {
    const before = await page.evaluate(() => (window as any).__renders)
    await page.waitForTimeout(ms)
    return (await page.evaluate(() => (window as any).__renders)) - before
  }
  expect(await renders(1000)).toBeGreaterThan(30)
  await page.mouse.click(600, 300)
  await page.waitForTimeout(300)
  expect(await renders(1000)).toBeGreaterThan(30)
})

test('the mouse aims: a reticle follows the pointer over the rival half and clicking still serves', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1100, height: 650 })
  await page.goto('/')
  await page.click('#training')
  await page.click('#start-training')
  await expect(page.locator('#swing')).toHaveText('Short serve', {
    timeout: 20000,
  })
  await expect(page.locator('#grade')).toContainText('Mouse aims')
  const shot = async (x: number, y: number) => {
    await page.mouse.move(x, y, { steps: 4 })
    await page.waitForTimeout(250)
    return page.locator('#court').screenshot()
  }
  const far = await shot(450, 280)
  const farRight = await shot(700, 280)
  const parked = await shot(550, 640)
  expect(far.equals(farRight)).toBe(false)
  expect(far.equals(parked)).toBe(false)
  await page.mouse.move(450, 280)
  await page.mouse.click(450, 280)
  await expect(page.locator('#swing')).toHaveText('Hit')
  expect(errors).toEqual([])
})

test('mouse aiming works in Play vs AI and the Settings switch turns it off and keeps that choice', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 650 })
  // Reduced motion freezes the idle sway so two screenshots differ only by the reticle.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.locator('#play')).toBeVisible()
  await page.click('#settings')
  await expect(page.locator('#mouseaim')).toBeChecked()
  await page.click('#preferences form button')
  const reticleShots = async () => {
    await page.mouse.move(450, 280, { steps: 3 })
    await page.waitForTimeout(250)
    const a = await page.locator('#court').screenshot()
    await page.mouse.move(700, 280, { steps: 3 })
    await page.waitForTimeout(250)
    return [a, await page.locator('#court').screenshot()]
  }
  const startMatch = async () => {
    await page.click('#play')
    await page.click('#start')
    await expect(page.locator('#swing')).toHaveText('Serve', { timeout: 20000 })
  }
  await startMatch()
  const [on1, on2] = await reticleShots()
  expect(on1.equals(on2)).toBe(false)
  await page.click('#pause')
  await page.click('#options')
  await page.uncheck('#mouseaim')
  await page.click('#preferences form button')
  await page.click('#exit')
  await page.reload()
  await page.click('#settings')
  await expect(page.locator('#mouseaim')).not.toBeChecked()
  await page.click('#preferences form button')
  await startMatch()
  const [off1, off2] = await reticleShots()
  expect(off1.equals(off2)).toBe(true)
})
