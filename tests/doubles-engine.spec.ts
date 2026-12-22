import { expect, test } from '@playwright/test'
import { contact, dt, predict, strokes } from '../src/flight'
import { movement } from '../src/movement'
import {
  DoublesMatch,
  type DoublesFormat,
  type DoublesShot,
} from '../src/doubles'
import { courtFor, sign, validLanding, type Side } from '../src/rules'
import { serveHeight, type Sport } from '../src/sport'

test('four movement slots share the full team half, with no teammate lanes', async () => {
  const rig = await movement(4)
  try {
    rig.reset()
    expect(rig.chairs.map((chair) => Math.sign(chair.z))).toEqual([
      1, 1, -1, -1,
    ])
    expect(rig.chairs[0].x).not.toBe(rig.chairs[1].x)
    expect(rig.chairs[2].x).not.toBe(rig.chairs[3].x)
    for (let i = 0; i < 3 / dt; i++) {
      rig.drive(1, 1, -1, false)
      rig.drive(3, -1, 1, false)
      rig.integrate()
    }
    expect(rig.chairs[1].x).toBeGreaterThan(2.4)
    expect(rig.chairs[3].x).toBeLessThan(-2.4)
    expect(rig.chairs[1].z).toBeCloseTo(0.5, 1)
    expect(rig.chairs[3].z).toBeCloseTo(-0.5, 1)
  } finally {
    rig.dispose()
  }
})

const idle = Array.from({ length: 4 }, () => ({ x: 0, z: 0 }))

async function withMatch(
  play: (match: DoublesMatch) => void,
  format: DoublesFormat = 'quick',
  sport: Sport = 'WH1',
) {
  const rig = await movement(4)
  try {
    const match = new DoublesMatch(rig, format, sport, () => 0.5)
    match.step(3.1, idle)
    expect(match.phase).toBe('Ready')
    play(match)
  } finally {
    rig.dispose()
  }
}

function until(match: DoublesMatch, predicate: () => boolean) {
  for (let i = 0; i < 600 && !predicate(); i++) match.step(dt, idle)
  expect(predicate()).toBe(true)
}

test('only the server can serve; the ready shuttle follows the moving server', async () => {
  await withMatch((m) => {
    expect(m.doubles.serverPlayer).toBe(0)
    expect(m.doubles.hitterPlayer).toBe(0)
    m.pressFor(1, null, 0, 0, null)
    m.pressFor(2, 'Smash', 0, 0, null)
    m.pressFor(0, 'Clear' as unknown as DoublesShot, 0, 0, null)
    expect(m.strokesPlayed).toBe(0)
    const x = m.ball.x
    m.step(0.25, [{ x: -1, z: 0 }, ...idle.slice(1)])
    expect(m.ball.x).toBeLessThan(x - 0.5)
    m.pressFor(0, null, 0, 0, { x: -2, z: -3.6 })
    expect(m.phase).toBe('Rally')
    expect(m.forecast?.landing.x).toBeCloseTo(-2, 2)
    expect(m.receiver).toBe(1)
    expect(m.strokesPlayed).toBe(1)
  })
})

function landAt(m: DoublesMatch, x: number, z: number) {
  Object.assign(m.ball, { x, y: 0.02, z, vx: 0, vy: -1, vz: 0 })
  m.step(dt, idle)
}

function playPoint(m: DoublesMatch, winner: Side) {
  m.pressFor(m.doubles.serverPlayer, 'Smash', 0, 0, null)
  expect(m.phase).toBe('Rally')
  // Let the real serve play out, or force a landing beyond the sideline.
  if (winner !== m.hitBy) landAt(m, 2.8, m.hitBy ? 4 : -4)
  until(m, () => m.phase === 'Point' || m.phase === 'Result')
  expect(m.score.server).toBe(winner)
}

function nextPoint(m: DoublesMatch, winner: Side) {
  playPoint(m, winner)
  until(m, () => m.phase === 'Ready')
}

