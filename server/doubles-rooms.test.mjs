import { once } from 'node:events'
import { createServer } from 'node:http'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { WebSocket } from 'ws'
import { defaultPlayer } from '../src/profile.ts'
import { lanRooms } from './lan-rooms.mjs'

let http, origin, peers
beforeEach(async () => {
  peers = []
  http = createServer()
  // Liveness pings need real I/O; fake-timer tests would see every seat stale.
  lanRooms({ liveness: 0 }).configureServer({ httpServer: http })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  origin = `http://127.0.0.1:${http.address().port}`
})
afterEach(async () => {
  for (const peer of peers) peer.terminate()
  await new Promise((resolve) => http.close(resolve))
  vi.useRealTimers()
})

async function connect() {
  const peer = new WebSocket(`${origin.replace('http:', 'ws:')}/pbc-lan`, {
    origin,
  })
  peers.push(peer)
  const messages = []
  peer.on('message', (bytes) => messages.push(JSON.parse(bytes)))
  await once(peer, 'open')
  return {
    peer,
    messages,
    send: (data) => peer.send(JSON.stringify(data)),
    last: (type) => messages.findLast((message) => message.type === type),
  }
}

const player = (name, sport = 'WH1') => ({ ...defaultPlayer, name, sport })
async function hostRoom(format = 'quick', athlete = player('Host')) {
  const host = await connect()
  host.send({
    type: 'host',
    mode: 'doubles',
    venue: 1,
    format,
    player: athlete,
  })
  await vi.waitFor(() => expect(host.last('roster')).toBeDefined())
  const { code } = host.last('roster')
  expect(code).toMatch(/^[A-F0-9]{6}$/)
  return { host, code }
}

async function join(code, name, slot) {
  const guest = await connect()
  guest.send({ type: 'join', code, player: player(name) })
  await vi.waitFor(() => expect(guest.last('roster')?.slot).toBe(slot))
  expect(guest.last('roster')?.hosting).toBe(false)
  return guest
}

const names = (peer) =>
  peer.last('roster')?.seats.map((seat) => seat?.name ?? null)
const frame = (peer) => peer.last('frame')?.frame

async function flush(peer) {
  const pong = once(peer.peer, 'pong')
  peer.peer.ping()
  await pong
}

test('doubles publishes one code and a personalized roster with four stable seats', async () => {
  const { host, code } = await hostRoom()
  expect(host.last('roster')).toEqual({
    type: 'roster',
    code,
    hosting: true,
    slot: 0,
    seats: [player('Host'), null, null, null],
  })
  const one = await join(code, 'One', 1)
  const two = await join(code, 'Two', 2)
  const three = await join(code, 'Three', 3)
  for (const peer of [host, one, two, three]) {
    await vi.waitFor(() =>
      expect(names(peer)).toEqual(['Host', 'One', 'Two', 'Three']),
    )
    expect(peer.last('roster')?.code).toBe(code)
    expect(peer.last('ready')).toBeUndefined()
  }
})

test('doubles rejects practice and uses the default WH1 profile when no athlete is provided', async () => {
  const host = await connect()
  host.send({ type: 'host', mode: 'doubles', venue: 1, format: 'practice' })
  await vi.waitFor(() =>
    expect(host.last('error')?.message).toBe('Invalid match format.'),
  )
  expect(host.last('roster')).toBeUndefined()
  host.send({ type: 'host', mode: 'doubles', venue: 1, format: 'free' })
  await vi.waitFor(() =>
    expect(host.last('roster')?.seats).toEqual([
      defaultPlayer,
      null,
      null,
      null,
    ]),
  )
  const guest = await connect()
  guest.send({ type: 'join', code: host.last('roster').code })
  await vi.waitFor(() =>
    expect(guest.last('roster')?.seats).toEqual([
      defaultPlayer,
      defaultPlayer,
      null,
      null,
    ]),
  )
})

test('host swaps seats without transferring hosting and may swap into empty seats', async () => {
  const { host, code } = await hostRoom()
  const one = await join(code, 'One', 1)
  host.send({ type: 'swap', a: 0, b: 3 })
  await vi.waitFor(() =>
    expect(names(host)).toEqual([null, 'One', null, 'Host']),
  )
  expect(host.last('roster')).toMatchObject({ hosting: true, slot: 3 })
  const two = await join(code, 'Two', 0)
  one.send({ type: 'swap', a: 1, b: 3 })
  await flush(one)
  expect(names(one)).toEqual(['Two', 'One', null, 'Host'])
  host.send({ type: 'swap', a: -1, b: 3 })
  host.send({ type: 'swap', a: 0, b: 1 })
  await vi.waitFor(() =>
    expect(names(two)).toEqual(['One', 'Two', null, 'Host']),
  )
  expect(two.last('roster')).toMatchObject({ hosting: false, slot: 1 })
  expect(host.last('roster')).toMatchObject({ hosting: true, slot: 3 })
})

