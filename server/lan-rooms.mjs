import {
  parsePlayer,
  defaultPlayer,
  nameRules,
  opponent,
} from '../src/profile.ts'
import { randomBytes } from 'node:crypto'
import { isIPv4, isIPv6 } from 'node:net'
import { WebSocketServer, WebSocket } from 'ws'
import { DoublesMatch } from '../src/doubles.ts'
import { DoublesAi, driveAi } from '../src/doublesAi.ts'
import { Match } from '../src/match.ts'
import { movement } from '../src/movement.ts'
import { isDifficulty } from '../src/difficulty.ts'

const formats = new Set(['quick', 'standard', 'practice', 'free'])
const frameRate = 30
const matchSpeed = 0.75
const inputTtl = 250
const hitInterval = 100
// Long enough for a phone to reload the page and re-open its seat.
const reconnectGrace = 15000
// Default time a ping may go unanswered before an in-match Doubles seat
// counts as dropped. Each lanRooms() instance can override it.
const defaultLiveness = 4000
const assist = Object.freeze({
  automatic: false,
  simple: false,
  single: false,
  window: 1,
})
const neutral = { x: 0, z: 0, assist }
const axis = (value) => Number.isFinite(value) && Math.abs(value) <= 1
const validSlot = (value) => Number.isInteger(value) && value >= 0 && value < 4

const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
const send = (socket, message) => {
  if (socket?.readyState !== WebSocket.OPEN) return
  // A stalled phone link fills the send buffer. Drop it like any other lost
  // connection so a Doubles seat still gets its reconnect grace.
  if (socket.bufferedAmount > 65536) return socket.terminate()
  socket.send(JSON.stringify(message))
}

function sendRoster(room, message) {
  const seats = room.seats.map((seat) => seat?.player ?? null)
  const ai = room.seats.map((seat) => seat?.ai ?? null)
  room.seats.forEach((seat, slot) => {
    if (!seat) return
    send(seat.socket, {
      type: 'roster',
      code: room.code,
      hosting: seat.socket === room.host,
      slot,
      seats,
      ...(ai.some(Boolean) ? { ai } : {}),
      ...(message ? { message } : {}),
    })
  })
}

function swapSeats(room, { a, b }) {
  if (!validSlot(a) || !validSlot(b) || a === b) return
  const first = room.seats[a]
  const second = room.seats[b]
  if (!first && !second) return
  room.seats[a] = second
  room.seats[b] = first
  for (const slot of [a, b]) dressAi(room, slot)
  sendRoster(room)
}

// AI players wear their team's colors, so they change when they switch ends.
function dressAi(room, slot) {
  const seat = room.seats[slot]
  if (!seat?.ai) return
  const { sport } = room.player
  seat.player = {
    ...(slot < 2 ? defaultPlayer : opponent(sport)),
    sport,
    name: `AI ${seat.number}`,
  }
}

// One host-only lobby action: a level adds an AI to an empty seat or changes
// an AI already there, and null removes it. A person's seat is never touched.
function setAi(room, { slot, level }) {
  if (!validSlot(slot) || (level !== null && !isDifficulty(level))) return
  const seat = room.seats[slot]
  if (seat ? !seat.ai : level === null) return
  if (level === null) room.seats[slot] = null
  else if (seat) seat.ai = level
  else {
    const used = room.seats.map((seat) => seat?.number)
    room.seats[slot] = {
      ai: level,
      number: [1, 2, 3].find((n) => !used.includes(n)),
    }
    dressAi(room, slot)
  }
  sendRoster(room)
}

function sendReady(room) {
  const ready = { type: 'ready', venue: room.venue, format: room.format }
  if (room.seats) {
    room.seats.forEach((_, slot) => sendDoublesReady(room, slot))
    return
  }
  if (room.custom || room.guestPlayer)
    ready.players = [
      room.player,
      room.guestPlayer ?? opponent(room.player.sport),
    ]
  send(room.host, { ...ready, side: 'blue' })
  send(room.guest, { ...ready, side: 'red' })
}