for (const sport of ['WH1', 'SL3'] as const) {
  for (const [spot, side, move, aimed] of [
    ['near the net', 0, { x: 0, z: -1 }, false],
    ['wide at the net', 1, { x: 1, z: -1 }, true],
    ['wide at the back', 0, { x: 1, z: 1 }, true],
  ] as const) {
    for (const shot of [null, 'Smash'] as const) {
      test(`${sport} ${shot ? 'heavy' : 'light'} ${aimed ? 'aimed ' : ''}serve ${spot} clears the net`, async () => {
        await withMatch(
          (m) => {
            if (side === 1) nextPoint(m, side)
            const slot = m.doubles.serverPlayer
            const s = sign(side)
            m.step(
              4,
              idle.map((input, i) => (i === slot ? move : input)),
            )
            m.step(0.5, idle)
            const chairs = m.rig.chairs.map(({ x, z }) => ({ x, z }))
            const server = chairs[slot]
            if (move.z < 0) expect(Math.abs(server.z)).toBeLessThan(0.56)
            else expect(Math.abs(server.z)).toBeGreaterThan(6)
            if (aimed) expect(server.x * s).toBeGreaterThan(2.45)
            const court = courtFor(sport, true)
            const aim = aimed
              ? {
                  x: -s * 2.45,
                  z:
                    -s *
                    (shot
                      ? court.service - 0.12
                      : Math.max(1.05, court.short + 0.1)),
                }
              : null
            const release = { x: m.ball.x, y: m.ball.y, z: m.ball.z }
            m.pressFor(slot, shot, 0, 0, aim)
            expect(m.contactPoint).toEqual(release)
            expect(release.y).toBe(serveHeight(sport))
            expect(release.z * s).toBeGreaterThan(0)
            expect(
              Math.hypot(release.x - server.x, release.z - server.z),
            ).toBeLessThan(0.8)
            if (move.z > 0)
              expect(release.z).toBeCloseTo(server.z - s * 0.64, 3)
            expect(m.forecast?.event).toBe('Floor')
            expect(m.out).toBe(false)
            const landing = m.forecast!.landing
            expect(
              validLanding(
                landing,
                m.receiver,
                true,
                sport,
                m.score.points[side],
                true,
              ),
            ).toBe(true)
            expect(landing.x).toBeCloseTo(aim?.x ?? 0, 2)
            expect(landing.z).toBeCloseTo(
              aim?.z ?? -s * (strokes.Serve.depth + (shot ? 0.78 : -0.67)),
              2,
            )

            // Measure the real fixed-step crossing, then let the unreturned serve score.
            let before = { ...m.ball }
            until(m, () => {
              if (m.ball.z * s <= 0 || m.phase !== 'Rally') return true
              before = { ...m.ball }
              return false
            })
            expect(m.phase).toBe('Rally')
            expect(m.ball.z * s).toBeLessThanOrEqual(0)
            const t = before.z / (before.z - m.ball.z)
            const netX = before.x + t * (m.ball.x - before.x)
            const netY = before.y + t * (m.ball.y - before.y)
            expect(Math.abs(netX)).toBeLessThanOrEqual(3.05)
            expect(netY).toBeGreaterThanOrEqual(
              1.525 + 0.025 * (netX / 3.05) ** 2 + 0.013,
            )
            until(m, () => m.phase === 'Point')
            expect(m.message).toBe(`${side ? 'Red' : 'Blue'} +1 · In`)
            expect(m.ball).toMatchObject({
              x: landing.x,
              y: landing.y,
              z: landing.z,
            })
            expect(m.rig.chairs.map(({ x, z }) => ({ x, z }))).toEqual(chairs)
          },
          'quick',
          sport,
        )
      })
    }
  }
}

test('rally winners keep their server or regain serve with the alternate partner', async () => {
  await withMatch((m) => {
    nextPoint(m, 0)
    expect(m.doubles.serverPlayer).toBe(0)
    nextPoint(m, 1)
    expect(m.doubles.serverPlayer).toBe(2)
    nextPoint(m, 1)
    expect(m.doubles.serverPlayer).toBe(2)
    nextPoint(m, 0)
    expect(m.doubles.serverPlayer).toBe(1)
    nextPoint(m, 1)
    expect(m.doubles.serverPlayer).toBe(3)
    expect(m.score.points).toEqual([2, 3])
  })
})

test('the point pause flies the shuttle to the next server without resetting chairs', async () => {
  await withMatch((m) => {
    m.step(0.25, [idle[0], { x: 0, z: 1 }, idle[2], { x: -1, z: 0 }])
    m.pressFor(0, 'Smash', 0, 0, null)
    until(m, () => m.phase === 'Point')
    const chairs = m.rig.chairs.map(({ x, z }) => [x, z])
    const from = { x: m.ball.x, y: m.ball.y, z: m.ball.z }
    m.step(0.4, idle)
    expect(m.ball).toMatchObject(from)
    m.step(0.7, idle)
    expect(m.phase).toBe('Point')
    expect(m.ball.y).toBeGreaterThan(1)
    expect(m.ball.z).toBeGreaterThan(from.z)
    until(m, () => m.phase === 'Ready')
    expect(m.rig.chairs.map(({ x, z }) => [x, z])).toEqual(chairs)
    expect(m.ball.x).toBeCloseTo(m.rig.chairs[0].x + 0.46, 3)
  })
})

