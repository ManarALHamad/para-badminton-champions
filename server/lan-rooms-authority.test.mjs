import { EventEmitter } from 'node:events'
import { Duplex } from 'node:stream'
import { afterEach, expect, test, vi } from 'vitest'
import { WebSocket } from 'ws'
import { lanRooms } from './lan-rooms.mjs'

let http
const peers = []
afterEach(() => {
  http?.emit('close')
  http = undefined
  for (const peer of peers.splice(0)) peer.terminate()
  vi.useRealTimers()
})

function start() {
  http = new EventEmitter()
  lanRooms().configureServer({ httpServer: http })
}

// Real WS handshake and frames over linked streams; no listening port.
function connect({ host = 'localhost', origin = `http://${host}` } = {}) {
  let handshake, clientStream, serverStream
  const stream = (write, peer) =>
    new Duplex({
      read() {},
      write(chunk, _encoding, done) {
        write(chunk)
        done()
      },
      final(done) {
        peer().push(null)
        done()
      },
    })
  clientStream = stream(
    (chunk) => serverStream.push(chunk),
    () => serverStream,
  )
  serverStream = stream(
    (chunk) => {
      if (!handshake) handshake = chunk.toString()
      else clientStream.push(chunk)
    },
    () => clientStream,
  )
  serverStream.localAddress = '127.0.0.1'
  http.emit(
    'upgrade',
    {
      url: '/pbc-lan',
      method: 'GET',
      socket: serverStream,
      headers: {
        host,
        origin,
        upgrade: 'websocket',
        connection: 'Upgrade',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        'sec-websocket-version': '13',
      },
    },
    serverStream,
    Buffer.alloc(0),
  )
  if (!handshake.startsWith('HTTP/1.1 101')) {
    clientStream.destroy()
    serverStream.destroy()
    return { handshake }
  }
  const client = new WebSocket(null, undefined, {
    autoPong: true,
    closeTimeout: 100,
  })
  client._isServer = false
  client.setSocket(clientStream, Buffer.alloc(0), {
    allowSynchronousEvents: true,
  })
  peers.push(client)
  const messages = []
  client.on('message', (bytes) => messages.push(JSON.parse(bytes)))
  return {
    client,
    messages,
    handshake,
    send: (message) => client.send(JSON.stringify(message)),
    frame: () =>
      messages.findLast((message) => message.type === 'frame')?.frame,
  }
}

async function pair(format) {
  const host = connect(),
    guest = connect()
  host.send({ type: 'host', venue: 1, format })
  await vi.waitFor(() => expect(host.messages[0]?.type).toBe('waiting'))
  expect(host.messages[0].code).toMatch(/^[A-F0-9]{6}$/)
  guest.send({ type: 'join', code: host.messages[0].code })
  return { host, guest }
}

test('quick rooms send both sides ready before the same authoritative countdown frame', async () => {
  start()
  const { host, guest } = await pair('quick')
  await vi.waitFor(() =>
    expect(guest.messages[0]).toEqual({
      type: 'ready',
      side: 'red',
      venue: 1,
      format: 'quick',
    }),
  )
  expect(host.messages[1]).toEqual({
    type: 'ready',
    side: 'blue',
    venue: 1,
    format: 'quick',
  })
  await vi.waitFor(() => expect(guest.frame()).toBeDefined())
  expect(host.frame()).toEqual(guest.frame())
  expect(host.frame()).toMatchObject({
    score: { points: [0, 0], quick: true },
    phase: 'Countdown',
    rig: { chairs: [{ x: 0 }, { x: 0 }] },
  })
})

