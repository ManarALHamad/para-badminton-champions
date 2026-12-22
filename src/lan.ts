import { profile } from './local'
import type { Player } from './profile'
import {
  seatName,
  type DoublesSlot,
  type LanFormat,
  type MatchFrame,
} from './matchFrame'
import type { Shot } from './flight'

type Pose = { x: number; z: number; swing?: boolean }
export type LanSide = 'blue' | 'red'
export type LanPlayers = [Player, Player] | [Player, Player, Player, Player]

type Roster = {
  code: string
  hosting: boolean
  slot: number
  seats: (Player | null)[]
  message?: string
}

type Hooks = {
  venue: () => number
  ready: (
    venue: number,
    side: LanSide,
    format: LanFormat,
    players: LanPlayers,
    slot?: DoublesSlot,
  ) => void
  lobby: () => void
  peer: (pose: Pose) => void
  frame: (frame: MatchFrame) => void
  rematch: () => void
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
  let paired = false
  let room: Roster | undefined
  let selected = -1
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
    row.append(button, text)
    list.append(row)
    return { button, text, row }
  })
  start.onclick = () => send({ type: 'start' }, false)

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
    if (paired) hooks.lobby()
    paired = false
    room = message
    selected = -1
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
    seats.forEach(({ button, text, row }, i) => {
      const player = message.seats[i]
      const identity = `${seatName(i)} · ${player ? player.name || player.country : 'Open seat'}${i === message.slot ? ' (You)' : ''}`
      button.hidden = !message.hosting
      text.hidden = message.hosting
      button.textContent = message.hosting ? identity : ''
      text.textContent = message.hosting ? '' : identity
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
        Boolean(socket)
    if (!lobby.open) lobby.showModal()
    if (focusBack) backButton.focus()
  }

  function disconnect() {
    window.clearTimeout(deadline)
    const previous = socket
    socket = undefined
    paired = false
    room = undefined
    selected = -1
    previous?.close()
  }

  function returnToLobby(message: string) {
    disconnect()
    hooks.lobby()
    show(message)
  }

  function connect(
    request:
      | { type: 'host'; venue: number; format: LanFormat; mode?: 'doubles' }
      | { type: 'join'; code: string },
  ) {
    if (socket) return
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const connection = new WebSocket(`${scheme}//${location.host}/pbc-lan`)
    socket = connection
    const hosting = request.type === 'host'
    show(hosting ? 'Creating room…' : 'Connecting…', { hosting })
    deadline = window.setTimeout(() => {
      if (connection === socket)
        returnToLobby('Could not reach the LAN server. Try again.')
    }, 5000)
    connection.onopen = () => {
      if (connection === socket)
        connection.send(JSON.stringify({ ...request, player: profile.player }))
    }
    connection.onmessage = ({ data }) => {
      if (connection !== socket) return
      const message = JSON.parse(data)
      window.clearTimeout(deadline)
      switch (message.type) {
        case 'waiting':
          if (paired) hooks.lobby()
          paired = false
          show('Waiting for a second player. Share this code to invite them.', {
            hosting: true,
            roomCode: message.code,
          })
          break
        case 'ready':
          paired = true
          lobby.close()
          hooks.ready(
            message.venue,
            message.side,
            message.format ?? 'practice',
            message.players,
            message.slot,
          )
          break
        case 'roster':
          showRoster(message)
          break
        case 'pose':
          if (paired) hooks.peer(message)
          break
        case 'frame':
          if (paired) hooks.frame(message.frame)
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
    connection.onclose = () => {
      if (connection === socket)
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

  function send(message: object, match = true) {
    if (
      (match ? paired : room?.hosting && !paired) &&
      socket?.readyState === WebSocket.OPEN &&
      socket.bufferedAmount < 4096
    )
      socket.send(JSON.stringify(message))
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
  }
}