// Put the live rally at a controlled contact height; real movement, contact,
// timing and flight still run in the engine.
function incoming(m: DoublesMatch, x: number, y = 1.25) {
  m.pressFor(0, null, 0, 0, null)
  Object.assign(m.ball, { x, y, z: -3.9, vx: 0, vy: -1, vz: -2 })
  m.forecast = predict(m.ball, m.sport)
  m.out = false
}

test('a farther first swing cannot block its teammate from returning the shuttle', async () => {
  await withMatch((m) => {
    incoming(m, -0.9)
    expect(contact(m.ball, m.rig.chairs[2], 1, m.sport)).toBe(false)
    expect(contact(m.ball, m.rig.chairs[3], 1, m.sport)).toBe(true)
    m.pressFor(0, 'Smash', 0, 0, null)
    m.pressFor(2, 'Smash', 0, 0, null)
    m.pressFor(3, null, 0, 0, { x: 1.6, z: 5.4 })
    m.step(dt, idle)
    expect(m.strokesPlayed).toBe(2)
    expect(m.doubles.hitterPlayer).toBe(3)
    expect(m.doubles.feedbackByPlayer[3]).toBe('Perfect')
    expect(m.hitBy).toBe(1)
    expect(m.receiver).toBe(0)
    expect(m.lastShot).toBe('Clear')
    expect(m.forecast?.landing.x).toBeCloseTo(1.6, 2)
    expect(m.forecast?.landing.z).toBeCloseTo(5.4, 2)
  })
})

for (const [x, expected] of [
  [-0.12, 2],
  [-0.23, 3],
] as const) {
  test(`one return is credited to slot ${expected} when both teammates reach x=${x}`, async () => {
    await withMatch((m) => {
      incoming(m, x)
      expect(contact(m.ball, m.rig.chairs[2], 1, m.sport)).toBe(true)
      expect(contact(m.ball, m.rig.chairs[3], 1, m.sport)).toBe(true)
      m.pressFor(expected === 2 ? 3 : 2, null, 0, 0, null)
      m.pressFor(expected, 'Smash', 0, 0, null)
      m.step(0.3, idle)
      expect(m.strokesPlayed).toBe(2)
      expect(m.doubles.hitterPlayer).toBe(expected)
      expect(m.lastShot).toBe('Smash')
    })
  })
}

test('early swings queue but only one receiving teammate gets auto-motion', async () => {
  await withMatch((m) => {
    m.pressFor(0, null, 0, 0, { x: 0.9, z: -5.6 })
    const before = m.rig.chairs.map(({ x, z }) => ({ x, z }))
    m.pressFor(3, null, 0, 0, null)
    m.pressFor(2, null, 0, 0, null)
    m.step(0.22, idle)
    const { x, z } = m.rig.chairs[2]
    expect(Math.hypot(x - before[2].x, z - before[2].z)).toBeGreaterThan(0.12)
    expect(m.rig.chairs[3]).toMatchObject(before[3])
    expect(m.strokesPlayed).toBe(1)
    until(m, () => m.strokesPlayed === 2)
    expect(m.doubles.hitterPlayer).toBe(2)
    expect(m.doubles.feedbackByPlayer[2]).toBe('Good')
  })
})

test('a queued swing can hit within actual reach before the predicted intercept', async () => {
  await withMatch((m) => {
    incoming(m, -0.9, 2.03)
    expect(m.forecast!.intercept.time).toBeGreaterThan(0.1)
    expect(contact(m.ball, m.rig.chairs[3], 1, m.sport)).toBe(true)
    m.pressFor(3, 'Smash', 0, 0, null)
    m.step(dt, idle)
    expect(m.doubles.hitterPlayer).toBe(3)
    expect(m.lastShot).toBe('Smash')
  })
})