test('the host class is shared, and the fourth occupied seat makes the room full', async () => {
  const { host, code } = await hostRoom('standard', player('Host', 'WH2'))
  const guest = await connect()
  guest.send({ type: 'join', code })
  await vi.waitFor(() =>
    expect(guest.last('error')?.message).toContain('Choose WH2'),
  )
  expect(names(host)).toEqual(['Host', null, null, null])
  for (let slot = 1; slot < 4; slot++) {
    const peer = await connect()
    peer.send({ type: 'join', code, player: player(`Guest ${slot}`, 'WH2') })
    await vi.waitFor(() => expect(peer.last('roster')?.slot).toBe(slot))
  }
  guest.send({ type: 'join', code, player: player('Other', 'WH2') })
  await vi.waitFor(() =>
    expect(guest.last('error')?.message).toBe('Room is full.'),
  )
})

test('guest departure frees only that seat and host departure closes the whole room', async () => {
  const { host, code } = await hostRoom('free')
  const one = await join(code, 'One', 1)
  const two = await join(code, 'Two', 2)
  one.peer.close()
  await vi.waitFor(() =>
    expect(names(two)).toEqual(['Host', null, 'Two', null]),
  )
  expect(two.last('roster')).toMatchObject({
    slot: 2,
    message: expect.any(String),
  })
  const replacement = await join(code, 'Replacement', 1)
  host.peer.close()
  await vi.waitFor(() => {
    for (const peer of [two, replacement]) {
      expect(peer.last('ended')?.type).toBe('ended')
      expect(peer.peer.readyState).toBe(WebSocket.CLOSED)
    }
  })
  const late = await connect()
  late.send({ type: 'join', code })
  await vi.waitFor(() =>
    expect(late.last('error')?.message).toContain('Room not found'),
  )
})

test('only the host starts a full room, assigning every client its absolute seat', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  const { host, code } = await hostRoom()
  host.send({ type: 'start' })
  await vi.waitFor(() =>
    expect(host.last('error')?.message ?? '').toContain('four'),
  )
  expect(host.last('ready')).toBeUndefined()
  const one = await join(code, 'One', 1)
  const two = await join(code, 'Two', 2)
  const three = await join(code, 'Three', 3)
  host.send({ type: 'swap', a: 0, b: 3 })
  await vi.waitFor(() => expect(three.last('roster')?.slot).toBe(0))
  three.send({ type: 'start' })
  await flush(three)
  expect(three.last('ready')).toBeUndefined()

  const slots = [three, one, two, host]
  const players = ['Three', 'One', 'Two', 'Host'].map((name) => player(name))
  host.send({ type: 'start' })
  for (const [slot, peer] of slots.entries()) {
    await vi.waitFor(() => expect(frame(peer)?.phase).toBe('Countdown'))
    expect(peer.last('ready')).toEqual({
      type: 'ready',
      venue: 1,
      format: 'quick',
      slot,
      players,
      side: slot < 2 ? 'blue' : 'red',
      ...(peer === host ? { hosting: true } : {}),
    })
    expect(frame(peer)).toEqual(frame(host))
  }
  expect(frame(host).rig.chairs).toHaveLength(4)
  expect(frame(host)).toMatchObject({
    doubles: { serverPlayer: 0, hitterPlayer: 0 },
    score: { server: 0, points: [0, 0], quick: true, endless: false },
  })
})

async function startMatch(format = 'quick') {
  const { host, code } = await hostRoom(format)
  const one = await join(code, 'One', 1)
  const two = await join(code, 'Two', 2)
  const three = await join(code, 'Three', 3)
  host.send({ type: 'start' })
  await vi.waitFor(() => expect(frame(three)?.phase).toBe('Countdown'))
  return { host, code, one, two, three }
}

