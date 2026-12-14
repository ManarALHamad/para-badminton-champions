import { shots, type Shot } from './flight'

export const bindings = {
  Forward: 'KeyW',
  Back: 'KeyS',
  Left: 'KeyA',
  Right: 'KeyD',
  Hit: 'Space',
  Smash: 'Digit1',
  Clear: 'Digit2',
  Drop: 'Digit3',
  Drive: 'Digit4',
  Defense: 'Digit5',
  Pause: 'KeyP',
}
type Action = keyof typeof bindings
const aliases: Partial<Record<Action, string>> = {
  Forward: 'ArrowUp',
  Back: 'ArrowDown',
  Left: 'ArrowLeft',
  Right: 'ArrowRight',
  Pause: 'Escape',
}
export function keyLabel(key: string) {
  return key.replace(/^Key|^Digit/, '')
}
export function configureKeys(root: HTMLElement) {
  const actions = Object.keys(bindings) as Action[]
  const buttons = new Map<Action, HTMLButtonElement>()
  const refresh = () =>
    buttons.forEach((button, name) => {
      button.textContent = keyLabel(bindings[name])
      button.setAttribute('aria-label', name + ' · ' + button.textContent)
    })
  for (const action of actions) {
    const label = document.createElement('label'),
      button = document.createElement('button')
    label.textContent = action
    label.append(button)
    root.append(label)
    buttons.set(action, button)
    try {
      bindings[action] =
        localStorage.getItem('pbc.bind.' + action) || bindings[action]
    } catch {}
    button.onclick = () => {
      refresh()
      button.textContent = 'Press key'
      button.setAttribute('aria-label', action + ' · Press key')
      button.onkeydown = (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (e.code === 'Escape') {
          button.blur()
          return
        }
        if (!/^(Key[A-Z]|Digit[0-9]|Space|Numpad[0-9])$/.test(e.code)) {
          button.textContent = 'Use A–Z, 0–9 or Space'
          return
        }
        const used = actions.find((a) => bindings[a] === e.code)
        if (used) bindings[used] = bindings[action]
        bindings[action] = e.code
        try {
          for (const a of actions)
            localStorage.setItem('pbc.bind.' + a, bindings[a])
        } catch {}
        button.blur()
        refresh()
      }
    }
    button.onblur = () => {
      button.onkeydown = null
      refresh()
    }
  }
  refresh()
}
export function bindControls(
  active: () => boolean,
  pause: () => void,
  hit: (shot: Shot | null) => void,
) {
  const held = new Set<string>(),
    touches = new Map<number, string>()
  const state = { x: 0, z: 0 }
  let buttons = 0
  function clear() {
    held.clear()
    touches.clear()
    state.x = state.z = 0
  }
  function down(a: Action) {
    if (held.has(bindings[a]) || held.has(aliases[a]!)) return 1
    for (const dir of touches.values()) if (dir === aliases[a]) return 1
    return 0
  }
  let gamepads = true
  function read() {
    let pad: Gamepad | null | undefined
    if (gamepads) {
      try {
        pad = navigator.getGamepads?.()?.find((p) => p?.connected)
      } catch {
        gamepads = false
      }
    }
    let next = 0
    if (pad)
      for (let i = 0; i < Math.min(16, pad.buttons.length); i++)
        if (pad.buttons[i].pressed) next |= 1 << i
    const pressed = next & ~buttons
    buttons = next
    const axis = (i: number) =>
      Math.abs(pad?.axes[i] ?? 0) > 0.18 ? pad!.axes[i] : 0
    state.x =
      down('Right') -
      down('Left') +
      axis(0) +
      ((next >> 15) & 1) -
      ((next >> 14) & 1)
    state.z =
      down('Back') -
      down('Forward') +
      axis(1) +
      ((next >> 13) & 1) -
      ((next >> 12) & 1)
    if (pressed & 512) pause()
    else if (pressed & 1) hit(null)
    else for (let i = 1; i <= 5; i++) if (pressed & (1 << i)) hit(shots[i])
    return state
  }
  window.addEventListener('keydown', (e) => {
    if (!active() || e.altKey || e.ctrlKey || e.metaKey) return
    if (
      !Object.values(bindings).includes(e.code) &&
      !Object.values(aliases).includes(e.code)
    )
      return
    e.preventDefault()
    if (e.repeat) return
    held.add(e.code)
    if (down('Pause')) pause()
    else if (e.code === bindings.Hit) hit(null)
    else
      for (const shot of shots)
        if (shot !== 'Serve' && bindings[shot] === e.code) hit(shot)
  })
  window.addEventListener('keyup', (e) => held.delete(e.code))
  window.addEventListener('blur', pause)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
  document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((b) => {
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId)
      touches.set(e.pointerId, b.dataset.key!)
    }
    b.onlostpointercapture =
      b.onpointerup =
      b.onpointercancel =
        (e) => touches.delete(e.pointerId)
    b.oncontextmenu = (e) => e.preventDefault()
  })
  return { read, clear, state }
}
