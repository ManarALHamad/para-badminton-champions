import { profile, storeProfile } from './local'
import { nameRules, parsePlayer, type Player } from './profile'
import {
  seatName,
  type DoublesSlot,
  type LanFormat,
  type MatchFrame,
} from './matchFrame'
import type { Shot } from './flight'
import { difficulties, type Difficulty } from './difficulty'

type Pose = { x: number; z: number; swing?: boolean }
export type LanSide = 'blue' | 'red'
export type LanPlayers = [Player, Player] | [Player, Player, Player, Player]

type Roster = {
  code: string
  hosting: boolean
  slot: number
  seats: (Player | null)[]
  ai?: (Difficulty | null)[]
  message?: string
}

type Seat = { code: string; credential: string }
type Request =
  | { type: 'host'; venue: number; format: LanFormat; mode?: 'doubles' }
  | { type: 'join'; code: string }
  | ({ type: 'resume' } & Seat)
const seatKey = 'pbc.doubles-seat'

function savedSeat(): Seat | undefined {
  try {
    const seat = JSON.parse(sessionStorage.getItem(seatKey) ?? 'null')
    if (
      typeof seat?.code === 'string' &&
      /^[A-F0-9]{6}$/.test(seat.code) &&
      typeof seat.credential === 'string' &&
      /^[\w-]{32}$/.test(seat.credential)
    )
      return seat
  } catch {
    /* Storage may be unavailable; live connection recovery still works. */
  }
}

function saveSeat(seat?: Seat) {
  try {
    if (seat) sessionStorage.setItem(seatKey, JSON.stringify(seat))
    else sessionStorage.removeItem(seatKey)
  } catch {
    /* Storage may be unavailable. */
  }
}

type Hooks = {
  venue: () => number
  ready: (
    venue: number,
    side: LanSide,
    format: LanFormat,
    players: LanPlayers,
    slot?: DoublesSlot,
    hosting?: boolean,
  ) => void
  lobby: () => void
  peer: (pose: Pose) => void
  frame: (frame: MatchFrame) => void
  reconnecting: (message: string) => void
  rematch: () => void
  renamed: () => void
}