test('both Red slots mirror local movement while all four can steer between rallies', async () => {
  await withMatch((m) => {
    const before = m.rig.chairs.map(({ x, z }) => ({ x, z }))
    m.step(
      0.25,
      idle.map(() => ({ x: 1, z: -1 })),
    )
    for (let slot = 0; slot < 4; slot++) {
      const sign = slot < 2 ? 1 : -1
      const { x, z } = m.rig.chairs[slot]
      expect(sign * (x - before[slot].x)).toBeGreaterThan(0.4)
      expect(sign * (z - before[slot].z)).toBeLessThan(-0.4)
    }
  })
})

for (const [sport, winner] of [
  ['WH1', 1],
  ['SL3', 0],
] as const) {
  test(`${sport} uses its open-court forecourt line, not a service box`, async () => {
    await withMatch(
      (m) => {
        m.pressFor(0, null, 0, 0, null)
        landAt(m, 2.4, -1.2)
        expect(m.phase).toBe('Point')
        expect(m.score.server).toBe(winner)
        expect(m.message).toContain(winner ? 'Service out' : 'In')
      },
      'standard',
      sport,
    )
  })
}

test('a net fault awards one point to the receiving team', async () => {
  await withMatch((m) => {
    m.pressFor(0, null, 0, 0, null)
    Object.assign(m.ball, { x: 0, y: 1, z: 0.01, vx: 0, vy: 0, vz: -3 })
    m.step(0.25, idle)
    expect(m.phase).toBe('Point')
    expect(m.message).toBe('Red +1 · Net fault')
    expect(m.score.points).toEqual([0, 1])
  })
})

test('Quick ends at five and the Result rejects further serves or movement', async () => {
  await withMatch((m) => {
    for (let i = 0; i < 4; i++) nextPoint(m, 0)
    playPoint(m, 0)
    expect(m.phase).toBe('Result')
    expect(m.score.winner).toBe(0)
    expect(m.score.history).toEqual([[5, 0]])
    const x = m.rig.chairs[0].x
    m.step(3, [{ x: 1, z: 0 }])
    m.pressFor(0, 'Smash', 0, 0, null)
    expect(m.rig.chairs[0].x).toBe(x)
    expect(m.strokesPlayed).toBe(5)
    expect(m.phase).toBe('Result')
  })
})

test('Standard plays a best of three with fixed ends and an inter-game pause', async () => {
  await withMatch((m) => {
    for (let i = 0; i < 20; i++) nextPoint(m, 0)
    m.step(
      0.25,
      idle.map((input, slot) => ({ ...input, x: slot % 2 ? 1 : -1 })),
    )
    m.step(0.5, idle)
    const chairs = m.rig.chairs.map(({ x, z }) => ({ x, z }))
    playPoint(m, 0)
    expect(m.message).toBe('Blue +1 · In')
    expect(m.switched).toBe(false)
    expect(m.score.games).toEqual([1, 0])
    expect(m.score.points).toEqual([0, 0])
    expect(m.score.end).toBe(1)
    m.step(2, idle)
    expect(m.phase).toBe('Point')
    until(m, () => m.phase === 'Ready')
    expect(m.doubles.serverPlayer).toBe(0)
    expect(m.rig.chairs.map(({ x, z }) => ({ x, z }))).toEqual(chairs)
    for (let i = 0; i < 21; i++) nextPoint(m, 1)
    expect(m.score.games).toEqual([1, 1])
    expect(m.score.end).toBe(1)
    expect(m.doubles.serverPlayer).toBe(2)
    for (let i = 0; i < 10; i++) nextPoint(m, 1)
    playPoint(m, 1)
    expect(m.message).toBe('Red +1 · In')
    expect(m.switched).toBe(false)
    expect(m.score.points).toEqual([0, 11])
    expect(m.score.end).toBe(1)
    m.step(2, idle)
    expect(m.phase).toBe('Ready')
    expect(m.rig.chairs.map(({ x, z }) => ({ x, z }))).toEqual(chairs)
    for (let i = 0; i < 9; i++) nextPoint(m, 1)
    playPoint(m, 1)
    expect(m.phase).toBe('Result')
    expect(m.score.winner).toBe(1)
    expect(m.score.history).toEqual([
      [21, 0],
      [0, 21],
      [0, 21],
    ])
  }, 'standard')
})

test('No Limit keeps counting past the scored formats without a result', async () => {
  await withMatch((m) => {
    for (let i = 0; i < 22; i++) nextPoint(m, 0)
    expect(m.phase).toBe('Ready')
    expect(m.score.points).toEqual([22, 0])
    expect(m.score.winner).toBeNull()
    expect(m.score.history).toEqual([])
  }, 'free')
})