function sendDoublesReady(room, slot) {
  if (room.seats[slot].ai) return
  send(room.seats[slot].socket, {
    type: 'ready',
    venue: room.venue,
    format: room.format,
    players: room.seats.map((seat) => seat.player),
    slot,
    side: slot < 2 ? 'blue' : 'red',
    ...(room.seats[slot].socket === room.host ? { hosting: true } : {}),
  })
}

const connected = (socket) => socket.readyState === WebSocket.OPEN
// AI seats have no socket and are always present.
const present = (seat) => Boolean(seat.ai) || connected(seat.socket)
const missingSeat = (room) => room.seats.find((seat) => !present(seat))
const timedOut = (seat, now) =>
  seat.lostAt !== undefined && now >= seat.lostAt + reconnectGrace

function sendReconnectStatus(room) {
  for (const { socket } of room.seats)
    send(socket, {
      type: 'reconnecting',
      waiting: Boolean(room.game.reconnectDeadline),
    })
}

function claimSeat(room, socket, player, slot) {
  const credential = randomBytes(24).toString('base64url')
  room.seats[slot] = { socket, player, credential }
  // This is sent only to the seat owner, never in the roster or game frames.
  send(socket, { type: 'seat', code: room.code, credential })
}

function sendFrame(room, match) {
  const {
    score,
    phase,
    time,
    flight,
    message,
    feedback,
    power,
    lastShot,
    strokesPlayed,
    hitBy,
    contactPoint,
    receiver,
    ball,
    forecast,
    out,
    switched,
    free,
  } = match
  const packet = {
    type: 'frame',
    frame: {
      score: {
        points: score.points,
        games: score.games,
        history: score.history,
        server: score.server,
        winner: score.winner,
        end: score.end,
        quick: score.quick,
        endless: score.endless,
      },
      phase,
      time,
      flight,
      message,
      feedback,
      power,
      lastShot,
      strokesPlayed,
      hitBy,
      contactPoint,
      receiver,
      ball,
      forecast,
      out,
      switched,
      free,
      sport: match.sport,
      rig: { chairs: match.rig.chairs },
    },
  }
  if (room.seats) {
    packet.frame.doubles = match.doubles
    for (const { socket } of room.seats) send(socket, packet)
  } else {
    send(room.host, packet)
    send(room.guest, packet)
  }
}

// Each missing seat gets its own grace from the moment it dropped. While any
// seat is missing the match stays frozen; the first seat to time out ends it.
function scheduleExpiry(room, expire) {
  const { game } = room
  clearTimeout(game.reconnectTimer)
  const now = performance.now()
  const deadlines = room.seats
    .filter((seat) => !present(seat))
    .map((seat) => (seat.lostAt ??= now) + reconnectGrace)
  if (!deadlines.length) {
    if (game.reconnectDeadline) game.previous = now
    game.reconnectDeadline = undefined
    return
  }
  game.reconnectDeadline = Math.min(...deadlines)
  game.reconnectTimer = setTimeout(expire, game.reconnectDeadline - now)
  game.reconnectTimer.unref()
}

function stopGame(room) {
  const { game } = room
  if (!game) return
  room.game = null
  clearInterval(game.timer)
  if (room.seats) clearTimeout(game.reconnectTimer)
  game.rig?.dispose()
}

// Browsers answer pings in the network stack, even while page scripts are
// busy. A seat that stops answering is treated as dropped (reconnect grace).
function checkLiveness(room, now) {
  for (const { socket } of room.seats) {
    if (!socket) continue
    // A close handshake whose peer vanished can sit in CLOSING for 30 s: the
    // seat is gone but no close event has run, so nobody is told to wait.
    if (socket.readyState === WebSocket.CLOSING) {
      socket.terminate()
      continue
    }
    if (!connected(socket) || !room.liveness) continue
    const unanswered = socket.lastPing > socket.lastPong
    if (unanswered && now - socket.lastPing > room.liveness) {
      socket.terminate()
      continue
    }
    if (!unanswered && now - (socket.lastPing ?? 0) >= 1000) {
      socket.lastPing = now
      socket.ping()
    }
  }
}