const unit = (n: number) => Math.max(-1, Math.min(1, n))
export function bindLan(hooks: Hooks) {
  const get = (id: string) => document.getElementById(id)!
  const lobby = get('lan-room') as HTMLDialogElement
  const host = get('lan-host') as HTMLButtonElement
  const format = get('lan-format') as HTMLSelectElement
  const playerCount = get('lan-players') as HTMLSelectElement
  const join = get('lan-join') as HTMLButtonElement
  const codeInput = get('lan-input') as HTMLInputElement
  const title = get('lan-title')
  const choices = get('lan-choices')
  const invite = get('lan-invite')
  const backButton = get('lan-back')
  const code = get('lan-code')
  const status = get('lan-status')
  const roster = get('lan-roster')
  const swapHint = get('lan-swap-hint')
  const start = get('lan-start') as HTMLButtonElement
  let socket: WebSocket | undefined
  let deadline: number | undefined
  let retry: number | undefined
  let reconnectUntil = 0
  let reconnecting = false
  let heard = 0
  let seat = savedSeat()
  let activeSeat = Boolean(seat)
  let paired = false
  let room: Roster | undefined
  let selected = -1
  // Reads "Blue 1 · Name" as text; the seat is shown as a small tag above.
  function seatLabel(
    node: HTMLElement,
    slot: number,
    name: string,
    level = '',
  ) {
    const [tag, dot, who, ai] = ['tag', 'dot', 'who', 'level'].map((part) => {
      const span = document.createElement('span')
      span.className = `seat-${part}`
      return span
    })
    tag.textContent = seatName(slot)
    dot.textContent = ' · '
    who.textContent = name
    ai.textContent = level && ` · ${level}`
    who.append(ai)
    node.replaceChildren(tag, dot, who)
  }
  const seats = Array.from({ length: 4 }, (_, slot) => {
    const row = document.createElement('li')
    const button = document.createElement('button')
    const text = document.createElement('span')
    const list = get(slot < 2 ? 'lan-blue-seats' : 'lan-red-seats')
    button.type = 'button'
    button.onclick = () => {
      if (!room?.hosting) return
      if (selected < 0) selected = slot
      else {
        if (slot !== selected && (room.seats[selected] || room.seats[slot]))
          send({ type: 'swap', a: selected, b: slot }, false)
        selected = -1
      }
      updateSelection()
    }
    const ai = document.createElement('div')
    const level = document.createElement('select')
    const toggle = document.createElement('button')
    ai.className = 'lan-ai'
    level.setAttribute('aria-label', `AI level for ${seatName(slot)}`)
    level.append(...difficulties.map((name) => new Option(name)))
    level.value = 'Medium'
    level.onchange = () => {
      if (room?.ai?.[slot]) send({ type: 'ai', slot, level: level.value }, false)
    }
    toggle.type = 'button'
    toggle.onclick = () =>
      send(
        { type: 'ai', slot, level: room?.ai?.[slot] ? null : level.value },
        false,
      )
    ai.append(level, toggle)
    row.append(button, text, ai)
    list.append(row)
    return { button, text, row, ai, level, toggle }
  })
  start.onclick = () => send({ type: 'start' }, false)
  const nameInput = get('lan-name') as HTMLInputElement
  const nameError = get('lan-name-error')
  // Sent to the server but not yet shown in a roster.
  let pendingName: string | undefined
  // Typed but not saved when the host started the match.
  let draftName: string | undefined
  function showNameError(message = '') {
    nameError.textContent = message
    nameError.hidden = !message
  }
  function keepName(name: string) {
    pendingName = undefined
    if (profile.player.name === name) return
    storeProfile({ ...profile.player, name })
    hooks.renamed()
  }
  // Saves on Enter, the Save button, or leaving the field.
  function saveName() {
    const current = room?.seats[room.slot]
    if (!current || paired) return
    const player = parsePlayer({ ...current, name: nameInput.value })
    if (!player) return showNameError(nameRules)
    showNameError()
    const { name } = player
    nameInput.value = name
    if (name === (pendingName ?? current.name)) {
      if (pendingName === undefined) keepName(name)
      return
    }
    // The profile follows once the roster confirms it, so the two never differ.
    if (send({ type: 'rename', name }, false, true)) pendingName = name
  }
  nameInput.oninput = () => showNameError()
  nameInput.onchange = saveName
  get('lan-name-form').onsubmit = (e) => {
    e.preventDefault()
    saveName()
  }

  function updateSelection() {
    seats.forEach(({ button }, i) =>
      button.setAttribute('aria-pressed', String(i === selected)),
    )
    swapHint.textContent =
      selected < 0
        ? 'Choose two seats to swap players.'
        : 'Choose another seat to swap, or the same seat to cancel.'
  }

  function showRoster(message: Roster) {
    const newRoom = paired || room?.code !== message.code
    if (paired) hooks.lobby()
    paired = false
    activeSeat = false
    saveSeat()
    reconnectStatus('')
    // Someone joining elsewhere or renaming must not cancel a swap in progress,
    // but a seat that empties or fills now holds someone else.
    if (
      newRoom ||
      (selected >= 0 &&
        Boolean(room?.seats[selected]) !== Boolean(message.seats[selected]))
    )
      selected = -1
    room = message
    const ownName = message.seats[message.slot]?.name ?? ''
    if (ownName === pendingName) keepName(ownName)
    if (newRoom) {
      nameInput.value = draftName ?? ownName
      draftName = undefined
      showNameError()
    } else if (
      document.activeElement !== nameInput &&
      pendingName === undefined &&
      nameError.hidden
    )
      nameInput.value = ownName
    updateSelection()
    const filled = message.seats.filter(Boolean).length
    show(
      message.message ??
        (filled < 4
          ? `Waiting for players · ${filled}/4`
          : 'All four seats are filled.'),
      {
        hosting: message.hosting,
        roomCode: message.code,
        doubles: true,
      },
    )
    seats.forEach(({ button, text, row, ai, level, toggle }, i) => {
      const player = message.seats[i]
      const bot = message.ai?.[i]
      const name = `${player ? player.name || 'Player' : 'Open seat'}${i === message.slot ? ' (You)' : ''}`
      // The host can fill an empty seat with an AI, or change or remove one.
      ai.hidden = !message.hosting || Boolean(player && !bot)
      // An emptied seat offers the default again; a level picked for a seat
      // that is still empty stays picked.
      if (bot) level.value = bot
      else if (newRoom || row.dataset.ai) level.value = 'Medium'
      row.dataset.ai = bot ?? ''
      toggle.textContent = bot ? 'Remove' : 'Add AI'
      toggle.setAttribute(
        'aria-label',
        bot ? `Remove AI from ${seatName(i)}` : `Add AI to ${seatName(i)}`,
      )
      button.hidden = !message.hosting
      text.hidden = message.hosting
      button.replaceChildren()
      text.replaceChildren()
      seatLabel(message.hosting ? button : text, i, name, bot ?? '')
      row.dataset.occupied = String(Boolean(player))
    })
    swapHint.hidden = start.hidden = !message.hosting
    start.disabled = filled !== 4
  }

  function show(
    message = '',
    { hosting = false, roomCode = '', doubles = false } = {},
  ) {
    const focusBack =
      (doubles && roster.hidden) ||
      (hosting && (!lobby.open || !choices.hidden))
    title.textContent = doubles
      ? 'LAN Doubles'
      : hosting
        ? 'Host a LAN room'
        : 'LAN Multiplayer'
    lobby.classList.toggle('doubles-room', doubles)
    choices.hidden = hosting || doubles
    roster.hidden = !doubles
    invite.hidden = !roomCode
    status.textContent = message
    code.textContent = roomCode
    backButton.textContent = hosting
      ? 'Cancel hosting'
      : doubles
        ? 'Leave room'
        : 'Back'
    playerCount.disabled =
      format.disabled =
      host.disabled =
      join.disabled =
      codeInput.disabled =
        Boolean(socket || reconnectUntil)
    if (!lobby.open) lobby.showModal()
    if (focusBack) backButton.focus()
  }

  function reconnectStatus(message: string) {
    reconnecting = Boolean(message)
    hooks.reconnecting(message)
  }

  function lanUrl() {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${scheme}//${location.host}/pbc-lan`
  }

  function disconnect(leave = true) {
    window.clearTimeout(deadline)
    window.clearTimeout(retry)
    reconnectUntil = 0
    const previous = socket
    socket = undefined
    paired = false
    room = undefined
    selected = -1
    pendingName = draftName = undefined
    if (leave) {
      // The seat key lets the server release the seat even mid-reconnect,
      // before this connection was bound to the room again.
      if (seat) {
        const request = JSON.stringify({ type: 'leave', ...seat })
        if (previous?.readyState === WebSocket.OPEN) previous.send(request)
        else {
          const notice = new WebSocket(lanUrl())
          notice.onopen = () => {
            notice.send(request)
            notice.close()
          }
        }
      }
      saveSeat()
    }
    seat = undefined
    activeSeat = false
    reconnectStatus('')
    previous?.close()
  }

  function returnToLobby(message: string) {
    disconnect(false)
    saveSeat()
    hooks.lobby()
    show(message)
  }

  function resumeSeat() {
    if (!seat) return
    if (!reconnectUntil) reconnectUntil = performance.now() + 16000
    if (performance.now() >= reconnectUntil)
      return returnToLobby('Could not reconnect to your Doubles match.')
    reconnectStatus('Match paused · Reconnecting to your seat…')
    if (!paired) show('Reconnecting to your Doubles match…')
    connect({ type: 'resume', ...seat })
  }

  function connect(request: Request) {
    if (socket) return
    const connection = new WebSocket(lanUrl())
    socket = connection
    const hosting = request.type === 'host'
    const resuming = request.type === 'resume'
    if (!resuming) show(hosting ? 'Creating room…' : 'Connecting…', { hosting })
    deadline = window.setTimeout(
      () => {
        if (connection !== socket) return
        if (!resuming)
          return returnToLobby('Could not reach the LAN server. Try again.')
        socket = undefined
        connection.close()
        retry = window.setTimeout(resumeSeat, 250)
      },
      resuming ? Math.min(2000, reconnectUntil - performance.now()) : 5000,
    )
    connection.onopen = () => {
      if (connection === socket)
        connection.send(
          JSON.stringify(
            resuming ? request : { ...request, player: profile.player },
          ),
        )
    }
    connection.onmessage = ({ data }) => {
      if (connection !== socket) return
      heard = performance.now()
      const message = JSON.parse(data)
      window.clearTimeout(deadline)
      switch (message.type) {
        case 'seat':
          seat = { code: message.code, credential: message.credential }
          break
        case 'waiting':
          if (paired) hooks.lobby()
          paired = false
          show('Waiting for a second player. Share this code to invite them.', {
            hosting: true,
            roomCode: message.code,
          })
          break
        case 'ready':
          reconnectUntil = 0
          if (seat) {
            activeSeat = true
            saveSeat(seat)
          }
          // A transport retry keeps the existing court, camera and match HUD.
          if (paired && resuming) break
          if (room && document.activeElement === nameInput)
            draftName = nameInput.value
          pendingName = undefined
          paired = true
          lobby.close()
          hooks.ready(
            message.venue,
            message.side,
            message.format ?? 'practice',
            message.players,
            message.slot,
            message.hosting,
          )
          break
        case 'roster':
          showRoster(message)
          break
        case 'pose':
          if (paired) hooks.peer(message)
          break
        case 'frame':
          if (paired) {
            const active = message.frame.phase !== 'Result'
            if (seat && activeSeat !== active) {
              activeSeat = active
              saveSeat(active ? seat : undefined)
            }
            hooks.frame(message.frame)
          }
          break
        case 'reconnecting':
          reconnectStatus(
            message.waiting
              ? 'Match paused · Waiting for a player to reconnect…'
              : '',
          )
          break
        case 'replaced':
          // Another tab or device re-opened this seat with its key.
          returnToLobby('Your seat was opened in another tab or device.')
          break
        case 'rematch':
          if (paired && message.waiting) hooks.rematch()
          break
        case 'error':
          if (room && !paired) status.textContent = message.message
          else returnToLobby(message.message)
          break
        case 'ended':
          returnToLobby('Host left. Host or join another room.')
          break
      }
    }
    connection.onclose = ({ code }) => {
      if (connection !== socket) return
      if (activeSeat && [1000, 1001, 1005, 1006].includes(code)) {
        window.clearTimeout(deadline)
        socket = undefined
        if (reconnectUntil) retry = window.setTimeout(resumeSeat, 250)
        else resumeSeat()
        return
      }
      returnToLobby('LAN connection closed. Try again.')
    }
  }

  function back() {
    disconnect()
    lobby.close()
  }
  const menu = get('lan') as HTMLButtonElement
  menu.onclick = () => show()
  menu.disabled = false
  host.onclick = () =>
    connect({
      type: 'host',
      venue: hooks.venue(),
      format: format.value as LanFormat,
      ...(playerCount.value === 'doubles' ? { mode: 'doubles' } : {}),
    })
  get('lan-join-form').onsubmit = (e) => {
    e.preventDefault()
    connect({ type: 'join', code: codeInput.value.toUpperCase() })
  }
  backButton.onclick = back
  lobby.oncancel = (e) => {
    e.preventDefault()
    back()
  }
  if (seat) resumeSeat()
  // During a match the server sends frames 30 times a second, or a pause
  // notice every second while someone is away. If both stop, this side's link
  // is dead even if the browser has not noticed yet: re-open the seat.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') heard = performance.now()
  })
  window.setInterval(() => {
    const connection = socket
    if (
      !connection ||
      !paired ||
      !activeSeat ||
      reconnectUntil ||
      document.visibilityState === 'hidden' ||
      connection.readyState !== WebSocket.OPEN ||
      performance.now() - heard < 3000
    )
      return
    window.clearTimeout(deadline)
    socket = undefined
    connection.close()
    resumeSeat()
  }, 1000)

  function send(message: object, match = true, guests = false) {
    if (
      (match ? paired : room && !paired && (guests || room.hosting)) &&
      !reconnecting &&
      socket?.readyState === WebSocket.OPEN &&
      socket.bufferedAmount < 4096
    ) {
      socket.send(JSON.stringify(message))
      return true
    }
    return false
  }
  return {
    disconnect,
    send: (pose: Pose) => send({ type: 'pose', ...pose }),
    input: (x: number, z: number) =>
      send({ type: 'input', x: unit(x), z: unit(z) }),
    hit: (
      shot: Shot | null,
      x: number,
      z: number,
      aim: { x: number; z: number } | null = null,
    ) =>
      send({
        type: 'hit',
        shot,
        x: unit(x),
        z: unit(z),
        ...(aim ? { aim: { x: aim.x, z: aim.z } } : {}),
      }),
    replay: () => send({ type: 'rematch' }),
    toLobby: () => send({ type: 'lobby' }),
  }
}