test('standard rooms reject peer poses and simulated state, and expire movement axes', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  start()
  const { host, guest } = await pair('standard')
  await vi.waitFor(() => expect(guest.frame()?.phase).toBe('Countdown'))
  await vi.advanceTimersByTimeAsync(3000)
  expect(guest.frame().phase).toBe('Countdown')
  expect(guest.frame().time).toBeCloseTo(2.25, 1)
  await vi.advanceTimersByTimeAsync(1100)
  expect(guest.frame().score.quick).toBe(false)
  // Best of 3 is played on the open court like every scored room.
  expect(guest.frame().free).toBe(true)
  expect(guest.frame().phase).toBe('Ready')
  guest.send({ type: 'hit', shot: 'Serve', x: 0, z: 0, side: 0 })
  host.send({ type: 'hit', shot: '__proto__', x: 0, z: 0 })
  await vi.advanceTimersByTimeAsync(150)
  expect(guest.frame().phase).toBe('Ready')
  // Rooms have two hits (light, heavy); the six-shot names are not accepted.
  host.send({ type: 'hit', shot: 'Serve', x: 1, z: 0 })
  await vi.advanceTimersByTimeAsync(150)
  expect(guest.frame().phase).toBe('Ready')
  host.send({ type: 'hit', shot: null, x: 1, z: 0 })
  await vi.advanceTimersByTimeAsync(34)
  expect(guest.frame().phase).toBe('Rally')
  guest.send({ type: 'pose', x: 50, z: 50, swing: true })
  guest.send({ type: 'frame', frame: { score: { points: [99, 99] } } })
  guest.send({ type: 'input', x: 100, z: 0 })
  await vi.advanceTimersByTimeAsync(100)
  expect(host.frame().rig.chairs[1].x).toBe(0)
  expect(host.messages.some((message) => message.type === 'pose')).toBe(false)
  guest.send({ type: 'input', x: 0.5, z: 0, score: { points: [99, 99] } })
  await vi.advanceTimersByTimeAsync(150)
  expect(host.frame().rig.chairs[1].x).toBeLessThan(0)
  expect(host.frame().rig.chairs[0].x).toBe(0)
  expect(host.frame().score.points).toEqual([0, 0])
  await vi.advanceTimersByTimeAsync(800)
  expect(host.frame().rig.chairs[1].speed).toBe(0)
  expect(host.frame()).toEqual(guest.frame())
})

test('free rooms are authoritative, take only light and heavy hits and let the server serve anywhere', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  start()
  const { host, guest } = await pair('free')
  await vi.waitFor(() =>
    expect(guest.messages[0]).toEqual({
      type: 'ready',
      side: 'red',
      venue: 1,
      format: 'free',
    }),
  )
  await vi.waitFor(() => expect(guest.frame()).toBeDefined())
  expect(host.frame()).toMatchObject({
    free: true,
    score: { points: [0, 0], quick: true },
  })
  expect(host.frame().spots).toBeUndefined()
  await vi.advanceTimersByTimeAsync(4200)
  expect(guest.frame().phase).toBe('Ready')
  // The guest is not the server; six-shot names are not accepted from clients.
  guest.send({ type: 'hit', shot: null, x: 0, z: 0 })
  host.send({ type: 'hit', shot: 'Clear', x: 0, z: 0 })
  await vi.advanceTimersByTimeAsync(150)
  expect(guest.frame().phase).toBe('Ready')
  expect(guest.frame().strokesPlayed).toBe(0)
  // The server decides where the shuttle is: it follows the server's chair.
  host.send({ type: 'input', x: 0.6, z: 0 })
  await vi.advanceTimersByTimeAsync(300)
  const chair = host.frame().rig.chairs[0]
  expect(chair.x).toBeGreaterThan(0.1)
  expect(host.frame().ball.x).toBeCloseTo(chair.x + 0.46, 1)
  host.send({ type: 'hit', shot: 'Smash', x: 0, z: 0 })
  await vi.advanceTimersByTimeAsync(100)
  expect(host.frame().phase).toBe('Rally')
  expect(host.frame().lastShot).toBe('Serve')
  expect(host.frame()).toEqual(guest.frame())
})

