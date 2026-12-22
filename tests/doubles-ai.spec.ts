import { expect, test } from '@playwright/test'
import { dt, predict } from '../src/flight'
import { movement, type Rig } from '../src/movement'
import { DoublesMatch, type DoublesInput } from '../src/doubles'
import { DoublesAi, driveAi, shuttleOwner } from '../src/doublesAi'
import { approach, Opponent, type Difficulty } from '../src/opponent'

// Deterministic PRNG (mulberry32) for fixed-seed comparisons.
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

async function withRig(play: (rig: Rig) => void | Promise<void>) {
  const rig = await movement(4)
  try {
    await play(rig)
  } finally {
    rig.dispose()
  }
}

const neutral = (): DoublesInput[] =>
  Array.from({ length: 4 }, () => ({ x: 0, z: 0 }))

type Stroke = { slot: number; shot: string; team: number }

// Steps a match the way the room server will: AI actions feed the same
// per-slot inputs and pressFor() swings that human clients use.
function play(
  match: DoublesMatch,
  bots: (DoublesAi | null)[],
  {
    until,
    human = () => {},
    each = () => {},
    limit = 200000,
    strokes = [],
  }: {
    until: () => boolean
    human?: (inputs: DoublesInput[]) => void
    each?: () => void
    limit?: number
    strokes?: Stroke[]
  },
) {
  const inputs = neutral()
  let seen = match.strokesPlayed
  for (let i = 0; i < limit && !until(); i++) {
    human(inputs)
    driveAi(match, bots, inputs)
    match.step(dt, inputs)
    each()
    if (match.strokesPlayed !== seen) {
      seen = match.strokesPlayed
      const slot = match.doubles.hitterPlayer
      strokes.push({ slot, shot: match.lastShot, team: slot < 2 ? 0 : 1 })
    }
  }
  return strokes
}

const total = (m: DoublesMatch) => m.score.points[0] + m.score.points[1]

test('an AI in every one of the four slots serves and returns', async () => {
  await withRig((rig) => {
    const random = seeded(11)
    const match = new DoublesMatch(rig, 'free', 'WH1', random)
    const bots = [0, 1, 2, 3].map((slot) => new DoublesAi(slot, 'Hard', random))
    const strokes: Stroke[] = []
    const done = (slot: number, serve: boolean) =>
      strokes.some((s) => s.slot === slot && (s.shot === 'Serve') === serve)
    play(match, bots, {
      strokes,
      until: () =>
        total(match) >= 8 &&
        [0, 1, 2, 3].every((slot) => done(slot, true) && done(slot, false)),
      limit: 240 / dt,
    })
    for (let slot = 0; slot < 4; slot++) {
      const mine = strokes.filter((s) => s.slot === slot)
      expect(mine.some((s) => s.shot === 'Serve')).toBe(true)
      expect(mine.filter((s) => s.shot !== 'Serve').length).toBeGreaterThan(0)
    }
    // Points were scored and the serve rotated through both teams.
    expect(match.score.points[0]).toBeGreaterThan(0)
    expect(match.score.points[1]).toBeGreaterThan(0)
  })
})

test('two AI teammates never both chase or both swing at one shuttle', async () => {
  await withRig((rig) => {
    const random = seeded(23)
    const match = new DoublesMatch(rig, 'free', 'WH1', random)
    const bots = (['Medium', 'Hard', 'Easy', 'Medium'] as Difficulty[]).map(
      (level, slot) => new DoublesAi(slot, level, random),
    )
    let chasingTicks = 0
    let bothChasing = 0
    let mostSwings = 0
    let incoming = -1
    let shots = 0
    let atStart = bots.map((bot) => bot.swings)
    play(match, bots, {
      until: () => total(match) >= 20,
      each: () => {
        if (match.phase !== 'Rally') return
        if (match.strokesPlayed !== incoming) {
          // A new incoming shuttle: count swings for this one only.
          incoming = match.strokesPlayed
          atStart = bots.map((bot) => bot.swings)
          shots++
        }
        const team = match.receiver
        const pair = [bots[2 * team], bots[2 * team + 1]]
        const chasing = pair.filter((bot) => bot.chasing()).length
        // Plain counters: a per-tick expect() is far too slow here.
        if (chasing > 1) bothChasing++
        if (chasing) chasingTicks++
        const swung = pair.reduce(
          (n, bot) => n + bot.swings - atStart[bot.slot],
          0,
        )
        mostSwings = Math.max(mostSwings, swung)
      },
    })
    expect(bothChasing).toBe(0)
    expect(mostSwings).toBe(1)
    expect(shots).toBeGreaterThan(40)
    expect(chasingTicks).toBeGreaterThan(100)
  })
})