async function startGame(room, ready = false) {
  stopGame(room)
  const doubles = Boolean(room.seats)
  const slots = doubles ? 4 : 2
  const game = {
    inputs: Array(slots).fill(neutral),
    lastHit: Array(slots).fill(-Infinity),
    votes: new Set(),
  }
  room.game = game
  try {
    const rig = await movement(slots)
    // A close, rejoin or shutdown may replace this game during WASM init.
    if (room.game !== game) return rig.dispose()
    game.rig = rig
    const complete = doubles
      ? room.seats.every((seat) => seat && present(seat))
      : [room.host, room.guest].every(
          (socket) => socket?.readyState === WebSocket.OPEN,
        )
    if (!complete) return stopGame(room)
    const match = doubles
      ? new DoublesMatch(rig, room.format, room.player.sport)
      : new Match(
          rig,
          'Medium',
          // 'free' is the older name of the Quick room.
          room.format === 'quick' || room.format === 'free',
          () => {},
          Math.random,
          true,
          // Every scored room plays on the open court with no resets.
          true,
          room.player.sport,
        )
    // Free movement has no scoring limit: points keep counting and nothing ends the game.
    if (!doubles && room.format === 'free') match.score.endless = true
    game.match = match
    if (doubles)
      game.bots = room.seats.map((seat, slot) =>
        seat.ai
          ? new DoublesAi(slot, seat.ai, Math.random, room.player.sport)
          : null,
      )
    if (ready) sendReady(room)
    sendFrame(room, match)

    game.previous = performance.now()
    game.timer = setInterval(() => {
      const now = performance.now()
      // Avoid a backlog after a suspended process. Match integrates fixed physics
      // steps; all clients see the same clock, independent of local preferences.
      const seconds = Math.min(0.25, (now - game.previous) / 1000) * matchSpeed
      game.previous = now
      if (doubles) checkLiveness(room, now)
      if (doubles && (game.reconnectDeadline || missingSeat(room))) {
        // Keep present clients hearing from the server while paused, so their
        // own dead-link check still works.
        if (game.reconnectDeadline && now - (game.pausedNotice ?? 0) >= 1000) {
          game.pausedNotice = now
          sendReconnectStatus(room)
        }
        return
      }
      const inputs = game.inputs.map((input) =>
        now < input.until ? input : neutral,
      )
      if (doubles) {
        driveAi(match, game.bots, inputs)
        match.step(seconds, inputs)
      } else {
        const [host, guest] = inputs
        match.step(seconds, host.x, host.z, assist, guest)
      }
      sendFrame(room, match)
      if (match.phase === 'Result') clearInterval(game.timer)
    }, 1000 / frameRate)
    game.timer.unref()
  } catch {
    if (room.game !== game) return
    stopGame(room)
    if (doubles)
      return sendRoster(room, 'Could not start the match. Try again.')
    send(room.guest, {
      type: 'error',
      message: 'Could not start the match. Try again.',
    })
    room.guest?.close(1011)
  }
}