test('a dropped seat freezes the live rally and its owner resumes the same frame', async () => {
  vi.useFakeTimers({
    toFake: [
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
      'performance',
    ],
  })
  const { host, code, one, two, three } = await startMatch('standard')
  await vi.advanceTimersByTimeAsync(4200)
  host.send({ type: 'hit', shot: null, x: 0, z: 0 })
  await flush(host)
  await vi.advanceTimersByTimeAsync(34)
  await flush(host)
  expect(frame(host).phase).toBe('Rally')

  const closed = once(two.peer, 'close')
  two.peer.terminate()
  await closed
  await vi.waitFor(() =>
    expect(host.messages.at(-1)?.type).toBe('reconnecting'),
  )
  const frozen = frame(host)
  one.send({ type: 'input', x: 1, z: 0 })
  three.send({ type: 'hit', shot: 'Smash', x: 0, z: 0 })
  await Promise.all([one, three].map(flush))
  await vi.advanceTimersByTimeAsync(4000)
  await flush(host)
  expect(frame(host)).toEqual(frozen)
  expect(names(host)).toEqual(['Host', 'One', 'Two', 'Three'])

  const credential = two.last('seat')?.credential
  expect(typeof credential).toBe('string')
  for (const other of [host, one, three])
    expect(JSON.stringify(other.messages).includes(credential)).toBe(false)
  const returning = await connect()
  returning.send({ type: 'resume', code, credential })
  await flush(returning)
  expect(frame(returning)).toEqual(frozen)
  expect(returning.last('ready')?.slot).toBe(2)
  await vi.advanceTimersByTimeAsync(34)
  await Promise.all([host, returning].map(flush))
  expect(frame(host)).toEqual(frame(returning))
  expect(frame(host).time).toBeGreaterThan(frozen.time)
  expect(frame(host).time - frozen.time).toBeLessThan(0.04)
  expect(frame(host).score).toEqual(frozen.score)
  expect(frame(host).rig.chairs).toEqual(frozen.rig.chairs)
})

