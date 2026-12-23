import { once } from 'node:events'
import { createServer } from 'node:http'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { WebSocket } from 'ws'
import { defaultPlayer } from '../src/profile.ts'
import { lanRooms } from './lan-rooms.mjs'

const fakes = {
  toFake: [
    'setInterval',
    'clearInterval',
    'setTimeout',
    'clearTimeout',
    'performance',
  ],
}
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
async function flush(peer) {
  const pong = once(peer.peer, 'pong')
  peer.peer.ping()
  await pong
}
const player = (name) => ({ ...defaultPlayer, name })
const names = (peer) =>
  peer.last('roster')?.seats.map((seat) => seat?.name ?? null)
const levels = (peer) => peer.last('roster')?.ai
const frame = (peer) => peer.last('frame')?.frame
async function hostRoom(format = 'quick') {
  const host = await connect()
  host.send({
    type: 'host',
    mode: 'doubles',
    venue: 1,
    format,
    player: player('Host'),
  })
  await flush(host)
  return { host, code: host.last('roster').code }
}
async function join(code, name) {
  const guest = await connect()
  guest.send({ type: 'join', code, player: player(name) })
  await flush(guest)
  return guest
}
async function setAi(host, slot, level) {
  host.send({ type: 'ai', slot, level })
  await flush(host)
}
async function start(host) {
  const before = host.messages.length
  host.send({ type: 'start' })
  await vi.waitFor(() =>
    expect(
      host.messages.slice(before).some(({ type }) => type === 'frame'),
    ).toBe(true),
  )
}
// People here only serve; the AI plays every other shot. (Two people tapping on
// a fixed beat with movement assist can feed each other an endless rally.)
async function finish(host, ...others) {
  for (let i = 0; i < 400 && frame(host).phase !== 'Result'; i++) {
    for (const peer of frame(host).phase === 'Ready' ? [host, ...others] : [])
      peer.send({ type: 'hit', shot: null, x: 0, z: 0 })
    await flush(host)
    await vi.advanceTimersByTimeAsync(1000)
    await flush(host)
  }
  expect(frame(host).phase).toBe('Result')
}

test('the host adds, changes, swaps and removes AI players with their own levels', async () => {
  const { host, code } = await hostRoom()
  await setAi(host, 1, 'Easy')
  await setAi(host, 3, 'Hard')
  expect(names(host)).toEqual(['Host', 'AI 1', null, 'AI 2'])
  expect(levels(host)).toEqual([null, 'Easy', null, 'Hard'])
  await setAi(host, 1, 'Medium')
  expect(levels(host)).toEqual([null, 'Medium', null, 'Hard'])
  expect(names(host)[1]).toBe('AI 1')

  const guest = await join(code, 'Guest')
  expect(guest.last('roster')).toMatchObject({ slot: 2, hosting: false })
  expect(levels(guest)).toEqual([null, 'Medium', null, 'Hard'])

  // Levels and names follow the swap; the jersey follows the team.
  const jersey = host.last('roster').seats[3].jersey
  host.send({ type: 'swap', a: 1, b: 3 })
  await flush(host)
  expect(names(host)).toEqual(['Host', 'AI 2', 'Guest', 'AI 1'])
  expect(levels(host)).toEqual([null, 'Hard', null, 'Medium'])
  expect(host.last('roster').seats[3].jersey).toBe(jersey)
  expect(host.last('roster').seats[1].jersey).not.toBe(jersey)

  await setAi(host, 1, null)
  expect(names(host)).toEqual(['Host', null, 'Guest', 'AI 1'])
  await setAi(host, 1, 'Easy')
  expect(names(host)[1]).toBe('AI 2')
})

test('only the host manages AI, never over a person or with a bad request', async () => {
  const { host, code } = await hostRoom()
  const guest = await join(code, 'Guest')
  await setAi(guest, 2, 'Easy')
  await setAi(host, 0, 'Easy')
  await setAi(host, 1, 'Hard')
  await setAi(host, 1, null)
  await setAi(host, 2, null)
  for (const level of ['Expert', 'toString', 1, undefined, ['Easy']])
    await setAi(host, 2, level)
  for (const slot of [-1, 4, 1.5, '2', undefined]) await setAi(host, slot, 'Easy')
  await flush(host)
  expect(names(host)).toEqual(['Host', 'Guest', null, null])
  expect(levels(host)).toBeUndefined()

  await setAi(host, 2, 'Easy')
  await setAi(guest, 2, null)
  await setAi(guest, 2, 'Hard')
  await flush(host)
  expect(levels(host)).toEqual([null, null, 'Easy', null])
})

