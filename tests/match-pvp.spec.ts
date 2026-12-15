import { expect, test } from '@playwright/test'
import { dt } from '../src/flight'
import { Match, type Effect } from '../src/match'
import { movement } from '../src/movement'
import { other } from '../src/rules'

const manual = { automatic: false, simple: false, single: false, window: 1 }

test('only the serving human can start play and points decide the next server', async () => {
  const rig = await movement()
  try {
    const effects: Effect[] = []
    const m = new Match(rig, 'Medium', true, (e) => effects.push(e), () => 0.5, true)
    m.pressFor(0, null, manual, 0)
    m.step(3.1, 0, 0, manual)
    m.pressFor(1, null, manual, 0)
    expect(m.phase).toBe('Ready')
    expect(m.strokesPlayed).toBe(0)

    m.pressFor(0, null, manual, 1, -1)
    expect(m.receiver).toBe(1)
    expect(m.out).toBe(true)
    m.step(1.6, 0, 0, manual)
    expect(m.phase).toBe('Point')
    expect(m.score.points).toEqual([0, 1])
    expect(m.score.server).toBe(1)
    expect(m.message).toContain('Service out')

    m.step(8, 0, 0, manual)
    m.press(null, manual, 0)
    expect(m.phase).toBe('Ready')
    expect(m.strokesPlayed).toBe(1)
    for (let points = 2; points <= 5; points++) {
      m.pressFor(1, null, manual, 1)
      expect(m.hitBy).toBe(1)
      expect(m.receiver).toBe(0)
      expect(m.ball.vz).toBeGreaterThan(0)
      expect(m.forecast!.landing.x).toBeLessThan(0)
      expect(m.out).toBe(false)
      m.step(1.6, 0, 0, manual)
      expect(m.score.points).toEqual([0, points])
      if (points < 5) m.step(1.7, 0, 0, manual)
    }
    expect(m.phase).toBe('Result')
    expect(m.score.winner).toBe(1)
    expect(m.score.history).toEqual([[0, 5]])
    expect(effects.filter((e) => e === 'Serve')).toHaveLength(5)
  } finally {
    rig.dispose()
  }
})

test('only the receiver can return, and both humans exchange live strokes', async () => {
  const rig = await movement()
  try {
    const m = new Match(rig, 'Medium', true, () => {}, () => 0.5, true)
    const automatic = { ...manual, automatic: true }
    const guest = { x: 0, z: 0, assist: automatic }
    const step = () => m.step(dt, 0, 0, automatic, guest)
    m.step(3.1, 0, 0, automatic, guest)
    m.pressFor(0, 'Serve', automatic, 0.5)

    for (let stroke = 2; stroke <= 5; stroke++) {
      const receiver = m.receiver
      const intercept = m.forecast!.intercept.time
      while (m.phase === 'Rally' && m.flight < intercept - 0.05) step()
      expect(m.strokesPlayed).toBe(stroke - 1)
      expect(m.phase).toBe('Rally')
      m.pressFor(other(receiver), 'Drop', automatic, 0)
      expect(m.pending).toBeNull()
      m.pressFor(receiver, 'Clear', automatic, -1)
      for (let i = 0; i < 30 && m.strokesPlayed < stroke; i++) step()

      expect(m.strokesPlayed).toBe(stroke)
      expect(m.hitBy).toBe(receiver)
      expect(m.receiver).toBe(other(receiver))
      expect(m.lastShot).toBe('Clear')
      expect(m.feedback).toBe('Perfect')
      expect(Math.sign(m.forecast!.landing.x)).toBe(receiver === 0 ? -1 : 1)
    }
    expect(m.score.points).toEqual([0, 0])
    // Movement assistance alone cannot swing: let the guest leave the last clear.
    for (let i = 0; i < 270 && m.phase === 'Rally'; i++) step()
    expect(m.strokesPlayed).toBe(5)
    expect(m.phase).toBe('Point')
    expect(m.score.points).toEqual([1, 0])
  } finally {
    rig.dispose()
  }
})

test('guest manual inputs mirror the host axes without turning the chair away', async () => {
  const rig = await movement()
  try {
    const m = new Match(rig, 'Medium', true, () => {}, () => 0.5, true)
    m.step(3.1, 0, 0, manual)
    m.pressFor(0, null, manual, 0)
    const [host, guest] = rig.chairs
    const hostStart = host.z
    const guestStart = guest.z
    m.step(0.28, 1, -1, manual, { x: 1, z: -1, assist: manual })
    expect(host.x).toBeGreaterThan(0.35)
    expect(guest.x).toBeCloseTo(-host.x, 4)
    expect(host.z - hostStart).toBeLessThan(-0.35)
    expect(guest.z - guestStart).toBeCloseTo(hostStart - host.z, 4)
    expect(guest.yaw).toBeCloseTo(host.yaw, 4)
    expect(Math.abs(guest.yaw)).toBeLessThan(0.5)
  } finally {
    rig.dispose()
  }
})
