import { expect, test } from '@playwright/test'
import { dt } from '../src/flight'
import { Match } from '../src/match'
import { movement } from '../src/movement'

const aid = { automatic: false, simple: false, single: false, window: 1 }

test('a Standard room on the open court plays best of 3 to a winner without resetting anyone', async () => {
  const rig = await movement()
  try {
    const m = new Match(rig, 'Medium', false, () => {}, () => 0.5, true, true)
    const idle = { x: 0, z: 0, assist: aid }
    m.step(3.1, 0, 0, aid, idle)
    // Park the guest well to the side; free rooms must never teleport anyone.
    m.step(1.2, 0, 0, aid, { x: 1, z: 0, assist: aid })
    const parked = { x: rig.chairs[1].x, z: rig.chairs[1].z }
    expect(m.free).toBe(true)
    expect(m.score.quick).toBe(false)
    let guard = 0
    while (m.phase !== 'Result' && guard++ < 400000) {
      if (m.phase === 'Ready' && m.score.server === 0) m.pressFor(0, null, aid, 0.6)
      m.step(dt, 0, 0, aid, idle)
    }
    expect(m.phase).toBe('Result')
    expect(m.score.winner).toBe(0)
    expect(m.score.games).toEqual([2, 0])
    expect(m.score.history).toHaveLength(2)
    expect(Math.max(...m.score.history.map((g) => g[0]))).toBeGreaterThanOrEqual(21)
    expect(Math.abs(rig.chairs[1].x - parked.x)).toBeLessThan(0.2)
    expect(Math.abs(rig.chairs[1].z - parked.z)).toBeLessThan(0.2)
  } finally {
    rig.dispose()
  }
})