test('AI fills the room, and removing one lets a person in', async () => {
  const { host, code } = await hostRoom()
  for (const slot of [1, 2, 3]) await setAi(host, slot, 'Easy')
  const late = await join(code, 'Late')
  expect(late.last('error')?.message).toBe('Room is full.')
  await setAi(host, 2, null)
  late.send({ type: 'join', code, player: player('Late') })
  await flush(late)
  expect(late.last('roster')?.slot).toBe(2)
})

test('a host with three AI plays a whole match, rematches alone, and can change levels between matches', async () => {
  vi.useFakeTimers(fakes)
  const { host } = await hostRoom()
  await setAi(host, 1, 'Hard')
  await setAi(host, 2, 'Easy')
  await setAi(host, 3, 'Easy')
  await start(host)
  expect(host.last('ready')).toMatchObject({ slot: 0, hosting: true })
  expect(host.last('ready').players.map(({ name }) => name)).toEqual([
    'Host',
    'AI 1',
    'AI 2',
    'AI 3',
  ])

  // Locked during play: neither AI changes nor a return to the lobby.
  const rosters = host.messages.filter(({ type }) => type === 'roster').length
  await setAi(host, 1, 'Easy')
  await setAi(host, 1, null)
  host.send({ type: 'lobby' })
  await flush(host)
  expect(host.messages.filter(({ type }) => type === 'roster')).toHaveLength(
    rosters,
  )

  // Blue 1 serves first, so the person has to start the rally.
  await vi.advanceTimersByTimeAsync(5000)
  await flush(host)
  expect(frame(host).phase).toBe('Ready')
  await finish(host)
  const { score, phase, doubles } = frame(host)
  expect(phase).toBe('Result')
  expect(Math.max(...score.points)).toBeGreaterThanOrEqual(5)
  expect(doubles).toBeDefined()

  host.send({ type: 'rematch' })
  await vi.waitFor(() => expect(frame(host).phase).toBe('Countdown'))
  expect(frame(host).score.points).toEqual([0, 0])
  await finish(host)
  host.send({ type: 'lobby' })
  await flush(host)
  expect(levels(host)).toEqual([null, 'Hard', 'Easy', 'Easy'])
  await setAi(host, 1, 'Easy')
  expect(levels(host)).toEqual([null, 'Easy', 'Easy', 'Easy'])
  await start(host)
  expect(frame(host).phase).toBe('Countdown')
})

test('two people on opposite teams play with AI partners; only people vote', async () => {
  vi.useFakeTimers(fakes)
  const { host, code } = await hostRoom()
  await setAi(host, 1, 'Medium')
  const guest = await join(code, 'Guest')
  await setAi(host, 3, 'Medium')
  // Hand the first serve to an AI: it must serve and score without help.
  host.send({ type: 'swap', a: 0, b: 1 })
  await flush(host)
  await start(host)
  expect(guest.last('ready')).toMatchObject({ slot: 2, side: 'red' })
  expect(guest.last('ready').hosting).toBeUndefined()
  for (let i = 0; i < 60 && !frame(host).strokesPlayed; i++) {
    await vi.advanceTimersByTimeAsync(250)
    await flush(host)
  }
  expect(frame(host).strokesPlayed).toBeGreaterThan(0)
  expect(frame(host).doubles.hitterPlayer).toBe(0)
  await finish(host, guest)
  await flush(guest)

  guest.send({ type: 'lobby' })
  await flush(guest)
  guest.send({ type: 'rematch' })
  await flush(guest)
  expect(guest.last('rematch')?.waiting).toBe(true)
  expect(frame(host).phase).toBe('Result')
  host.send({ type: 'rematch' })
  await vi.waitFor(() => expect(frame(host).phase).toBe('Countdown'))
})

