import { expect, test } from '@playwright/test'
import { dt } from '../src/flight'
import { Match } from '../src/match'
import { movement } from '../src/movement'

const assist = { automatic: false, simple: false, single: false, window: 1 }

for (const { receiver, x, z, label } of [
  { receiver: 0, x: -2.48, z: 2.05, label: 'host left' },
  { receiver: 0, x: 2.48, z: 2.05, label: 'host right' },
  { receiver: 1, x: 2.48, z: -2.05, label: 'guest left' },
  { receiver: 1, x: -2.48, z: -2.05, label: 'guest right' },
] as const) {
  test(`repeated swings return a wide in-bounds drop in free roam (${label})`, async () => {
    const rig = await movement()
    try {
      const match = new Match(rig, 'Hard', true, () => {}, () => 0.5, true, true)
      Object.assign(match.ball, { x: -x * 0.7, y: 1.35, z: -Math.sign(z) * 3.5 })
      match.strike(receiver === 0 ? 1 : 0, 'Drop', 0, 1, 0, { x, z })
      expect(match.out).toBe(false)

      // Tap Swing every tenth of a second, without any directional input.
      const idle = { x: 0, z: 0, assist }
      for (let i = 0; i < 300 && match.phase === 'Rally' && match.receiver === receiver; i++) {
        if (i % 12 === 0) match.pressFor(receiver, null, assist, 0)
        match.step(dt, 0, 0, assist, idle)
      }

      expect(match.strokesPlayed, match.message).toBe(2)
      expect(match.hitBy).toBe(receiver)
    } finally {
      rig.dispose()
    }
  })
}