function handleGameMessage(room, socket, data, now) {
  const game = room.game
  const match = game?.match
  if (!match) return
  const doubles = Boolean(room.seats)
  if (doubles && (game.reconnectDeadline || missingSeat(room))) return
  const slot = doubles
    ? room.seats.findIndex((seat) => seat?.socket === socket)
    : room.host === socket
      ? 0
      : 1
  if (slot < 0) return
  const side = doubles ? Math.floor(slot / 2) : slot
  if (match.phase === 'Result') {
    // Back to the roster with everyone still seated, e.g. to change AI levels.
    if (doubles && data.type === 'lobby' && socket === room.host) {
      stopGame(room)
      return sendRoster(room)
    }
    if (data.type !== 'rematch' || game.votes.has(slot)) return
    game.votes.add(slot)
    const voters = doubles
      ? room.seats.filter((seat) => !seat.ai).length
      : game.inputs.length
    if (game.votes.size === voters) void startGame(room)
    else send(socket, { type: 'rematch', waiting: true })
    return
  }
  if (!axis(data.x) || !axis(data.z)) return
  if (data.type === 'input') {
    game.inputs[slot] = { x: data.x, z: data.z, assist, until: now + inputTtl }
  } else if (
    data.type === 'hit' &&
    // Two hits in every room: light (null) and heavy (Smash).
    (data.shot === null || data.shot === 'Smash')
  ) {
    if (now - game.lastHit[slot] < hitInterval) return
    game.lastHit[slot] = now
    // A pointed shot: finite numbers on the court, mirrored into the shared court
    // for the red side, whose camera looks from the other end.
    const point = data.aim
    const aim =
      point &&
      typeof point === 'object' &&
      Number.isFinite(point.x) &&
      Number.isFinite(point.z) &&
      Math.abs(point.x) <= 4 &&
      Math.abs(point.z) <= 8
        ? side === 0
          ? { x: point.x, z: point.z }
          : { x: -point.x, z: -point.z }
        : null
    if (doubles) match.pressFor(slot, data.shot, data.x, data.z, aim)
    else match.pressFor(side, data.shot, assist, data.x, data.z, aim)
  }
}

// Accept only the address the TCP connection reached, or localhost on
// loopback. A caller-supplied DNS name must not authorize an upgrade.
function trustedHost(host, localAddress) {
  if (!host || !localAddress) return false
  try {
    const url = new URL(`http://${host}`)
    if (url.host !== host) return false
    const local = isIPv6(localAddress)
      ? new URL(`http://[${localAddress}]`).hostname
      : localAddress
    if (url.hostname === local) return true
    if (isIPv4(url.hostname))
      return new URL(`http://[::ffff:${url.hostname}]`).hostname === local
    return (
      url.hostname === 'localhost' &&
      ['127.0.0.1', '[::1]', '[::ffff:7f00:1]'].includes(local)
    )
  } catch {
    return false
  }
}

