import { profile } from './local'
import type { Player } from './profile'
import type { LanFormat, MatchFrame } from './matchFrame'
import type { Shot } from './flight'

type Pose = { x: number; z: number; swing?: boolean }
export type LanSide = 'blue' | 'red'

type Hooks = {
  venue: () => number
  ready: (
    venue: number,
    side: LanSide,
    format: LanFormat,
    players: [Player, Player],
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
  const join = get('lan-join') as HTMLButtonElement
  const codeInput = get('lan-input') as HTMLInputElement
  const title = get('lan-title')
  const choices = get('lan-choices')
  const invite = get('lan-invite')
  const backButton = get('lan-back')
  const code = get('lan-code')
  const status = get('lan-status')
  let socket: WebSocket | undefined
  let deadline: number | undefined
  let paired = false

  function show(message = '', { hosting = false, roomCode = '' } = {}) {
    const enteringHostView = hosting && (!lobby.open || !choices.hidden)
    title.textContent = hosting ? 'Host a LAN room' : 'LAN Multiplayer'
    choices.hidden = hosting
    invite.hidden = !roomCode
    status.textContent = message
    code.textContent = roomCode
    backButton.textContent = hosting ? 'Cancel hosting' : 'Back'
    format.disabled =
      host.disabled =
      join.disabled =
      codeInput.disabled =
        Boolean(socket)
    if (!lobby.open) lobby.showModal()
    if (enteringHostView) backButton.focus()
  }

  function disconnect() {
    window.clearTimeout(deadline)
    const previous = socket
    socket = undefined
    paired = false
    previous?.close()
  }

  function returnToLobby(message: string) {
    disconnect()
    hooks.lobby()
    show(message)
  }

  function connect(
    request:
      | { type: 'host'; venue: number; format: LanFormat }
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
          )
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
          returnToLobby(message.message)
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

  function send(message: object) {
    if (
      paired &&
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
