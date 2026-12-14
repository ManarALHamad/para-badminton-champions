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
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  ArrowLeft,
} from 'lucide'
import { soundDesk } from './audio'
import { el, input, dialog, preferences, matchHud } from './interface'
import type { Match, Effect } from './match'
import type { Difficulty } from './opponent'
import type { Shot } from './flight'
const sound = input('sound'),
  speed = input('speed')
const { save, aid, visual } = preferences()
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
  Retry: RotateCcw,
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
  const [{ createView, venues }, { movement, targets }, { Match: Game }] =
    await Promise.all([
      import('./view'),
      import('./movement'),
      import('./match'),
    ])
  const view = createView(el('court') as HTMLCanvasElement)
  const rig = await movement(),
    desk = soundDesk()
  let playing = false,
    training = false,
    stage = 0,
    last = 0,
    request = 0,
    venue = 0,
    match: Match | null = null
  const controls = bindControls(() => playing, pause, hit)
  const hud = matchHud(hit)
  function play(name: Effect | 'click') {
    if (sound.checked && (name !== 'incoming' || input('cues').checked))
      desk.play(name)
  }
  function settings() {
    save()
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
  function target() {
    if (training) view.target(targets[stage % targets.length])
    el('mode').textContent = training
      ? 'Training · Rings reached ' + stage
      : 'Free play'
  }
  function tick(now: number) {
    if (!playing) return
    const dt =
      Math.min(0.15, Math.max(0, (now - last) / 1000)) * Number(speed.value)
    last = now
    const { x, z } = controls.read()
    if (!playing) return
    if (match) {
      match.step(dt, x, z, aid)
      view.draw(match, visual, dt)
      hud.update(match)
      if (match.phase === 'Result') {
        stop()
        hud.result(match)
        return
      }
    } else {
      const [tx, tz] = targets[stage % targets.length]
      const pos = rig.step(
        dt,
        x,
        aid.simple ? 0 : z,
        aid.simple ? (training ? tz : 4.6) : undefined,
      )
      if (training && Math.hypot(pos.x - tx, pos.z - tz) < 0.53) {
        stage++
        target()
        play('point')
      }
      view.update(dt, pos)
    }
    desk.loops(
      input('music').checked,
      sound.checked &&
        (!match || match.phase === 'Rally') &&
        Math.abs(rig.chairs[0].speed) > 0.35,
    )
    request = requestAnimationFrame(tick)
  }
  function resume() {
    dialog('paused').close()
    el('pause').focus({ preventScroll: true })
    el('hint').textContent =
      (aid.simple ? 'Left / right' : 'Arrow keys') +
      ' to move   ·   Swing to practice   ·   Esc to pause'
    el('pad').classList.toggle('simple', aid.simple)
    hud.refresh()
    view.setFixed(visual.reduced)
    playing = true
    last = performance.now()
    request = requestAnimationFrame(tick)
  }
  function start(mode: 'match' | 'training' | 'free') {
    stop()
    dialog('setup').close()
    dialog('results').close()
    training = mode === 'training'
    stage = 0
    el('game').hidden = false
    el('home').hidden = true
    rig.reset()
    match =
      mode === 'match'
        ? new Game(
            rig,
            input('difficulty').value as Difficulty,
            input('format').value === 'quick',
            play,
          )
        : null
    view.reset(false, visual.reduced)
    hud.setup(match)
    if (match) view.draw(match, visual, 0)
    else target()
    resume()
  }
  function stop() {
    playing = false
    controls.clear()
    cancelAnimationFrame(request)
    desk.loops(false, false)
  }
  function pause() {
    if (!playing) return
    stop()
    dialog('paused').showModal()
  }
  function home() {
    stop()
    dialog('paused').close()
    dialog('results').close()
    match = null
    el('home').hidden = false
    el('game').hidden = true
    view.reset(true, visual.reduced)
  }
  function hit(shot: Shot | null) {
    if (!playing) return
    if (match)
      match.press(
        shot,
        aid,
        controls.state.x,
        aid.simple || aid.single ? 0 : controls.state.z,
      )
    else {
      view.hit()
      play('Drive')
    }
  }
  function cycle(step: number) {
    venue = (venue + step + venues.length) % venues.length
    el('location').textContent = venues[venue][0]
    view.venue(venue)
  }
  el('next').onclick = () => cycle(1)
  el('prev').onclick = () => cycle(-1)
  el('play').onclick = () => dialog('setup').showModal()
  el('training').onclick = () => start('training')
  el('free').onclick = () => start('free')
  el('start').onclick =
    el('again').onclick =
    el('retry').onclick =
      () => start('match')
  el('pause').onclick = pause
  el('resume').onclick = resume
  dialog('paused').oncancel = (e) => {
    e.preventDefault()
    resume()
  }
  dialog('results').oncancel = (e) => {
    e.preventDefault()
    home()
  }
  el('restart').onclick = () =>
    start(match ? 'match' : training ? 'training' : 'free')
  el('exit').onclick = el('menu').onclick = home
  el('swing').onclick = () => hit(null)
  document.addEventListener('click', (e) => {
    if (
      (e.target as Element).closest(
        'button:not(#swing):not([data-shot]):not([data-key])',
      )
    )
      play('click')
  })
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) {
      stop()
      view.dispose()
      rig.dispose()
      desk.dispose()
    }
  })
  home()
  el('loading').hidden = true
}
boot().catch((error) => {
  console.error(error)
  el('loading').textContent =
    'Court could not load. Check WebGL 2 support and reload.'
})