// Serve from Blue 1 (slot 0) toward a Red chair so the forecast is known.
function serveAt(match: DoublesMatch, target: { x: number; z: number }) {
  match.pressFor(0, null, 0, 0, { x: target.x, z: target.z })
  expect(match.phase).toBe('Rally')
  expect(match.receiver).toBe(1)
}

// Drive one human slot toward a spot with absolute coordinates.
function steer(match: DoublesMatch, slot: number, spot: { x: number; z: number }) {
  const c = match.rig.chairs[slot],
    s = slot < 2 ? 1 : -1
  return {
    x: Math.max(-1, Math.min(1, (spot.x - c.x) * 3)) * s,
    z: Math.max(-1, Math.min(1, (spot.z - c.z) * 3)) * s,
  }
}

for (const closer of [true, false]) {
  test(`an AI ${closer ? 'covers while a closer, motionless human partner owns' : 'chases a shuttle its distant human partner cannot reach'} the shuttle`, async () => {
    await withRig((rig) => {
      const random = seeded(5)
      const match = new DoublesMatch(rig, 'free', 'WH1', random)
      const ai = new DoublesAi(3, 'Hard', random)
      const bots = [null, null, null, ai]
      // Red 1 (human) parks near the landing spot or in the far corner.
      const landing = { x: 1.3, z: -3.9 }
      const park = closer ? { x: 1.4, z: -4.4 } : { x: -2.3, z: -1.2 }
      play(match, bots, {
        until: () => match.phase === 'Ready' && match.time > 0.6,
        human: (inputs) => (inputs[2] = steer(match, 2, park)),
      })
      play(match, bots, {
        until: () => {
          const c = match.rig.chairs[2]
          return Math.hypot(c.x - park.x, c.z - park.z) < 0.08
        },
        human: (inputs) => (inputs[2] = steer(match, 2, park)),
        limit: 6 / dt,
      })
      // The human now stands still for the rest of the rally.
      serveAt(match, landing)
      const goal = approach(match.forecast!.intercept, 1, 'WH1', true)
      const far = (slot: number) => {
        const c = match.rig.chairs[slot]
        return Math.hypot(goal.x - c.x, goal.z - c.z)
      }
      expect(shuttleOwner(match, 1)).toBe(closer ? 2 : 3)
      const start = far(3)
      let nearest = start
      let wrongRole = 0
      const strokes = play(match, bots, {
        until: () => match.phase !== 'Rally' || match.strokesPlayed > 1,
        each: () => {
          if (match.phase !== 'Rally' || match.receiver !== 1) return
          nearest = Math.min(nearest, far(3))
          if (ai.chasing() === closer) wrongRole++
        },
      })
      expect(wrongRole).toBe(0)
      if (closer) {
        // It never closed in on the human's shuttle and never swung at it.
        expect(ai.swings).toBe(0)
        expect(nearest).toBeGreaterThan(start - 0.1)
        expect(strokes).toEqual([])
      } else {
        expect(ai.swings).toBe(1)
        expect(strokes[0]).toMatchObject({ slot: 3 })
      }
    })
  })
}

async function contest(blue: Difficulty, red: Difficulty, seed: number) {
  let result = { points: [0, 0], returns: [0, 0] }
  await withRig((rig) => {
    const random = seeded(seed)
    const match = new DoublesMatch(rig, 'free', 'WH1', random)
    const bots = [blue, blue, red, red].map(
      (level, slot) => new DoublesAi(slot, level, random),
    )
    const strokes = play(match, bots, { until: () => total(match) >= 30 })
    // Return rate: returns made per shuttle the team had to answer.
    const returns = [0, 1].map(
      (team) =>
        strokes.filter((s) => s.team === team && s.shot !== 'Serve').length /
        strokes.filter((s) => s.team !== team).length,
    )
    result = { points: [...match.score.points], returns }
  })
  return result
}

test('with a fixed seed, Hard beats Easy on either end, and Medium sits between them', async () => {
  const hardBlue = await contest('Hard', 'Easy', 7)
  const hardRed = await contest('Easy', 'Hard', 7)
  expect(hardBlue.points[0]).toBeGreaterThan(hardBlue.points[1])
  expect(hardBlue.returns[0]).toBeGreaterThan(hardBlue.returns[1])
  expect(hardRed.points[1]).toBeGreaterThan(hardRed.points[0])
  expect(hardRed.returns[1]).toBeGreaterThan(hardRed.returns[0])
  const mediumEasy = await contest('Medium', 'Easy', 7)
  expect(mediumEasy.points[0]).toBeGreaterThan(mediumEasy.points[1])
  const hardMedium = await contest('Hard', 'Medium', 7)
  expect(hardMedium.points[0]).toBeGreaterThan(hardMedium.points[1])
})

