import { flag } from './local'
import type { Player } from './profile'
import { bindings, keyLabel, configureKeys, onPress } from './controls'
import { shots, type Shot } from './flight'
import {
  doublesOrder,
  seatName,
  type DoublesSlot,
  type MatchFrame,
} from './matchFrame'
import type { LanPlayers, LanSide } from './lan'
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
    '#preferences input,#preferences select,#setup select,#training-setup select',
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
  let network = false,
    roster: Player[] = [],
    athletes: string[] = []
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
  function setup(
    m: MatchFrame | null,
    side: LanSide | null,
    players: LanPlayers,
    slot?: DoublesSlot,
  ) {
    const order = slot === undefined ? null : doublesOrder(slot)
    roster = order
      ? order.map((i) => players[i])
      : side === 'red'
        ? [players[1], players[0]]
        : players
    network = side !== null
    names = side
      ? side === 'red'
        ? ['Red (You)', 'Blue']
        : ['Blue (You)', 'Red']
      : ['You', 'Alex']
    if (!order) names = names.map((fallback, i) => roster[i].name || fallback)
    athletes = roster.map(
      (player, i) => player.name || (order ? seatName(order[i]) : names[i]),
    )
    el('game').classList.toggle('match', !!m)
    el('game').classList.toggle('doubles', Boolean(m?.doubles))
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
          (_, i) =>
            '<div class="line"><span id="server' +
            i +
            '"></span>' +
            '<span class="identity"></span>' +
            '<span id="games' +
            i +
            '"></span><b id="point' +
            i +
            '"></b></div>',
        )
        .join('')
    mode.querySelectorAll<HTMLElement>('.identity').forEach((node, i) => {
      if (order) {
        node.classList.add(order[i] < 2 ? 'team-blue' : 'team-red')
        const team = document.createElement('strong')
        team.textContent = names[i]
        const members = document.createElement('small')
        members.textContent = [athletes[i], athletes[i + 2]].join(' / ')
        node.title = members.textContent
        node.append(team, members)
        return
      }
      node.title = names[i]
      const code = roster[i].country
      const name = document.createElement('span')
      name.textContent = names[i]
      name.dir = 'auto'
      const abbr = document.createElement('em')
      abbr.textContent = code
      node.append(flag(code), name, abbr)
    })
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
    const open = m.free || m.doubles
    label(
      'round',
      m.sport +
        ' \u00b7 ' +
        (m.training
          ? 'TRAINING  /  RALLY ' +
            (m.rally ?? 0) +
            '  /  BEST ' +
            (m.best ?? 0)
          : s.endless
            ? 'FREE MOVEMENT  /  NO LIMIT'
            : s.quick
              ? 'QUICK  /  FIRST TO 5'
              : 'GAME ' + Math.min(s.history.length + 1, 3) + '  /  BEST OF 3'),
    )
    const server = m.doubles?.serverPlayer ?? s.server
    for (let i = 0; i < 2; i++) {
      label('point' + i, String(s.points[i]))
      label('games' + i, s.quick ? '' : String(s.games[i]) + 'G')
      label('server' + i, s.server === i ? '●' : '')
      if (previousServer !== server)
        el('server' + i).setAttribute(
          'aria-label',
          s.server === i
            ? m.doubles
              ? `${athletes[server]} serving`
              : 'Serving'
            : '',
        )
    }
    previousServer = server
    let note = ''
    const serve = m.phase === 'Ready' && server === 0
    const key = keyLabel(bindings.Hit)
    if (m.phase === 'Countdown') note = String(Math.ceil(3 - m.time))
    else if (m.phase === 'Point') note = m.message
    else if (m.phase === 'Ready')
      note = serve
        ? 'Serve · ' + key + ' / Hit'
        : (m.doubles ? athletes[server] : names[1]) + ' serves'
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
    label('swing', serve ? (open ? 'Short serve' : 'Serve') : 'Hit')
    label('heavy', serve ? 'Deep serve' : 'Smash')
    if (swing.getAttribute('aria-label') !== swing.textContent)
      swing.setAttribute('aria-label', swing.textContent!)
    label(
      'grade',
      m.feedback ||
        (open
          ? matchMedia('(pointer: fine)').matches
            ? input('mouseaim').checked
              ? 'Mouse aims · Click light · Right-click heavy'
              : 'Click light · Right-click heavy'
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
    const scores = el('scores')
    scores.replaceChildren()
    for (const [i, player] of roster.entries()) {
      const row = document.createElement('div')
      row.append(
        flag(player.country),
        athletes[i] + ' \u00b7 ' + player.country + ' \u00b7 ' + player.sport,
      )
      scores.append(row)
    }
    m.score.history.forEach(([a, b], i) => {
      const row = document.createElement('div'),
        strong = document.createElement('strong')
      strong.textContent = names[0] + ' ' + a + ' \u2013 ' + b + ' ' + names[1]
      row.append('Game ' + (i + 1), strong)
      scores.append(row)
    })
    dialog('results').showModal()
  }
  return { setup, refresh, update, result }
}