test('free rooms honor a pointed shot, mirrored for the guest, and ignore bad aims', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  start()
  const { host, guest } = await pair('free')
  await vi.waitFor(() => expect(guest.frame()).toBeDefined())
  await vi.advanceTimersByTimeAsync(4200)
  expect(host.frame().phase).toBe('Ready')
  // Host serves toward the far-right corner of the rival half (negative z is forward).
  host.send({ type: 'hit', shot: null, x: 0, z: 0, aim: { x: 1.4, z: -4.2 } })
  await vi.advanceTimersByTimeAsync(100)
  expect(host.frame().phase).toBe('Rally')
  expect(host.frame().forecast.landing.x).toBeCloseTo(1.4, 0)
  expect(host.frame().forecast.landing.z).toBeCloseTo(-4.2, 0)
  // The guest returns, pointing at its own forward-left in its own view.
  for (let i = 0; i < 200; i++) {
    const frame = guest.frame()
    if (frame.flight >= frame.forecast.intercept.time - 0.5) break
    await vi.advanceTimersByTimeAsync(20)
  }
  guest.send({ type: 'hit', shot: null, x: 0, z: 0, aim: { x: -1.2, z: -5 } })
  await vi.advanceTimersByTimeAsync(800)
  expect(host.frame().hitBy).toBe(1)
  // Guest view (-1.2, -5) is the shared court (1.2, 5).
  expect(host.frame().forecast.landing.x).toBeCloseTo(1.2, 0)
  expect(host.frame().forecast.landing.z).toBeCloseTo(5, 0)
  // Malformed aims are ignored rather than crashing the room.
  host.send({ type: 'hit', shot: null, x: 0, z: 0, aim: { x: 'a', z: null } })
  host.send({ type: 'hit', shot: null, x: 0, z: 0, aim: { x: 99, z: 99 } })
  await vi.advanceTimersByTimeAsync(300)
  expect(host.frame()).toEqual(guest.frame())
})

test('an omitted format still relays only sanitized practice poses', async () => {
  start()
  const { host, guest } = await pair(undefined)
  await vi.waitFor(() =>
    expect(guest.messages[0]).toMatchObject({
      type: 'ready',
      format: 'practice',
    }),
  )
  host.send({ type: 'pose', x: 50, z: -50, swing: true, points: [99, 99] })
  await vi.waitFor(() =>
    expect(guest.messages[1]).toEqual({
      type: 'pose',
      x: 2.6,
      z: 0.55,
      swing: true,
    }),
  )
  expect(host.frame()).toBeUndefined()
})

test('an invalid explicit format is rejected without a room code', async () => {
  start()
  const host = connect()
  host.send({ type: 'host', venue: 1, format: null })
  await vi.waitFor(() =>
    expect(host.messages).toEqual([
      { type: 'error', message: 'Invalid match format.' },
    ]),
  )
})

test('guest departure stops frames and permits another player to join the same code', async () => {
  start()
  const { host, guest } = await pair('standard')
  await vi.waitFor(() => expect(guest.frame()).toBeDefined())
  guest.client.close()
  await vi.waitFor(() => expect(host.messages.at(-1)).toEqual(host.messages[0]))
  const replacement = connect()
  replacement.send({ type: 'join', code: host.messages[0].code })
  await vi.waitFor(() => expect(replacement.frame()?.phase).toBe('Countdown'))
  expect(replacement.messages[0]).toMatchObject({ type: 'ready', side: 'red' })
  host.client.close()
  await vi.waitFor(() =>
    expect(replacement.messages.at(-1)?.type).toBe('ended'),
  )
})

test('rejects an untrusted Host or Origin before upgrading', () => {
  start()
  expect(connect({ host: 'not-local.example' }).handshake).toMatch(
    /^HTTP\/1\.1 403/,
  )
  expect(connect({ origin: 'http://not-local.example' }).handshake).toMatch(
    /^HTTP\/1\.1 403/,
  )
})

