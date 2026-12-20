import { expect, test } from '@playwright/test'
import { dt } from '../src/flight'
import { Match } from '../src/match'
import { movement } from '../src/movement'

const aid = { automatic: false, simple: false, single: false, window: 1 }

// Serve, return with a pointed light/heavy hit and report where the forecast lands.
async function landing(
  aim: { x: number; z: number } | null,
  heavy: boolean,
  side: 0 | 1 = 0,
) {
  const rig = await movement()
  try {
    const m = new Match(rig, 'Easy', true, () => {}, () => 0.5, true, true)
    m.score.server = side === 0 ? 1 : 0
    m.prepare()
    const idle = { x: 0, z: 0, assist: aid }
    m.step(3.1, 0, 0, aid, idle)
    m.pressFor(m.score.server, null, aid, 0)
    const hitter = m.receiver
    const mirror = hitter === 1 ? -1 : 1
    const left = m.forecast!.intercept.time - 0.1
    while (m.phase === 'Rally' && m.flight < left) m.step(dt, 0, 0, aid, idle)
    const world = aim && { x: aim.x * mirror, z: aim.z * mirror }
    m.pressFor(hitter, heavy ? 'Smash' : null, aid, 0, 0, world)
    for (let i = 0; i < 120 && m.strokesPlayed < 2; i++)
      m.step(dt, 0, 0, aid, idle)
    expect(m.strokesPlayed).toBe(2)
    const l = m.forecast!.landing
    return { x: l.x * mirror, z: l.z * mirror, shot: m.lastShot, out: m.out }
  } finally {
    rig.dispose()
  }
}

for (const side of [0, 1] as const)
  for (const aim of [
    { x: -2.0, z: -5.6 },
    { x: 2.0, z: -5.6 },
    { x: -1.5, z: -2.2 },
    { x: 1.8, z: -2.1 },
    { x: 0, z: -4 },
  ])
    test(`a light hit lands near the pointed spot ${aim.x},${aim.z} (hitter ${side})`, async () => {
      const r = await landing(aim, false, side)
      expect(r.out).toBe(false)
      expect(Math.abs(r.x - aim.x)).toBeLessThan(0.6)
      expect(Math.abs(r.z - aim.z)).toBeLessThan(0.7)
    })

test('different aims give different landings and the shot follows the depth', async () => {
  const left = await landing({ x: -2, z: -5.5 }, false)
  const right = await landing({ x: 2, z: -5.5 }, false)
  const short = await landing({ x: 0, z: -2.1 }, false)
  expect(right.x - left.x).toBeGreaterThan(3)
  expect(left.shot).toBe('Clear')
  expect(short.shot).toBe('Drop')
  expect(Math.abs(short.z)).toBeLessThan(2.8)
  const smash = await landing({ x: 1, z: -4.5 }, true)
  expect(['Smash', 'Drive']).toContain(smash.shot)
  expect(Math.abs(smash.x - 1)).toBeLessThan(0.8)
})

// Match modes: the six shots keep their buttons, the mouse only chooses the spot.
for (const sport of ['WH1', 'SL3', 'SL4'] as const)
  for (const shot of ['Clear', 'Drop', 'Smash'] as const)
    test(`${sport} match: a ${shot} lands on the pointed spot inside the court`, async () => {
      const rig = await movement()
      try {
        const m = new Match(rig, 'Easy', true, () => {}, () => 0.5, false, false, sport)
        const auto = { ...aid, automatic: true }
        // The AI serves first, so the human is the receiver.
        m.score.server = 1
        m.prepare()
        m.step(3.1, 0, 0, auto)
        for (let i = 0; i < 300 && m.phase !== 'Rally'; i++) m.step(dt, 0, 0, auto)
        expect(m.phase).toBe('Rally')
        const left = m.forecast!.intercept.time - 0.1
        while (m.phase === 'Rally' && m.flight < left) m.step(dt, 0, 0, auto)
        // Aim at the far left of the singles lane, mid court.
        m.press(shot, auto, 0, 0, { x: -1.1, z: -4.2 })
        for (let i = 0; i < 200 && m.strokesPlayed < 2; i++) m.step(dt, 0, 0, auto)
        expect(m.strokesPlayed).toBe(2)
        expect(m.hitBy).toBe(0)
        const l = m.forecast!.landing
        expect(Math.abs(l.x - -1.1)).toBeLessThan(0.45)
        expect(Math.abs(l.z - -4.2)).toBeLessThan(0.9)
      } finally {
        rig.dispose()
      }
    })
