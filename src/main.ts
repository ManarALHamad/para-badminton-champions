import { profile, storeProfile } from './local'
import { opponent } from './profile'
import { setupStudio } from './studio'
import { bindControls, onPress } from './controls'
import './style.css'
import {
  createIcons,
  Volume2,
  UserRound,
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
import { bindLan, type LanPlayers, type LanSide } from './lan'
import {
  doublesOrder,
  perspective,
  type DoublesSlot,
  type MatchFrame,
} from './matchFrame'
const sound = input('sound'),
  speed = input('speed')
const { save, aid, visual } = preferences()
const icons = {
  User: UserRound,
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
  const [{ createView, venues }, { movement }, { Match: Game }] =
    await Promise.all([
      import('./view'),
      import('./movement'),
      import('./match'),
    ])
  const view = createView(el('court') as HTMLCanvasElement)
  const rig = await movement(),
    desk = soundDesk()
  let playing = false,
    session: 'match' | 'training' | 'free' | 'lan' = 'free',
    last = 0,
    request = 0,
    venue = 0,
    match: Match | null = null,
    lanSide: LanSide | null = null,
    lanSlot: DoublesSlot | undefined,
    lanMatch = false,
    networkFrame: MatchFrame | null = null,
    networkHud = false,
    lastPoseSent = 0
  const controls = bindControls(
    () => playing,
    pause,
    hit,
    () => {
      if (lanSide) controls.clear()
      else pause()
    },
  )
  const hud = matchHud(hit)
  let celebration = 0
  let players: LanPlayers = [profile.player, opponent(profile.player.sport)]
  const showProfile = setupStudio(() => home())
  const reconnectBanner = el('lan-reconnect')
  const lan = bindLan({
    venue: () => venue,
    ready: (arena, side, format, roster, slot, hosting) => {
      players = roster
      lanSide = side
      lanSlot = roster.length === 4 ? slot : undefined
      lanMatch = format !== 'practice'
      view.venue(arena, false)
      start('lan')
      // After a doubles match the host can reopen the roster.
      el('lan-lobby').hidden = !(hosting && lanSlot !== undefined)
    },
    lobby: () => {
      if (lanSide) dialog('preferences').close()
      home()
    },
    peer: ({ x, z, swing }) => view.peer(-x, -z, Boolean(swing)),
    frame: (frame) => {
      if (!lanMatch) return
      const restarting =
        networkFrame?.phase === 'Result' && frame.phase === 'Countdown'
      networkFrame = perspective(frame, lanSide === 'red' ? 1 : 0, lanSlot)
      // A background tab can have throttled animation frames. Keep shared
      // score, shot calls and server changes in sync with the room clock.
      if (!networkHud) {
        el('game').classList.toggle(
          'free',
          Boolean(networkFrame.free || networkFrame.doubles),
        )
        hud.setup(networkFrame, lanSide, players, lanSlot)
        hud.refresh()
        el('retry').hidden = true
        networkHud = true
      }
      hud.update(networkFrame)
      if (restarting) {
        dialog('results').close()
        el('lan-rematch-status').hidden = true
        ;(el('again') as HTMLButtonElement).disabled = false
        resume()
      }
    },
    reconnecting: (message) => {
      if (message) controls.clear()
      reconnectBanner.textContent = message
      reconnectBanner.hidden = !message
    },
    renamed: showProfile,
    rematch: () => {
      el('lan-rematch-status').hidden = false
      el('lan-rematch-status').textContent =
        lanSlot === undefined
          ? 'Waiting for the other player…'
          : 'Waiting for the other players…'
    },
  })
  function play(name: Effect | 'click') {
    if (sound.checked && (name !== 'incoming' || input('cues').checked))
      desk.play(name)
  }
  function settings() {
    save()
    storeProfile()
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
    el('mode').textContent = lanSide
      ? `LAN · You are ${lanSide === 'red' ? 'Red' : 'Blue'}`
      : 'Free play'
  }
  function tick(now: number) {
    if (!playing) return
    const frameMs = now - last
    view.framePace(frameMs)
    const dt =
      Math.min(0.15, Math.max(0, frameMs / 1000)) *
      (lanSide ? 1 : Number(speed.value))
    last = now
    const { x, z } = controls.read()
    if (!playing) return
    if (lanMatch) {
      if (now - lastPoseSent >= 33) {
        lastPoseSent = now
        lan.input(x, z)
      }
      if (networkFrame) {
        view.draw(networkFrame, visual, dt)
        if (
          networkFrame.phase === 'Result' &&
          (visual.reduced || (celebration += frameMs) > 1000)
        ) {
          stop()
          hud.result(networkFrame)
          return
        }
      }
    } else if (match) {
      match.step(dt, x, z, aid)
      view.draw(match, visual, dt, true)
      hud.update(match)
      if (
        match.phase === 'Result' &&
        (visual.reduced || (celebration += frameMs) > 1000)
      ) {
        stop()
        hud.result(match)
        return
      }
    } else {
      const pos = rig.step(
        dt,
        x,
        aid.simple ? 0 : z,
        aid.simple ? 4.6 : undefined,
      )
      view.update(dt, pos)
      if (lanSide && now - lastPoseSent >= 50) {
        lastPoseSent = now
        lan.send({ x: pos.x, z: pos.z })
      }
    }
    desk.loops(
      input('music').checked,
      sound.checked &&
        !lanMatch &&
        (!match || match.phase === 'Rally') &&
        Math.abs(rig.chairs[0].speed) > 0.35,
    )
    request = requestAnimationFrame(tick)
  }
  function resume() {
    dialog('paused').close()
    el('pause').focus({ preventScroll: true })
    const simple = aid.simple && lanSlot === undefined
    el('hint').textContent =
      (simple ? 'Left / right' : 'Arrow keys') +
      ' to move   ·   Swing to practice   ·   Esc to pause'
    el('pad').classList.toggle('simple', simple)
    hud.refresh()
    view.setFixed(visual.reduced)
    celebration = 0
    playing = true
    last = performance.now()
    request = requestAnimationFrame(tick)
  }
  function start(mode: 'match' | 'training' | 'free' | 'lan') {
    stop()
    dialog('setup').close()
    dialog('training-setup').close()
    dialog('lan-room').close()
    dialog('results').close()
    if (mode !== 'lan') {
      el('lan-lobby').hidden = true
      lanSide = null
      lanSlot = undefined
      lanMatch = false
    }
    el('game').classList.remove('free')
    networkFrame = null
    networkHud = false
    el('lan-rematch-status').hidden = true
    ;(el('again') as HTMLButtonElement).disabled = false
    lastPoseSent = 0
    session = mode
    el('restart').hidden = mode === 'lan'
    el('game').hidden = false
    el('home').hidden = true
    if (!lanSide) players = [profile.player, opponent(profile.player.sport)]
    if (lanSlot === undefined) view.roster(players[0], players[1])
    else {
      const order = doublesOrder(lanSlot)
      const [local, rival, partner, other] = order.map((i) => players[i])
      view.roster(local, rival, { partner, other, order })
    }
    rig.reset(false, 0, profile.player.sport)
    match =
      mode === 'match' || mode === 'training'
        ? new Game(
            rig,
            (mode === 'training'
              ? input('training-level').value
              : input('difficulty').value) as Difficulty,
            mode === 'training' || input('format').value === 'quick',
            play,
            Math.random,
            false,
            mode === 'training',
            profile.player.sport,
          )
        : null
    if (mode === 'training') match?.practice()
    view.reset(false, visual.reduced, lanSide, lanMatch || !!match)
    hud.setup(match, null, players)
    el('game').classList.toggle('free', mode === 'training')
    hud.refresh()
    if (match) view.draw(match, visual, 0, true)
    else target()
    resume()
  }
  function stop() {
    playing = false
    view.setAim(null)
    controls.clear()
    cancelAnimationFrame(request)
    desk.loops(false, false)
  }
  function pause() {
    if (!playing) return
    if (lanMatch) lan.input(0, 0)
    stop()
    dialog('paused').showModal()
  }
  function home() {
    stop()
    dialog('paused').close()
    dialog('results').close()
    match = null
    lanSide = null
    lanSlot = undefined
    lanMatch = false
    networkFrame = null
    el('home').hidden = false
    el('game').hidden = true
    view.roster(profile.player, opponent(profile.player.sport))
    view.venue(venue)
    view.reset(true, visual.reduced)
  }
  // Mouse aim: the court spot under the pointer on the rival's half, or null
  // (touch, pad, or a pointer over your own half) to use stick/auto aim.
  let pointer: { x: number; y: number } | null = null
  function aimSpot() {
    if (
      !pointer ||
      !input('mouseaim').checked ||
      !el('game').classList.contains('match')
    )
      return null
    const p = view.aim(pointer.x, pointer.y)
    if (!p || p.z > -1) return null
    return {
      x: Math.max(-2.5, Math.min(2.5, p.x)),
      z: Math.max(-6.3, Math.min(-2.05, p.z)),
    }
  }
  function hit(shot: Shot | null) {
    if (!playing || !reconnectBanner.hidden) return
    if (lanSlot !== undefined && shot !== null && shot !== 'Smash') return
    const aim = aimSpot()
    if (lanMatch) {
      const { x, z } = controls.state
      view.swingNow()
      lan.hit(shot, x, z, aim)
      return
    }
    if (match) view.swingNow()
    if (match)
      match.press(
        shot,
        aid,
        controls.state.x,
        aid.simple || aid.single ? 0 : controls.state.z,
        aim,
      )
    else {
      view.hit()
      if (lanSide) {
        const { x, z } = rig.chairs[0]
        lan.send({ x, z, swing: true })
      }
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
  el('training').onclick = () => dialog('training-setup').showModal()
  el('start-training').onclick = () => start('training')
  el('free').onclick = () => start('free')
  el('start').onclick = () => start('match')
  el('retry').onclick = () =>
    start(session === 'training' ? 'training' : 'match')
  el('again').onclick = () => {
    if (!lanMatch) return start('match')
    lan.replay()
    ;(el('again') as HTMLButtonElement).disabled = true
  }
  el('lan-lobby').onclick = () => lan.toLobby()
  el('pause').onclick = pause
  el('resume').onclick = resume
  dialog('paused').oncancel = (e) => {
    e.preventDefault()
    resume()
  }
  dialog('results').oncancel = (e) => {
    e.preventDefault()
    lan.disconnect()
    home()
  }
  el('restart').onclick = () =>
    start(session === 'training' ? 'training' : match ? 'match' : 'free')
  el('exit').onclick = el('menu').onclick = () => {
    lan.disconnect()
    home()
  }
  onPress(el('swing'), () => hit(null))
  onPress(el('heavy'), () => hit('Smash'))
  // Free-roam LAN rooms: left click is a light hit, right click a heavy hit.
  const freeMouse = () =>
    playing && el('game').classList.contains('free') && !el('game').hidden
  const track = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    pointer = { x: e.clientX, y: e.clientY }
    const over = (e.target as Element).closest?.(
      'button, dialog, a, input, select, label',
    )
    view.setAim(playing && !over ? aimSpot() : null)
  }
  window.addEventListener('pointermove', track)
  window.addEventListener('pointerdown', track, true)
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || !freeMouse()) return
    if (
      (e.target as Element).closest('button, dialog, a, input, select, label')
    )
      return
    if (e.button === 0) hit(null)
    else if (e.button === 2) hit('Smash')
  })
  window.addEventListener('contextmenu', (e) => {
    if (freeMouse()) e.preventDefault()
  })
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
      lan.disconnect(false)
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