export function lanRooms(options = {}) {
  // Tests with fake timers pass { liveness: 0 }: pongs need real I/O.
  const liveness = options.liveness ?? defaultLiveness
  function attach({ httpServer }) {
    if (!httpServer) return
    const rooms = new Map()
    const wss = new WebSocketServer({ noServer: true, maxPayload: 512 })
    const upgrade = (req, socket, head) => {
      if (req.url !== '/pbc-lan') return
      const expectedOrigin = `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`
      if (
        !trustedHost(req.headers.host, req.socket.localAddress) ||
        req.headers.origin !== expectedOrigin ||
        wss.clients.size >= 32
      ) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
        return
      }
      wss.handleUpgrade(req, socket, head, (client) =>
        wss.emit('connection', client),
      )
    }
    httpServer.on('upgrade', upgrade)
    const heartbeat = setInterval(() => {
      for (const peer of wss.clients) {
        if (!peer.alive) peer.terminate()
        else {
          peer.alive = false
          peer.ping()
        }
      }
    }, 15000)
    heartbeat.unref()
    httpServer.once('close', () => {
      clearInterval(heartbeat)
      httpServer.off('upgrade', upgrade)
      for (const room of rooms.values()) stopGame(room)
      rooms.clear()
      for (const peer of wss.clients) peer.terminate()
      wss.close()
    })

    function leaveDoubles(room, departed) {
      if (
        rooms.get(room.code) !== room ||
        !room.seats.some((seat) => seat?.socket === departed)
      )
        return
      stopGame(room)
      if (room.host === departed || !connected(room.host)) {
        rooms.delete(room.code)
        for (const seat of room.seats) {
          if (!seat?.socket || seat.socket === departed) continue
          send(seat.socket, { type: 'ended' })
          seat.socket.close(1000)
        }
      } else {
        room.seats = room.seats.map((seat) =>
          !seat || seat.socket === departed || !present(seat)
            ? null
            : seat,
        )
        sendRoster(room, 'A player left. Refill the seat to start again.')
      }
    }

    function expireSeats(room) {
      const now = performance.now()
      const expired = room.seats.find(
        (seat) => !present(seat) && timedOut(seat, now),
      )
      if (expired) leaveDoubles(room, expired.socket)
      else if (room.game) scheduleExpiry(room, () => expireSeats(room))
    }

    function suspendDoubles(room) {
      const { game } = room
      const first = !game.reconnectDeadline
      game.inputs.fill(neutral)
      scheduleExpiry(room, () => expireSeats(room))
      if (!first) return
      sendFrame(room, game.match)
      sendReconnectStatus(room)
    }

    wss.on('connection', (socket) => {
      let code,
        room,
        count = 0,
        windowStart = performance.now()
      socket.alive = true
      socket.lastPong = performance.now()
      socket.on('pong', () => {
        socket.alive = true
        socket.lastPong = performance.now()
      })
      socket.on('error', (error) => {
        if (error.code?.startsWith('WS_ERR_')) socket.noResume = true
        socket.terminate()
      })
      const fail = (message) => send(socket, { type: 'error', message })
      // Anyone seated may change their own name, and only their own.
      function rename(name) {
        const seat = room.seats.find((seat) => seat?.socket === socket)
        if (!seat) return
        const player = parsePlayer({ ...seat.player, name })
        if (!player) return fail(nameRules)
        if (player.name === seat.player.name) return
        seat.player = player
        sendRoster(room)
      }
      socket.on('message', (bytes, binary) => {
        if (!connected(socket)) return
        const now = performance.now()
        if (now - windowStart >= 1000) {
          count = 0
          windowStart = now
        }
        if (++count > 80) {
          socket.noResume = true
          return socket.close(1008, 'Too many messages')
        }
        if (binary) return
        let data
        try {
          data = JSON.parse(bytes.toString())
        } catch {
          return
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return
        if (room) {
          if (room.seats && data.type === 'leave') {
            leaveDoubles(room, socket)
            return socket.close(1000)
          }
          if (room.seats && !room.game) {
            if (data.type === 'rename') return rename(data.name)
            if (room.host !== socket) return
            if (data.type === 'swap') swapSeats(room, data)
            if (data.type === 'ai') setAi(room, data)
            if (data.type === 'start') {
              if (room.seats.some((seat) => !seat || !present(seat)))
                return fail('Fill all four seats before starting.')
              void startGame(room, true)
            }
            return
          }
          if (room.format !== 'practice')
            return handleGameMessage(room, socket, data, now)
          if (
            data.type !== 'pose' ||
            !Number.isFinite(data.x) ||
            !Number.isFinite(data.z)
          )
            return
          const peer = room.host === socket ? room.guest : room.host
          send(peer, {
            type: 'pose',
            x: clamp(data.x, -2.6, 2.6),
            z: clamp(data.z, 0.55, 6.25),
            swing: data.swing === true,
          })
          return
        }
        if (data.type === 'leave') {
          const available =
            typeof data.code === 'string' && rooms.get(data.code)
          const seat =
            typeof data.credential === 'string' &&
            /^[\w-]{32}$/.test(data.credential)
              ? available?.seats?.find(
                  (seat) => seat?.credential === data.credential,
                )
              : undefined
          // The private key proves ownership, e.g. Leave pressed mid-reconnect.
          if (seat) {
            const previous = seat.socket
            previous.noResume = true
            leaveDoubles(available, previous)
            previous.terminate()
          }
          return socket.close(1000)
        }
        if (data.type === 'resume') {
          const available =
            typeof data.code === 'string' && rooms.get(data.code)
          const game = available?.game
          const slot =
            typeof data.credential === 'string' &&
            /^[\w-]{32}$/.test(data.credential)
              ? available?.seats?.findIndex(
                  (seat) => seat?.credential === data.credential,
                )
              : -1
          if (
            !(slot >= 0) ||
            !game?.match ||
            game.match.phase === 'Result' ||
            timedOut(available.seats[slot], now)
          )
            return fail(
              'This Doubles match is no longer available to reconnect.',
            )
          const seat = available.seats[slot]
          if (seat.socket.noResume)
            return fail(
              'This Doubles match is no longer available to reconnect.',
            )
          code = available.code
          room = available
          const previous = seat.socket
          if (previous === room.host) room.host = socket
          seat.socket = socket
          // The private seat key proves ownership. A reload can arrive before the
          // old close is processed, and a phone's dropped Wi-Fi link can stay
          // half-open on the server for up to 30 s: the newest connection wins.
          if (previous.readyState !== WebSocket.CLOSED) {
            send(previous, { type: 'replaced' })
            previous.close(4001, 'Seat reopened')
            setTimeout(() => previous.terminate(), 1000).unref()
          }
          seat.lostAt = undefined
          game.inputs[slot] = neutral
          if (game.reconnectDeadline)
            scheduleExpiry(room, () => expireSeats(room))
          sendDoublesReady(room, slot)
          sendFrame(room, game.match)
          sendReconnectStatus(room)
          return
        }
        const player =
          data.player === undefined ? defaultPlayer : parsePlayer(data.player)
        if (!player) return fail('Invalid athlete. Check your selection.')
        if (data.type === 'host') {
          if (!Number.isInteger(data.venue) || data.venue < 0 || data.venue > 2)
            return fail('Invalid arena.')
          const doubles = data.mode === 'doubles'
          const format = data.format === undefined ? 'practice' : data.format
          if (!formats.has(format) || (doubles && format === 'practice'))
            return fail('Invalid match format.')
          do {
            code = randomBytes(3).toString('hex').toUpperCase()
          } while (rooms.has(code))
          room = {
            host: socket,
            player,
            custom: data.player !== undefined,
            guest: null,
            venue: data.venue,
            format,
            game: null,
          }
          if (doubles) {
            room.code = code
            room.seats = [null, null, null, null]
            room.liveness = liveness
            claimSeat(room, socket, player, 0)
          }
          rooms.set(code, room)
          if (doubles) sendRoster(room)
          else send(socket, { type: 'waiting', code })
        } else if (data.type === 'join') {
          if (typeof data.code !== 'string' || !/^[A-F0-9]{6}$/.test(data.code))
            return fail('Enter a valid six-character room code.')
          const available = rooms.get(data.code)
          if (!available || available.host.readyState !== WebSocket.OPEN)
            return fail('Room not found. Check the code.')
          const slot = available.seats?.indexOf(null)
          if (available.guest || slot === -1) return fail('Room is full.')
          if (available.player.sport !== player.sport)
            return fail(
              'Choose ' +
                available.player.sport +
                ' in Athlete to join this room.',
            )
          code = data.code
          room = available
          if (room.seats) {
            claimSeat(room, socket, player, slot)
            return sendRoster(room)
          }
          room.guestPlayer = data.player === undefined ? null : player
          room.guest = socket
          if (room.format === 'practice') sendReady(room)
          else void startGame(room, true)
        }
      })
      socket.on('close', (status) => {
        if (!room) return
        if (room.seats) {
          if (
            rooms.get(code) !== room ||
            !room.seats.some((seat) => seat?.socket === socket)
          )
            return
          if (
            room.game?.match &&
            room.game.match.phase !== 'Result' &&
            !socket.noResume &&
            [1000, 1001, 1005, 1006].includes(status)
          )
            return suspendDoubles(room)
          return leaveDoubles(room, socket)
        }
        stopGame(room)
        if (room.host === socket) {
          rooms.delete(code)
          send(room.guest, { type: 'ended' })
          room.guest?.close(1000)
        } else if (rooms.get(code) === room) {
          room.guest = null
          send(room.host, { type: 'waiting', code })
        }
      })
    })
  }
  return {
    name: 'pbc-lan',
    configureServer: attach,
    configurePreviewServer: attach,
  }
}
