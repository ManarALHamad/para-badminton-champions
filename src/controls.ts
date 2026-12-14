export function bindControls(
  active: () => boolean,
  pause: () => void,
  swing: () => void,
) {
  const keys = new Set<string>(),
    pointers = new Map<number, string>()
  function clear() {
    keys.clear()
    pointers.clear()
  }
  function pressed(key: string) {
    if (keys.has(key)) return 1
    for (const direction of pointers.values()) if (direction === key) return 1
    return 0
  }
  const aliases: Record<string, string> = {
    KeyA: 'ArrowLeft',
    KeyD: 'ArrowRight',
    KeyW: 'ArrowUp',
    KeyS: 'ArrowDown',
  }
  window.addEventListener('keydown', (e) => {
    if (!active() || e.altKey || e.ctrlKey || e.metaKey) return
    const key = aliases[e.code] ?? e.code
    if (key.startsWith('Arrow')) {
      keys.add(key)
      e.preventDefault()
    }
    if (key === 'Space') {
      e.preventDefault()
      if (!e.repeat) swing()
    }
    if (key === 'KeyP' || key === 'Escape') {
      e.preventDefault()
      if (!e.repeat) pause()
    }
  })
  window.addEventListener('keyup', (e) =>
    keys.delete(aliases[e.code] ?? e.code),
  )
  window.addEventListener('blur', pause)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
  document.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((b) => {
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, b.dataset.key!)
    }
    b.onlostpointercapture =
      b.onpointerup =
      b.onpointercancel =
        (e) => pointers.delete(e.pointerId)
    b.oncontextmenu = (e) => e.preventDefault()
  })
  return { pressed, clear }
}
