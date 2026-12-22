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
  lanRooms().configureServer({ httpServer: http })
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
  await vi.waitFor(() => expect(host.messages[0]?.type).toBe('roster'))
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
  two.peer.close()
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
