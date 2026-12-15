import { expect, test } from '@playwright/test'
import { dt } from '../src/flight'
import { Match } from '../src/match'
import { movement, clamp, type Rig } from '../src/movement'
import { sign } from '../src/rules'

const manual = { automatic: false, simple: false, single: false, window: 1 }
const automatic = { ...manual, automatic: true }

async function room(random = () => 0.5) {
  const rig = await movement()
  const m = new Match(rig, 'Medium', true, () => {}, random, true, true)
  return { rig, m }
}
// Drive each chair toward world-space targets, in its own local axes.
function goTo(m: Match, rig: Rig, targets: { x: number; z: number }[], max = 8) {
  const input = (side: 0 | 1) => {
    const c = rig.chairs[side],
      s = sign(side),
      t = targets[side]
    return {
      x: clamp((t.x - c.x) * 3) * s,
      z: clamp((t.z - c.z) * 3) * s,
      assist: manual,
    }
  }
  for (let t = 0; t < max; t += 0.02) {
    const host = input(0)
    m.step(0.02, host.x, host.z, manual, input(1))
  }
}

test('free rooms start on the full court and keep chairs where players leave them', async () => {
  const { rig, m } = await room()
  try {
    expect(m.free).toBe(true)
    // No lane or short-line limit: roll wide and right up to the net.
    goTo(m, rig, [{ x: 2.3, z: 1.0 }, { x: -2.3, z: -1.0 }], 6)
    expect(rig.chairs[0].x).toBeGreaterThan(2.1)
    expect(rig.chairs[0].z).toBeLessThan(1.3)
    expect(rig.chairs[1].x).toBeLessThan(-2.1)
    expect(rig.chairs[1].z).toBeGreaterThan(-1.3)
    // The net still stops them.
    goTo(m, rig, [{ x: 2.3, z: -3 }, { x: -2.3, z: 3 }], 4)
    expect(rig.chairs[0].z).toBeGreaterThan(0)
    expect(rig.chairs[1].z).toBeLessThan(0)
  } finally {
    rig.dispose()
  }
})

test('the server carries the shuttle and anyone but the server cannot serve', async () => {
  const { rig, m } = await room()
  try {
    m.step(3.1, 0, 0, manual, { x: 0, z: 0, assist: manual })
    expect(m.phase).toBe('Ready')
    goTo(m, rig, [{ x: 2, z: 2 }, { x: 0, z: -4.6 }], 4)
    // The shuttle moves with the server instead of hanging in the air.
    expect(m.ball.x).toBeCloseTo(rig.chairs[0].x + 0.46, 2)
    expect(m.ball.z).toBeCloseTo(rig.chairs[0].z - 0.64, 2)
    m.pressFor(1, null, manual, 0)
    expect(m.strokesPlayed).toBe(0)
    // No circles to find: the server can serve from wherever they are.
    m.pressFor(0, null, manual, 0)
    expect(m.strokesPlayed).toBe(1)
    expect(m.lastShot).toBe('Serve')
  } finally {
    rig.dispose()
  }
})

test('light serves land short and heavy serves land deep, both in the service court', async () => {
  const landing = async (heavy: boolean) => {
    const { rig, m } = await room()
    try {
      m.step(3.1, 0, 0, manual, { x: 0, z: 0, assist: manual })
      m.pressFor(0, heavy ? 'Smash' : null, manual, 0)
      expect(m.out).toBe(false)
      return Math.abs(m.forecast!.landing.z)
    } finally {
      rig.dispose()
    }
  }
  const [short, deep] = [await landing(false), await landing(true)]
  expect(deep).toBeGreaterThan(short + 0.8)
  expect(deep).toBeLessThan(5.94)
})