test('singles Opponent decisions are unchanged for a fixed seed', () => {
  // Captured from the singles-only Opponent at 133726e.
  const expected = [
    ['Easy', 'Read', 0.908354, -4.306239, 0.452294, 0.908217, 'Clear', 1.041448, 2.492459],
    ['Medium', 'Read', 1.075989, -4.851392, 0.244832, 0.831088, 'Drop', 1.159328, 2.732822],
    ['Hard', 'Read', 0.702523, -4.77044, 0.164669, 0.889817, 'Drop', -1.197496, 2.554965],
  ]
  const round = (n: number) => +n.toFixed(6)
  const actual = (['Easy', 'Medium', 'Hard'] as const).map((level, i) => {
    const ai = new Opponent(level, seeded(11 + i))
    ai.watch(
      { intercept: { x: 0.7, y: 1.6, z: -4.1, time: 0.9 } } as ReturnType<
        typeof predict
      >,
      false,
    )
    const { state, goal, reaction, swingTime } = ai
    const plan = [goal.x, goal.z, reaction, swingTime].map(round)
    const shot = ai.decide(2, 1.6, { x: 0.4, z: 5.2 })
    const aim = ai.aim('Drop', { x: 0.4, z: 5.2 })
    return [level, state, ...plan, shot, round(aim.x), round(aim.z)]
  })
  expect(actual).toEqual(expected)
})

test('an AI swings at a shuttle in reach instead of letting it hit them', async () => {
  for (const sport of ['WH1', 'SU5'] as const)
    await withRig((rig) => {
      const random = seeded(2)
      const match = new DoublesMatch(rig, 'free', sport, random)
      const bots = [0, 1, 2, 3].map(
        (slot) => new DoublesAi(slot, 'Hard', random, sport),
      )
      let ignored = 0
      let phase = ''
      let stroke = -1
      let swings = [0, 0, 0, 0]
      while (match.score.points[0] + match.score.points[1] < 60) {
        if (match.strokesPlayed !== stroke) {
          stroke = match.strokesPlayed
          swings = bots.map((bot) => bot.swings)
        }
        const inputs = neutral()
        driveAi(match, bots, inputs)
        const owner = bots.find((bot) => bot.chasing())
        // The room server's cadence: 30 Hz at 0.75x.
        match.step(0.025, inputs)
        if (
          match.phase === 'Point' &&
          phase !== 'Point' &&
          match.message.includes('Body') &&
          owner &&
          owner.swings === swings[owner.slot]
        )
          ignored++
        phase = match.phase
      }
      expect(ignored).toBeLessThanOrEqual(2)
    })
})

test('the shared Opponent brain defaults to Red and mirrors for Blue', async () => {
  await withRig((rig) => {
    const match = new DoublesMatch(rig, 'free', 'WH1', () => 0.5)
    match.step(3.1, neutral())
    match.pressFor(0, null, 0, 0, { x: 0.8, z: -4.2 })
    const f = match.forecast!
    const red = new Opponent('Medium', seeded(3))
    expect(red.side).toBe(1)
    red.recover()
    expect(red.goal).toEqual({ x: 0, z: -4.34 })
    red.watch(f, false)
    // Blue gets the mirror image of the same forecast and random stream.
    const mirror = {
      ...f,
      intercept: { ...f.intercept, x: -f.intercept.x, z: -f.intercept.z },
    }
    const blue = new Opponent('Medium', seeded(3))
    blue.side = 0
    blue.recover()
    expect(blue.goal).toEqual({ x: 0, z: 4.34 })
    blue.watch(mirror as ReturnType<typeof predict>, false)
    expect(blue.state).toBe(red.state)
    // The same noise is added to both, so the goals mirror within 2x error.
    const error = 2 * 0.29 + 1e-9
    expect(red.goal.z).toBeLessThan(0)
    expect(blue.goal.z).toBeGreaterThan(0)
    expect(Math.abs(blue.goal.z + red.goal.z)).toBeLessThanOrEqual(error)
    expect(Math.abs(blue.goal.x + red.goal.x)).toBeLessThanOrEqual(error)
    // Rival depth is read from the other end: a deep Red rival gets a Drop
    // from the Blue AI just as a deep Blue rival does from the Red AI.
    for (const ai of [red, blue]) {
      ai.state = 'Read'
      ai.reaction = 0
      ai.swingTime = 0
      ai.goal = { x: 0, z: (ai.side ? -1 : 1) * 4.5 }
      ai.level = { ...ai.level, read: 1 }
    }
    expect(red.decide(1, 1.3, { x: 0, z: 5.2 })).toBe('Drop')
    expect(blue.decide(1, 1.3, { x: 0, z: -5.2 })).toBe('Drop')
    expect(red.decide(1, 1.3, { x: 0, z: 3 })).toBe('Clear')
    expect(blue.decide(1, 1.3, { x: 0, z: -3 })).toBe('Clear')
  })
})