test.each(['guest', 'host'])(
  'an absent %s keeps the seat for fifteen seconds, then expires',
  async (role) => {
    vi.useFakeTimers({
      toFake: [
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
        'performance',
      ],
    })
    const { host, code, one, two, three } = await startMatch()
    const lost = role === 'host' ? host : two
    const closed = once(lost.peer, 'close')
    lost.peer.terminate()
    await closed
    await vi.waitFor(() =>
      expect(three.last('reconnecting')?.waiting).toBe(true),
    )
    const frozen = frame(three)
    // vi.waitFor also advances fake time while polling, so keep clear margins
    // either side of the 15 s grace instead of stopping just short of it.
    await vi.advanceTimersByTimeAsync(13000)
    await flush(three)
    expect(frame(three)).toEqual(frozen)
    expect(names(three)).toEqual(['Host', 'One', 'Two', 'Three'])
    expect(three.last('ended')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(3000)
    await vi.waitFor(() => {
      if (role === 'host') expect(one.last('ended')).toBeDefined()
      else expect(names(host)).toEqual(['Host', 'One', null, 'Three'])
    })
    const late = await connect()
    late.send({
      type: 'resume',
      code,
      credential: lost.last('seat').credential,
    })
    await flush(late)
    expect(late.last('error')).toBeDefined()
    expect(late.last('ready')).toBeUndefined()
  },
)

test('a seat key re-opens a still-open seat: the old link is replaced, not resumed', async () => {
  const { host, code, two, three } = await startMatch()
  const credential = two.last('seat').credential
  const closed = once(two.peer, 'close')
  const fresh = await connect()
  fresh.send({ type: 'resume', code, credential })
  const [status] = await closed
  expect(status).toBe(4001)
  expect(two.last('replaced')).toBeDefined()
  await vi.waitFor(() => expect(fresh.last('ready')?.slot).toBe(2))
  await flush(three)
  expect(
    three.messages.some(({ type, waiting }) => type === 'reconnecting' && waiting),
  ).toBe(false)
  expect(names(three)).toEqual(['Host', 'One', 'Two', 'Three'])
  const before = frame(three).time
  await vi.waitFor(() => expect(frame(fresh).time).toBeGreaterThan(before))
  // The replaced link's close must not free the seat or pause the match.
  await new Promise((resolve) => setTimeout(resolve, 300))
  await flush(host)
  expect(host.last('roster')?.message).toBeUndefined()
  expect(
    host.messages.some(({ type, waiting }) => type === 'reconnecting' && waiting),
  ).toBe(false)
  expect(frame(host).time).toBeGreaterThan(before)
})

test('a seat that stops answering pings is paused for reconnect, not removed', async () => {
  // This test needs real pings, so it gets its own server with liveness on.
  await new Promise((resolve) => http.close(resolve))
  http = createServer()
  lanRooms({ liveness: 1000 }).configureServer({ httpServer: http })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  origin = `http://127.0.0.1:${http.address().port}`
  const { host, code, one, two, three } = await startMatch()
  // Stop reading: no pongs, like a phone whose Wi-Fi died without a TCP close.
  two.peer._socket.pause()
  await vi.waitFor(
    () => expect(host.last('reconnecting')?.waiting).toBe(true),
    { timeout: 5000 },
  )
  expect(names(host)).toEqual(['Host', 'One', 'Two', 'Three'])
  // The healthy seats keep answering and stay connected.
  for (const peer of [host, one, three])
    expect(peer.peer.readyState).toBe(WebSocket.OPEN)
  // Present players keep hearing a pause notice about once a second.
  const notices = () =>
    host.messages.filter(({ type }) => type === 'reconnecting').length
  const before = notices()
  await new Promise((resolve) => setTimeout(resolve, 2200))
  expect(notices() - before).toBeGreaterThanOrEqual(2)
  const returning = await connect()
  returning.send({ type: 'resume', code, credential: two.last('seat').credential })
  await vi.waitFor(() => expect(returning.last('ready')?.slot).toBe(2))
  await vi.waitFor(() => expect(host.last('reconnecting')?.waiting).toBe(false))
})

test('each dropped seat gets its own grace', async () => {
  vi.useFakeTimers({
    toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'],
  })
  const { host, code, one, two } = await startMatch()
  const keys = [one, two].map((peer) => peer.last('seat').credential)
  let closed = once(one.peer, 'close')
  one.peer.terminate()
  await closed
  await vi.waitFor(() => expect(host.last('reconnecting')?.waiting).toBe(true))
  await vi.advanceTimersByTimeAsync(10000)
  closed = once(two.peer, 'close')
  two.peer.terminate()
  await closed
  await vi.advanceTimersByTimeAsync(2000)
  const back = await connect()
  back.send({ type: 'resume', code, credential: keys[0] })
  await flush(back)
  expect(back.last('ready')?.slot).toBe(1)
  // Seat 2 is still away, so the match stays paused.
  expect(back.last('reconnecting')?.waiting).toBe(true)
  // 16 s after the first drop: under a shared deadline seat 2 would be gone.
  await vi.advanceTimersByTimeAsync(4000)
  await flush(host)
  expect(names(host)).toEqual(['Host', 'One', 'Two', 'Three'])
  const late = await connect()
  late.send({ type: 'resume', code, credential: keys[1] })
  await flush(late)
  expect(late.last('ready')?.slot).toBe(2)
  await flush(host)
  expect(host.last('reconnecting')?.waiting).toBe(false)
})

test('the host seat key on leave closes the room for everyone', async () => {
  vi.useFakeTimers({
    toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'],
  })
  const { host, code, one } = await startMatch()
  const credential = host.last('seat').credential
  const closed = once(host.peer, 'close')
  host.peer.terminate()
  await closed
  await vi.waitFor(() => expect(one.last('reconnecting')?.waiting).toBe(true))
  const notice = await connect()
  notice.send({ type: 'leave', code, credential })
  await vi.waitFor(() => expect(one.last('ended')).toBeDefined())
})

test('a seat key releases an away seat at once when its owner leaves', async () => {
  vi.useFakeTimers({
    toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'],
  })
  const { host, code, two } = await startMatch()
  const credential = two.last('seat').credential
  const closed = once(two.peer, 'close')
  two.peer.terminate()
  await closed
  await vi.waitFor(() => expect(host.last('reconnecting')?.waiting).toBe(true))
  const stranger = await connect()
  stranger.send({ type: 'leave', code, credential: 'b'.repeat(32) })
  await flush(host)
  expect(names(host)).toEqual(['Host', 'One', 'Two', 'Three'])
  const notice = await connect()
  notice.send({ type: 'leave', code, credential })
  await vi.waitFor(() =>
    expect(names(host)).toEqual(['Host', 'One', null, 'Three']),
  )
  const again = await connect()
  again.send({ type: 'resume', code, credential })
  await flush(again)
  expect(again.last('ready')).toBeUndefined()
})

test('only the seat key resumes a missing seat; the returning host keeps ownership', async () => {
  const { host, code, one, two, three } = await startMatch()
  const credential = host.last('seat').credential
  const intruder = await connect()
  const closed = once(host.peer, 'close')
  host.peer.terminate()
  await closed
  await vi.waitFor(() => expect(three.last('reconnecting')?.waiting).toBe(true))
  intruder.send({ type: 'join', code, player: player('Host') })
  await flush(intruder)
  expect(intruder.last('error')).toBeDefined()
  intruder.send({ type: 'resume', code, credential: 'a'.repeat(32) })
  await flush(intruder)
  expect(intruder.last('ready')).toBeUndefined()
  expect(three.last('reconnecting')?.waiting).toBe(true)

  const returning = await connect()
  returning.send({ type: 'resume', code, credential })
  await flush(returning)
  expect(returning.last('ready')?.slot).toBe(0)
  expect(returning.last('reconnecting')?.waiting).toBe(false)
  two.send({ type: 'leave' })
  await vi.waitFor(() =>
    expect(names(returning)).toEqual(['Host', 'One', null, 'Three']),
  )
  expect(returning.last('roster')?.hosting).toBe(true)
  returning.send({ type: 'leave' })
  await vi.waitFor(() => expect(one.last('ended')).toBeDefined())
})

test('the existing rate-limit still removes a Doubles seat without reconnect grace', async () => {
  const { host, one } = await startMatch()
  const closed = once(one.peer, 'close')
  for (let i = 0; i < 81; i++) one.send({ type: 'input', x: 0, z: 0 })
  const [status] = await closed
  expect(status).toBe(1008)
  await vi.waitFor(() =>
    expect(names(host)).toEqual(['Host', null, 'Two', 'Three']),
  )
  expect(host.last('reconnecting')).toBeUndefined()
})

test.each([
  ['standard', false],
  ['free', true],
])(
  'doubles %s starts with the selected scoring format',
  async (format, endless) => {
    const { three } = await startMatch(format)
    expect(three.last('ready')?.format).toBe(format)
    expect(frame(three)?.score).toMatchObject({ quick: false, endless })
  },
)

test('both teammates have distinct local input and only the serving slot can serve', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  const { host, one, two, three } = await startMatch()
  await vi.advanceTimersByTimeAsync(4200)
  await flush(host)
  const before = frame(host).rig.chairs
  one.send({ type: 'input', x: 1, z: 0, slot: 0 })
  two.send({ type: 'input', x: 2, z: 0 })
  three.send({ type: 'input', x: 1, z: 0 })
  await Promise.all([one, two, three].map(flush))
  await vi.advanceTimersByTimeAsync(200)
  await flush(host)
  const moved = frame(host).rig.chairs
  expect(moved[0].x).toBe(before[0].x)
  expect(moved[1].x).toBeGreaterThan(before[1].x)
  expect(moved[2].x).toBe(before[2].x)
  expect(moved[3].x).toBeLessThan(before[3].x)
  await vi.advanceTimersByTimeAsync(1000)
  await flush(host)
  expect(frame(host).rig.chairs.map((chair) => chair.speed)).toEqual([
    0, 0, 0, 0,
  ])

  one.send({ type: 'hit', shot: null, x: 0, z: 0, slot: 0 })
  host.send({ type: 'hit', shot: 'Serve', x: 0, z: 0 })
  await Promise.all([one, host].map(flush))
  await vi.advanceTimersByTimeAsync(34)
  await flush(host)
  expect(frame(host)).toMatchObject({ phase: 'Ready', strokesPlayed: 0 })
  host.send({ type: 'hit', shot: null, x: 0, z: 0, aim: { x: -1.2, z: -4.2 } })
  await flush(host)
  await vi.advanceTimersByTimeAsync(34)
  await Promise.all([host, one, two, three].map(flush))
  expect(frame(host)).toMatchObject({
    phase: 'Rally',
    strokesPlayed: 1,
    hitBy: 0,
    receiver: 1,
    doubles: { serverPlayer: 0, hitterPlayer: 0 },
  })
  expect(frame(host).forecast.landing.x).toBeCloseTo(-1.2, 1)
  for (const peer of [one, two, three]) expect(frame(peer)).toEqual(frame(host))
})

