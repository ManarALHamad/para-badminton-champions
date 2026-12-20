import { parsePlayer, defaultPlayer, opponent } from '../src/profile.ts'
import { randomBytes } from 'node:crypto'
import { isIPv4, isIPv6 } from 'node:net'
import { WebSocketServer, WebSocket } from 'ws'
import { Match } from '../src/match.ts'
import { movement } from '../src/movement.ts'

const formats = new Set(['quick', 'standard', 'practice', 'free'])
const frameRate = 30
const matchSpeed = 0.75
const inputTtl = 250
const hitInterval = 100
const assist = Object.freeze({
  automatic: false,
  simple: false,
  single: false,
  window: 1,
})
const neutral = { x: 0, z: 0, assist }
const axis = (value) => Number.isFinite(value) && Math.abs(value) <= 1

const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
const send = (socket, message) => {
  if (socket?.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 65536) return socket.terminate()
  socket.send(JSON.stringify(message))
}

function sendReady(room) {
  const ready = { type: 'ready', venue: room.venue, format: room.format }
  if (room.custom || room.guestPlayer)
    ready.players = [
      room.player,
      room.guestPlayer ?? opponent(room.player.sport),
    ]
  send(room.host, { ...ready, side: 'blue' })
  send(room.guest, { ...ready, side: 'red' })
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
  send(room.host, packet)
  send(room.guest, packet)
}

function stopGame(room) {
  const { game } = room
  if (!game) return
  room.game = null
  clearInterval(game.timer)
  game.rig?.dispose()
}

async function startGame(room, ready = false) {
  stopGame(room)
  const game = {
    inputs: [neutral, neutral],
    lastHit: [-Infinity, -Infinity],
    votes: new Set(),
  }
  room.game = game
  try {
    const rig = await movement()
    // A close, rejoin or shutdown may replace this game during WASM init.
    if (room.game !== game) return rig.dispose()
    game.rig = rig
    if (
      room.host.readyState !== WebSocket.OPEN ||
      room.guest?.readyState !== WebSocket.OPEN
    )
      return stopGame(room)
    const match = new Match(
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
    if (room.format === 'free') match.score.endless = true
    game.match = match
    if (ready) sendReady(room)
    sendFrame(room, match)

    let previous = performance.now()
    game.timer = setInterval(() => {
      const now = performance.now()
      // Avoid a backlog after a suspended process. Match integrates fixed physics
      // steps; all clients see the same clock, independent of local preferences.
      const seconds = Math.min(0.25, (now - previous) / 1000) * matchSpeed
      previous = now
      const [host, guest] = game.inputs.map((input) =>
        now < input.until ? input : neutral,
      )
      match.step(seconds, host.x, host.z, assist, guest)
      sendFrame(room, match)
      if (match.phase === 'Result') clearInterval(game.timer)
    }, 1000 / frameRate)
    game.timer.unref()
  } catch {
    if (room.game !== game) return
    stopGame(room)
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
  const side = room.host === socket ? 0 : 1
  if (match.phase === 'Result') {
    if (data.type !== 'rematch' || game.votes.has(side)) return
    game.votes.add(side)
    if (game.votes.size === 2) void startGame(room)
    else send(socket, { type: 'rematch', waiting: true })
    return
  }
  if (!axis(data.x) || !axis(data.z)) return
  if (data.type === 'input') {
    game.inputs[side] = { x: data.x, z: data.z, assist, until: now + inputTtl }
  } else if (
    data.type === 'hit' &&
    // Two hits in every room: light (null) and heavy (Smash).
    (data.shot === null || data.shot === 'Smash')
  ) {
    if (now - game.lastHit[side] < hitInterval) return
    game.lastHit[side] = now
    // A pointed shot: finite numbers on the court, mirrored into the shared court
    // for the guest, whose camera looks from the other end.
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
    match.pressFor(side, data.shot, assist, data.x, data.z, aim)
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

export function lanRooms() {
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

    wss.on('connection', (socket) => {
      let code,
        room,
        count = 0,
        windowStart = performance.now()
      socket.alive = true
      socket.on('pong', () => {
        socket.alive = true
      })
      socket.on('error', () => socket.terminate())
      const fail = (message) => send(socket, { type: 'error', message })
      socket.on('message', (bytes, binary) => {
        const now = performance.now()
        if (now - windowStart >= 1000) {
          count = 0
          windowStart = now
        }
        if (++count > 80) return socket.close(1008, 'Too many messages')
        if (binary) return
        let data
        try {
          data = JSON.parse(bytes.toString())
        } catch {
          return
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return
        if (room) {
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
        const player =
          data.player === undefined ? defaultPlayer : parsePlayer(data.player)
        if (!player) return fail('Invalid athlete. Check your selection.')
        if (data.type === 'host') {
          if (!Number.isInteger(data.venue) || data.venue < 0 || data.venue > 2)
            return fail('Invalid arena.')
          const format = data.format === undefined ? 'practice' : data.format
          if (!formats.has(format)) return fail('Invalid match format.')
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
          rooms.set(code, room)
          send(socket, { type: 'waiting', code })
        } else if (data.type === 'join') {
          if (typeof data.code !== 'string' || !/^[A-F0-9]{6}$/.test(data.code))
            return fail('Enter a valid six-character room code.')
          const available = rooms.get(data.code)
          if (!available || available.host.readyState !== WebSocket.OPEN)
            return fail('Room not found. Check the code.')
          if (available.guest) return fail('Room is full.')
          if (available.player.sport !== player.sport)
            return fail(
              'Choose ' +
                available.player.sport +
                ' in Athlete to join this room.',
            )
          available.guestPlayer = data.player === undefined ? null : player
          code = data.code
          room = available
          room.guest = socket
          if (room.format === 'practice') sendReady(room)
          else void startGame(room, true)
        }
      })
      socket.on('close', () => {
        if (!room) return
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
