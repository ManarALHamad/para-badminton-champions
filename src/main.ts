import { bindControls } from './controls'
import './style.css'
import {
  createIcons,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Play,
  ChevronRight,
  ChevronLeft,
  Trophy,
  Target,
  Settings,
  Keyboard,
  MapPin,
  Pause,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  ArrowLeft,
} from 'lucide'
import { cue } from './audio'

const el = (id: string) => document.getElementById(id)!
const input = (id: string) => el(id) as HTMLInputElement
const dialog = (id: string) => el(id) as HTMLDialogElement
const icons = {
  AudioOn: Volume2,
  AudioOff: VolumeX,
  Expand: Maximize,
  Shrink: Minimize,
  Play,
  Next: ChevronRight,
  Back: ChevronLeft,
  Cup: Trophy,
  Target,
  Settings,
  Keys: Keyboard,
  Pin: MapPin,
  Pause,
  Up: ArrowUp,
  Down: ArrowDown,
  Left: ArrowLeft,
  Right: ArrowRight,
}
function icon(id: string, name: string, label: string) {
  el(id).innerHTML = '<i data-icon="' + name + '"></i>'
  el(id).setAttribute('aria-label', label)
  el(id).title = label
  createIcons({ icons, nameAttr: 'data-icon', root: el(id) })
}
const get = (key: string) => {
  try {
    return localStorage.getItem('pbc.' + key)
  } catch {
    return null
  }
}
const reduced = input('reduced'),
  simple = input('simple'),
  speed = input('speed'),
  sound = input('sound')
reduced.checked =
  get('reduced') === null
    ? matchMedia('(prefers-reduced-motion:reduce)').matches
    : get('reduced') === 'true'
simple.checked = get('simple') === 'true'
sound.checked = get('sound') !== 'false'
speed.value = get('speed') ?? '1'
function settings() {
  for (const option of [reduced, simple, speed, sound]) {
    try {
      localStorage.setItem(
        'pbc.' + option.id,
        option === speed ? speed.value : String(option.checked),
      )
    } catch {
      /* Private session */
    }
  }
  icon(
    'audio',
    sound.checked ? 'audio-on' : 'audio-off',
    sound.checked ? 'Mute sound' : 'Enable sound',
  )
}
el('preferences').onchange = settings
el('audio').onclick = () => {
  sound.checked = !sound.checked
  settings()
}
el('settings').onclick = el('options').onclick = () =>
  dialog('preferences').showModal()
el('help').onclick = () => dialog('controls').showModal()
el('full').hidden = !document.fullscreenEnabled
el('full').onclick = () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen()
document.onfullscreenchange = () =>
  icon(
    'full',
    document.fullscreenElement ? 'shrink' : 'expand',
    document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen',
  )
createIcons({ icons, nameAttr: 'data-icon' })
icon(
  'audio',
  sound.checked ? 'audio-on' : 'audio-off',
  sound.checked ? 'Mute sound' : 'Enable sound',
)

async function boot() {
  const [{ createView, venues }, { movement, targets }] = await Promise.all([
    import('./view'),
    import('./movement'),
  ])
  const view = createView(el('court') as HTMLCanvasElement)
  const physics = await movement()
  const beep = cue()
  const playSound = (rate = 1) => {
    if (sound.checked) beep(rate)
  }
  let playing = false,
    training = false,
    stage = 0,
    last = 0,
    request = 0,
    venue = 0
  const { pressed, clear } = bindControls(() => playing, pause, swing)
  function target() {
    if (training) view.target(targets[stage % targets.length])
    el('mode').textContent = training
      ? 'Training · Rings reached ' + stage
      : 'Free play'
  }
  function tick(now: number) {
    if (!playing) return
    const dt = Math.min(0.08, (now - last) / 1000) * Number(speed.value)
    last = now
    const [x, z] = targets[stage % targets.length]
    const pos = physics.step(
      dt,
      pressed('ArrowRight') - pressed('ArrowLeft'),
      simple.checked ? 0 : pressed('ArrowDown') - pressed('ArrowUp'),
      simple.checked ? (training ? z : 4.6) : undefined,
    )
    if (training && Math.hypot(pos.x - x, pos.z - z) < 0.53) {
      stage++
      target()
      playSound(1.6)
    }
    view.update(dt, pos.x, pos.z)
    request = requestAnimationFrame(tick)
  }
  function resume() {
    dialog('paused').close()
    el('pause').focus({ preventScroll: true })
    el('hint').textContent =
      (simple.checked ? 'A / D or left / right' : 'WASD or arrows') +
      ' to move   ·   Space to swing   ·   Esc to pause'
    el('pad').classList.toggle('simple', simple.checked)
    view.setFixed(reduced.checked)
    playing = true
    last = performance.now()
    request = requestAnimationFrame(tick)
  }
  function start(drill: boolean) {
    training = drill
    stage = 0
    el('game').hidden = false
    el('home').hidden = true
    physics.reset()
    view.reset(false, reduced.checked)
    target()
    resume()
  }
  function pause() {
    if (!playing) return
    playing = false
    clear()
    cancelAnimationFrame(request)
    dialog('paused').showModal()
  }
  function home() {
    dialog('paused').close()
    el('home').hidden = false
    el('game').hidden = true
    view.reset(true, reduced.checked)
  }
  function swing() {
    if (playing) {
      view.hit()
      playSound(0.61)
    }
  }
  function cycle(step: number) {
    venue = (venue + step + venues.length) % venues.length
    el('location').textContent = venues[venue][0]
    view.venue(venue)
  }
  el('next').onclick = () => cycle(1)
  el('prev').onclick = () => cycle(-1)
  el('play').onclick = () => start(false)
  el('training').onclick = () => start(true)
  el('pause').onclick = pause
  el('resume').onclick = resume
  dialog('paused').oncancel = (e) => {
    e.preventDefault()
    resume()
  }
  el('restart').onclick = () => start(training)
  el('exit').onclick = home
  el('swing').onclick = swing
  document.addEventListener('click', (e) => {
    if ((e.target as Element).closest('button:not(#swing)')) playSound()
  })
  home()
  el('loading').hidden = true
}
boot().catch((error) => {
  console.error(error)
  el('loading').textContent =
    'Court could not load. Check WebGL 2 support and reload.'
})