test('leaving a running match stops frames until the host starts with a replacement', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  const { host, code, one, two, three } = await startMatch()
  const frames = (peer) =>
    peer.messages.filter((message) => message.type === 'frame').length
  two.send({ type: 'leave' })
  await vi.waitFor(() =>
    expect(names(three)).toEqual(['Host', 'One', null, 'Three']),
  )
  const oldCounts = [host, one, three].map(frames)
  await vi.advanceTimersByTimeAsync(200)
  await Promise.all([host, one, three].map(flush))
  expect([host, one, three].map(frames)).toEqual(oldCounts)

  const replacement = await join(code, 'Replacement', 2)
  expect(replacement.last('ready')).toBeUndefined()
  host.send({ type: 'start' })
  await vi.waitFor(() => expect(frame(replacement)?.phase).toBe('Countdown'))
  expect(replacement.last('ready')?.players.map((item) => item.name)).toEqual([
    'Host',
    'One',
    'Replacement',
    'Three',
  ])
  expect(frames(host)).toBe(oldCounts[0] + 1)
})

test('a doubles rematch starts only after four distinct votes at the result', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  const { host, one, two, three } = await startMatch()
  three.send({ type: 'rematch' }) // An early vote must not count.
  await flush(three)
  await vi.advanceTimersByTimeAsync(4200)
  await flush(host)
  for (let point = 1; point <= 5; point++) {
    expect(frame(host).phase).toBe('Ready')
    host.send({ type: 'hit', shot: 'Smash', x: 0, z: 0 })
    await flush(host)
    await vi.advanceTimersByTimeAsync(5500)
    await flush(host)
    expect(frame(host).score.points).toEqual([point, 0])
  }
  expect(frame(host)).toMatchObject({ phase: 'Result', score: { winner: 0 } })
  for (const peer of [host, one, two]) {
    peer.send({ type: 'rematch' })
    peer.send({ type: 'rematch' })
    await flush(peer)
    expect(
      peer.messages.filter((message) => message.type === 'rematch'),
    ).toEqual([{ type: 'rematch', waiting: true }])
  }
  expect(frame(host).phase).toBe('Result')
  three.send({ type: 'rematch' })
  await vi.waitFor(() =>
    expect(frame(three)).toMatchObject({
      phase: 'Countdown',
      score: { points: [0, 0], winner: null },
    }),
  )
  expect(frame(host)).toEqual(frame(three))
})