test('after a point the shuttle flies to the next server and nobody is moved', async () => {
  const { rig, m } = await room()
  try {
    const idle = { x: 0, z: 0, assist: manual }
    m.step(3.1, 0, 0, manual, idle)
    m.pressFor(0, 'Smash', manual, 1)
    for (let i = 0; i < 400 && m.phase === 'Rally'; i++)
      m.step(dt, 0, 0, manual, idle)
    expect(m.phase).toBe('Point')
    const before = rig.chairs.map(({ x, z }) => ({ x, z }))
    const winner = m.score.points[0] > m.score.points[1] ? 0 : 1
    const ballAtPoint = { ...m.ball }
    m.step(1.5, 0, 0, manual, idle)
    // Mid-flight: the shuttle is in the air between the landing spot and the server.
    expect(m.phase).toBe('Point')
    expect(m.ball.y).toBeGreaterThan(ballAtPoint.y + 0.1)
    m.step(1.0, 0, 0, manual, idle)
    expect(m.phase).toBe('Ready')
    expect(m.score.server).toBe(winner)
    rig.chairs.forEach((c, i) => {
      expect(c.x).toBeCloseTo(before[i].x, 3)
      expect(c.z).toBeCloseTo(before[i].z, 3)
    })
    const s = m.score.server,
      chair = rig.chairs[s]
    expect(m.ball.x).toBeCloseTo(chair.x + sign(s) * 0.46, 2)
    expect(m.ball.z).toBeCloseTo(chair.z - sign(s) * 0.64, 2)
    expect(m.ball.vx + m.ball.vy + m.ball.vz).toBe(0)
    // Serving is available straight away.
    m.pressFor(s, null, manual, 0)
    expect(m.strokesPlayed).toBe(2)
  } finally {
    rig.dispose()
  }
})

test('a queued swing slides a standing receiver under the shuttle', async () => {
  const { rig, m } = await room()
  try {
    const idle = { x: 0, z: 0, assist: { ...manual, window: 1.5 } }
    const wide = { ...manual, window: 1.5 }
    m.step(3.1, 0, 0, wide, idle)
    m.pressFor(0, null, wide, 1)
    const intercept = m.forecast!.intercept
    const start = rig.chairs[1].x
    // Press while still a little early; the receiver never touches the stick.
    while (m.phase === 'Rally' && m.flight < intercept.time - 0.3)
      m.step(dt, 0, 0, wide, idle)
    m.pressFor(1, null, wide, 0)
    expect(m.pending).not.toBeNull()
    for (let i = 0; i < 90 && m.strokesPlayed < 2; i++)
      m.step(dt, 0, 0, wide, idle)
    expect(m.strokesPlayed).toBe(2)
    expect(m.hitBy).toBe(1)
    expect(Math.abs(rig.chairs[1].x - start)).toBeGreaterThan(0.05)
  } finally {
    rig.dispose()
  }
})

test('light hits clear or drop and heavy hits smash high contacts or drive low ones', async () => {
  const { rig, m } = await room()
  try {
    const guest = { x: 0, z: 0, assist: automatic }
    const step = () => m.step(dt, 0, 0, automatic, guest)
    m.step(3.1, 0, 0, manual, { x: 0, z: 0, assist: manual })
    m.pressFor(0, null, manual, 0)
    const seen = new Set<string>()
    for (let stroke = 2; stroke <= 7; stroke++) {
      const receiver = m.receiver
      const intercept = m.forecast!.intercept.time
      while (m.phase === 'Rally' && m.flight < intercept - 0.05) step()
      if (m.phase !== 'Rally') break
      const heavy = stroke % 2 === 0
      m.pressFor(receiver, heavy ? 'Smash' : null, automatic, 0)
      for (let i = 0; i < 30 && m.strokesPlayed < stroke; i++) step()
      if (m.strokesPlayed < stroke) break
      seen.add(m.lastShot)
      if (heavy) expect(['Smash', 'Drive']).toContain(m.lastShot)
      else expect(['Clear', 'Drop']).toContain(m.lastShot)
    }
    expect(seen.size).toBeGreaterThan(1)
  } finally {
    rig.dispose()
  }
})

for (const server of [0, 1] as const)
  test(`free rooms buffer an early swing from either player (server ${server})`, async () => {
    const rig = await movement()
    try {
      const m = new Match(rig, 'Medium', true, () => {}, () => 0.5, true, true)
      m.score.server = server
      m.prepare()
      m.step(3.1, 0, 0, manual, { x: 0, z: 0, assist: manual })
      m.pressFor(server, null, manual, 0)
      const receiver = m.receiver
      // Press as soon as the shuttle leaves the racket, far too early for the old window.
      m.step(0.1, 0, 0, manual, { x: 0, z: 0, assist: manual })
      m.pressFor(receiver, null, manual, 0)
      expect(m.pending).not.toBeNull()
      for (let i = 0; i < 600 && m.strokesPlayed < 2; i++)
        m.step(dt, 0, 0, manual, { x: 0, z: 0, assist: manual })
      expect(m.strokesPlayed).toBe(2)
      expect(m.hitBy).toBe(receiver)
      expect(m.feedback).not.toBe('Early')
    } finally {
      rig.dispose()
    }
  })