test('AI seats survive a guest drop, reconnect and departure; the host leaving closes the room', async () => {
  vi.useFakeTimers(fakes)
  const { host, code } = await hostRoom()
  await setAi(host, 1, 'Easy')
  const guest = await join(code, 'Guest')
  const other = await join(code, 'Other')
  // Let the AI serve first, and pause while it is waiting to do so.
  host.send({ type: 'swap', a: 0, b: 1 })
  await flush(host)
  await start(host)
  for (let i = 0; i < 40 && frame(host).phase !== 'Ready'; i++) {
    await vi.advanceTimersByTimeAsync(250)
    await flush(host)
  }
  expect(frame(host).phase).toBe('Ready')
  const { credential } = guest.last('seat')
  let closed = once(guest.peer, 'close')
  guest.peer.terminate()
  await closed
  await vi.waitFor(() => expect(host.last('reconnecting')?.waiting).toBe(true))
  const paused = frame(host)
  await vi.advanceTimersByTimeAsync(5000)
  await flush(host)
  // The AI does not serve while the match is paused for someone.
  expect(frame(host)).toEqual(paused)
  expect(paused).toMatchObject({ phase: 'Ready', strokesPlayed: 0 })
  const back = await connect()
  back.send({ type: 'resume', code, credential })
  await flush(back)
  expect(back.last('ready')?.slot).toBe(2)
  await flush(host)
  expect(host.last('reconnecting')?.waiting).toBe(false)
  // Once everyone is back the AI serves.
  await vi.advanceTimersByTimeAsync(4000)
  await flush(host)
  expect(frame(host).strokesPlayed).toBeGreaterThan(0)

  back.send({ type: 'leave' })
  await vi.waitFor(() =>
    expect(names(host)).toEqual(['AI 1', 'Host', null, 'Other']),
  )
  expect(levels(host)).toEqual(['Easy', null, null, null])
  closed = once(other.peer, 'close')
  host.send({ type: 'leave' })
  await closed
  expect(other.last('ended')).toBeDefined()
})

test('a host who reloads mid-match keeps hosting and can return to the lobby', async () => {
  vi.useFakeTimers(fakes)
  const { host, code } = await hostRoom()
  for (const slot of [1, 2, 3]) await setAi(host, slot, 'Medium')
  await start(host)
  const { credential } = host.last('seat')
  const closed = once(host.peer, 'close')
  host.peer.terminate()
  await closed
  const back = await connect()
  back.send({ type: 'resume', code, credential })
  await flush(back)
  expect(back.last('ready')).toMatchObject({ slot: 0, hosting: true })
  await finish(back)
  back.send({ type: 'lobby' })
  await flush(back)
  expect(back.last('roster')).toMatchObject({ hosting: true, slot: 0 })
  expect(levels(back)).toEqual([null, 'Medium', 'Medium', 'Medium'])
})

test('votes never outlive a departure or a return to the lobby', async () => {
  vi.useFakeTimers(fakes)
  const { host, code } = await hostRoom()
  await setAi(host, 1, 'Easy')
  const guest = await join(code, 'Guest')
  await setAi(host, 3, 'Easy')
  await start(host)
  await finish(host, guest)

  // A guest votes, then the host reopens the lobby: nothing restarts.
  guest.send({ type: 'rematch' })
  await flush(guest)
  host.send({ type: 'lobby' })
  await flush(host)
  await vi.advanceTimersByTimeAsync(1000)
  await flush(host)
  expect(host.messages.at(-1).type).toBe('roster')
  await start(host)
  await finish(host, guest)
  // The old vote does not count for the new match.
  host.send({ type: 'rematch' })
  await flush(host)
  expect(host.last('rematch')?.waiting).toBe(true)
  expect(frame(host).phase).toBe('Result')

  // Leaving on the results screen returns the host to the roster with its AI.
  const closed = once(guest.peer, 'close')
  guest.peer.close()
  await closed
  await vi.waitFor(() =>
    expect(names(host)).toEqual(['Host', 'AI 1', null, 'AI 2']),
  )
})

test('AI changes and lobby requests sent while a match is loading are ignored', async () => {
  const { host } = await hostRoom()
  for (const slot of [1, 2, 3]) await setAi(host, slot, 'Medium')
  const rosters = () =>
    host.messages.filter(({ type }) => type === 'roster').length
  const before = rosters()
  host.send({ type: 'start' })
  host.send({ type: 'ai', slot: 1, level: null })
  host.send({ type: 'ai', slot: 2, level: 'Hard' })
  host.send({ type: 'lobby' })
  await vi.waitFor(() => expect(frame(host)?.phase).toBe('Countdown'))
  expect(rosters()).toBe(before)
  expect(host.last('ready').players.map(({ name }) => name)).toEqual([
    'Host',
    'AI 1',
    'AI 2',
    'AI 3',
  ])
})