test('anyone seated can rename themselves while waiting, and only then', async () => {
  const { host, code } = await hostRoom()
  const one = await join(code, 'One', 1)
  host.send({ type: 'swap', a: 1, b: 3 })
  await flush(host)
  one.send({ type: 'rename', name: '  Noor نور ' })
  await flush(one)
  await flush(host)
  for (const peer of [host, one])
    expect(names(peer)).toEqual(['Host', null, null, 'Noor نور'])
  // Only the name changes, and a request cannot name someone else's seat.
  expect(host.last('roster').seats[3]).toEqual(player('Noor نور'))
  one.send({ type: 'rename', name: 'Mine', slot: 0, a: 0 })
  await flush(one)
  await flush(host)
  expect(names(host)).toEqual(['Host', null, null, 'Mine'])

  const rosters = () =>
    host.messages.filter(({ type }) => type === 'roster').length
  const before = rosters()
  const errors = () => one.messages.filter(({ type }) => type === 'error')
  for (const name of ['<b>x</b>', 'x'.repeat(19), 7, null, undefined, {}]) {
    const count = errors().length
    one.send({ type: 'rename', name })
    await flush(one)
    expect(errors()).toHaveLength(count + 1)
    expect(errors().at(-1).message).toContain('Use letters')
  }
  // Saving the same name again tells nobody anything new.
  one.send({ type: 'rename', name: 'Mine' })
  await flush(one)
  await flush(host)
  expect(rosters()).toBe(before)

  // A cleared name is allowed; screens fall back to a generic one.
  one.send({ type: 'rename', name: '' })
  await flush(one)
  expect(names(one)[3]).toBe('')
  one.send({ type: 'rename', name: 'Final' })
  await flush(one)

  const two = await join(code, 'Two', 1)
  await join(code, 'Three', 2)
  host.send({ type: 'start' })
  await vi.waitFor(() => expect(frame(one)?.phase).toBe('Countdown'))
  expect(one.last('ready').players[3].name).toBe('Final')
  await flush(host)
  const during = rosters()
  one.send({ type: 'rename', name: 'Late' })
  await flush(one)
  await flush(host)
  expect(rosters()).toBe(during)
  two.send({ type: 'leave' })
  await vi.waitFor(() => expect(names(host)[1]).toBeNull())
  expect(names(host)[3]).toBe('Final')
})