test('a quick match result persists until each side votes for a rematch', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  start()
  const { host, guest } = await pair('quick')
  await vi.waitFor(() => expect(guest.frame()?.phase).toBe('Countdown'))
  await vi.advanceTimersByTimeAsync(4100)
  host.send({ type: 'rematch' }) // An early vote must not count.
  for (let points = 1; points <= 5; points++) {
    expect(host.frame().phase).toBe('Ready')
    host.send({ type: 'hit', shot: null, x: 1, z: 0 })
    // Nobody returns: the point is scored, then the shuttle flies back to the server.
    for (let i = 0; i < 60 && host.frame().score.points[0] < points; i++)
      await vi.advanceTimersByTimeAsync(100)
    expect(host.frame().score.points).toEqual([points, 0])
    for (let i = 0; i < 60 && host.frame().phase === 'Point'; i++)
      await vi.advanceTimersByTimeAsync(100)
  }
  for (let i = 0; i < 60 && host.frame().phase === 'Rally'; i++)
    await vi.advanceTimersByTimeAsync(100)
  expect(guest.frame()).toMatchObject({ phase: 'Result', score: { winner: 0 } })
  guest.send({ type: 'rematch' })
  guest.send({ type: 'rematch' })
  await vi.waitFor(() =>
    expect(guest.messages.at(-1)).toEqual({ type: 'rematch', waiting: true }),
  )
  expect(host.frame().phase).toBe('Result')
  host.send({ type: 'rematch' })
  await vi.waitFor(() =>
    expect(guest.frame()).toMatchObject({
      phase: 'Countdown',
      score: { points: [0, 0], winner: null },
    }),
  )
  expect(host.frame()).toEqual(guest.frame())
})

test('a Free movement room has no scoring limit while Quick and Standard end at their goal', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  start()
  const { host, guest } = await pair('free')
  await vi.waitFor(() => expect(guest.frame()?.phase).toBe('Countdown'))
  expect(host.frame().score).toMatchObject({ endless: true })
  await vi.advanceTimersByTimeAsync(4100)
  // Seven unreturned serves: past the first-to-5 goal, the game keeps going.
  for (let points = 1; points <= 7; points++) {
    host.send({ type: 'hit', shot: null, x: 1, z: 0 })
    for (let i = 0; i < 60 && host.frame().score.points[0] < points; i++)
      await vi.advanceTimersByTimeAsync(100)
    expect(host.frame().score.points).toEqual([points, 0])
    expect(host.frame().score.winner).toBeNull()
    for (let i = 0; i < 60 && host.frame().phase === 'Point'; i++)
      await vi.advanceTimersByTimeAsync(100)
    expect(host.frame().phase).toBe('Ready')
  }
  expect(host.frame()).toEqual(guest.frame())
})

test('quick rooms are not endless', async () => {
  start()
  const { host } = await pair('quick')
  await vi.waitFor(() => expect(host.frame()).toBeDefined())
  expect(host.frame().score.endless).toBe(false)
})

test('closes a client that exceeds the room message rate', async () => {
  start()
  const peer = connect()
  const closed = new Promise((resolve) => peer.client.once('close', resolve))
  for (let i = 0; i < 81; i++) peer.send({ type: 'ignored' })
  await expect(closed).resolves.toBe(1008)
})

test('same-class rooms validate and share only public athlete fields', async () => {
  const { defaultPlayer } = await import('../src/profile.ts')
  start()
  const host = connect(),
    guest = connect()
  host.send({
    type: 'host',
    format: 'quick',
    venue: 1,
    player: { ...defaultPlayer, sport: 'SU5', id: 'private' },
  })
  await vi.waitFor(() => expect(host.messages[0]?.code).toBeTruthy())
  const join = { type: 'join', code: host.messages[0].code }
  guest.send({ ...join, player: { ...defaultPlayer, sport: 'WH1' } })
  await vi.waitFor(() => expect(guest.messages[0]?.message).toContain('SU5'))
  guest.send({
    ...join,
    player: { ...defaultPlayer, sport: 'SU5', jersey: 'unknown' },
  })
  await vi.waitFor(() =>
    expect(guest.messages[1]?.message).toContain('Invalid athlete'),
  )
  const player = {
    ...defaultPlayer,
    sport: 'SU5',
    name: 'Ali',
    model: 'Female',
    country: 'ITA',
  }
  guest.send({ ...join, player })
  await vi.waitFor(() => expect(host.frame()?.sport).toBe('SU5'))
  expect(host.messages[1].players[1]).toEqual(player)
  expect(guest.messages[2].players[0]).not.toHaveProperty('id')
})
