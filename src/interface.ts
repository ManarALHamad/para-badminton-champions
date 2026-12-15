import { bindings, keyLabel, configureKeys, onPress } from './controls'
import { shots, type Shot } from './flight'
import type { MatchFrame } from './matchFrame'
import type { LanSide } from './lan'
export const el = (id: string) => document.getElementById(id)!
export const input = (id: string) => el(id) as HTMLInputElement
export const dialog = (id: string) => el(id) as HTMLDialogElement
function label(id: string, text: string) {
  const node = el(id)
  if (node.textContent !== text) node.textContent = text
}
export function preferences() {
  configureKeys(el('bindings'))
  const options = document.querySelectorAll<HTMLInputElement>(
    '#preferences input,#preferences select,#setup select',
  )
  input('reduced').checked = matchMedia(
    '(prefers-reduced-motion:reduce)',
  ).matches
  for (const option of options) {
    try {
      const saved = localStorage.getItem('pbc.' + option.id)
      if (saved === null) continue
      if (option.type === 'checkbox') option.checked = saved === 'true'
      else {
        const before = option.value
        option.value = saved
        if (!option.value) option.value = before
      }
    } catch {}
  }
  const aid = { automatic: false, simple: false, single: false, window: 1 }
  const visual = {
    contrast: false,
    landing: true,
    trail: true,
    dynamic: false,
    reduced: false,
  }
  function save() {
    for (const option of options) {
      try {
        localStorage.setItem(
          'pbc.' + option.id,
          option.type === 'checkbox' ? String(option.checked) : option.value,
        )
      } catch {}
    }
    sync()
  }
  function sync() {
    aid.automatic = input('auto').checked
    aid.simple = input('simple').checked
    aid.single = input('single').checked
    aid.window = Number(input('window').value)
    for (const k of Object.keys(visual) as (keyof typeof visual)[])
      visual[k] = input(k).checked
    document.body.classList.toggle('contrast', visual.contrast)
    input('guided').checked = aid.automatic || aid.single
    input('guided').disabled = aid.single
  }
  sync()
  input('guided').onchange = () => {
    input('auto').checked = input('guided').checked
    save()
  }
  el('setup').onchange = save
  return { save, aid, visual }
}
export function matchHud(hit: (s: Shot | null) => void) {
  let previousServer = -1
  let names = ['You', 'Alex']
  let network = false
  const mode = el('mode'),
    buttons = el('shots'),
    swing = el('swing')
  const meter = el('meter').querySelector('progress')!
  for (const shot of shots.slice(1)) {
    const b = document.createElement('button')
    onPress(b, () => hit(shot))
    b.dataset.shot = shot
    buttons.append(b)
  }
  function setup(m: MatchFrame | null, side: LanSide | null = null) {
    network = side !== null
    names = side
      ? side === 'red'
        ? ['Red (You)', 'Blue']
        : ['Blue (You)', 'Red']
      : ['You', 'Alex']
    el('game').classList.toggle('match', !!m)
    el('hud').hidden = el('retry').hidden = !m
    el('hint').hidden = !!m
    if (!m) {
      swing.textContent = 'Swing'
      swing.setAttribute('aria-label', 'Swing racket')
      return
    }
    previousServer = -1
    mode.innerHTML =
      '<div class="matchInfo" id="round"></div>' +
      names
        .map(
          (name, i) =>
            '<div class="line"><span id="server' +
            i +
            '"></span>' +
            name +
            '<span id="games' +
            i +
            '"></span><b id="point' +
            i +
            '"></b></div>',
        )
        .join('')
    update(m)
  }
  function refresh() {
    const single = !network && input('single').checked
    buttons.hidden = single || el('game').classList.contains('free')
    el('pad').hidden =
      el('game').classList.contains('match') &&
      (single || (!network && input('auto').checked))
    meter.hidden = !input('power').checked
    for (const button of Array.from(buttons.children) as HTMLButtonElement[]) {
      const shot = button.dataset.shot as keyof typeof bindings
      button.innerHTML = '<kbd>' + keyLabel(bindings[shot]) + '</kbd>' + shot
    }
  }
  function update(m: MatchFrame) {
    const s = m.score
    label(
      'round',
      s.quick
        ? 'QUICK  /  FIRST TO 5'
        : 'GAME ' + Math.min(s.history.length + 1, 3) + '  /  BEST OF 3',
    )
    for (let i = 0; i < 2; i++) {
      label('point' + i, String(s.points[i]))
      label('games' + i, s.quick ? '' : String(s.games[i]) + 'G')
      label('server' + i, s.server === i ? '●' : '')
      if (previousServer !== s.server)
        el('server' + i).setAttribute(
          'aria-label',
          s.server === i ? 'Serving' : '',
        )
    }
    previousServer = s.server
    let note = ''
    const serve = m.phase === 'Ready' && s.server === 0
    const key = keyLabel(bindings.Hit)
    if (m.phase === 'Countdown') note = String(Math.ceil(3 - m.time))
    else if (m.phase === 'Point') note = m.message
    else if (m.phase === 'Ready')
      note = serve ? 'Serve · ' + key + ' / Hit' : names[1] + ' serves'
    else if (m.phase === 'Rally') {
      if (!m.receiver && m.forecast) {
        const remaining = m.forecast.intercept.time - m.flight
        note = m.out
          ? 'Out · Leave it'
          : remaining < 0.17 && remaining > -0.18
            ? 'Hit now'
            : m.lastShot
      } else note = m.lastShot
    }
    label('call', note)
    el('call').classList.toggle('hot', note === 'Hit now' || serve)
    label('swing', serve ? (m.free ? 'Short serve' : 'Serve') : 'Hit')
    label('heavy', serve ? 'Deep serve' : 'Smash')
    if (swing.getAttribute('aria-label') !== swing.textContent)
      swing.setAttribute('aria-label', swing.textContent!)
    label(
      'grade',
      m.feedback ||
        (m.free
          ? matchMedia('(pointer: fine)').matches
            ? 'Click · light   Right-click · heavy'
            : 'Hit · light   Smash · heavy'
          : key + ' · Hit'),
    )
    if (meter.value !== m.power) meter.value = m.power
    if (meter.title !== 'Power ' + m.power + '%')
      meter.title = 'Power ' + m.power + '%'
  }
  function result(m: MatchFrame) {
    label('outcome', m.score.winner === 0 ? 'Victory' : names[1] + ' wins')
    label('summary', m.message + ' · ' + m.strokesPlayed + ' strokes')
    el('scores').innerHTML = m.score.history
      .map(
        ([a, b], i) =>
          '<div>Game ' +
          (i + 1) +
          '<strong>' +
          names[0] +
          ' ' +
          a +
          ' – ' +
          b +
          ' ' +
          names[1] +
          '</strong></div>',
      )
      .join('')
    dialog('results').showModal()
  }
  return { setup, refresh, update, result }
}
