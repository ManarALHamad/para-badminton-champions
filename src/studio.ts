import { profile, storeProfile, countryName, flag } from './local'
import {
  looks,
  nameRules,
  nations,
  parsePlayer,
  type Look,
  type Player,
} from './profile'
import { classes, seated, type Sport } from './sport'
import type { preview } from './preview'

const get = (id: string) => document.getElementById(id)!
const field = (id: string) => get(id) as HTMLInputElement
const select = (id: string) => get(id) as HTMLSelectElement
const titles = {
  skin: 'Skin tone',
  jersey: 'Jersey',
  frame: 'Chair frame',
  wheel: 'Wheel trim',
  racket: 'Racket',
}
const colors = {
  skin: ['Porcelain', 'Sand', 'Amber', 'Chestnut', 'Umber', 'Ebony'],
  jersey: ['Blue', 'Red', 'Teal', 'Purple', 'Gold', 'Pink', 'Navy', 'White'],
  frame: ['Blue', 'Red', 'Teal', 'Gold', 'Silver', 'Black'],
  racket: ['Lime', 'White', 'Orange', 'Cyan', 'Pink', 'Black'],
}
export function setupStudio(apply: () => void) {
  const studio = get('studio') as HTMLDialogElement,
    form = get('athlete-form') as HTMLFormElement
  let draft: Player = { ...profile.player },
    stage: ReturnType<typeof preview> | undefined
  const countries = Object.keys(nations).sort((a, b) =>
    countryName(a).localeCompare(countryName(b)),
  )
  const country = select('country'),
    search = field('search'),
    name = field('nickname')
  for (const [code, label] of Object.entries(classes))
    select('sport').add(
      new Option(
        code +
          ' · ' +
          (code === 'SU5'
            ? 'Upper limb'
            : code === 'SH6'
              ? 'Short stature'
              : label.split(' • ')[0]),
        code,
      ),
    )
  for (const key of ['model', 'hair'] as const)
    for (const value of looks[key]) select(key).add(new Option(value, value))
  for (const key of Object.keys(titles) as (keyof typeof titles)[]) {
    const row = document.createElement('fieldset'),
      legend = document.createElement('legend')
    legend.textContent = titles[key]
    row.id = 'row-' + key
    row.append(legend)
    looks[key].forEach((color, index) => {
      const choice = document.createElement('input')
      choice.type = 'radio'
      choice.name = key
      choice.value = color
      choice.style.setProperty('--tone', color)
      choice.title = colors[key === 'wheel' ? 'racket' : key][index]
      choice.setAttribute('aria-label', choice.title)
      row.append(choice)
    })
    get('palette').append(row)
  }
  function list() {
    country.replaceChildren()
    const query = search.value.trim().toLowerCase()
    for (const code of countries) {
      const label = countryName(code) + ' · ' + code
      if (label.toLowerCase().includes(query))
        country.add(new Option(label, code))
    }
    if (!country.length) {
      country.add(new Option('No match', ''))
      country.disabled = true
    } else {
      country.disabled = false
      if ([...country.options].some((o) => o.value === draft.country))
        country.value = draft.country
      draft.country = country.value
    }
  }
  function update() {
    const { sport } = draft
    get('class-tag').textContent = sport
    get('description').textContent = classes[sport]
    get('nation').replaceChildren(flag(draft.country), draft.country)
    for (const key of ['frame', 'wheel'])
      get('row-' + key).hidden = !seated(sport)
    get('validation').textContent = country.disabled
      ? 'No matching country. Try a name or code.'
      : ''
    stage?.show({ ...draft }, field('reduced').checked)
  }
  search.oninput = () => {
    list()
    update()
  }
  form.onchange = (e) => {
    const control = e.target as HTMLInputElement | HTMLSelectElement
    if (control === search || control === name) return
    if (control === country) draft.country = country.value
    else if (control.id === 'sport') draft.sport = control.value as Sport
    else draft[(control.name || control.id) as Look] = control.value
    update()
  }
  function summary() {
    const p = profile.player
    get('badge').textContent = p.sport
    for (const id of ['edit-player', 'edit-lan'])
      get(id).replaceChildren(
        flag(p.country),
        (p.name || 'Athlete') + ' · ' + p.sport + ' · Edit',
      )
  }
  summary()
  storeProfile()
  async function open() {
    draft = { ...profile.player }
    name.value = draft.name
    search.value = ''
    list()
    for (const id of ['sport', 'model', 'hair'] as const)
      select(id).value = draft[id]
    form
      .querySelectorAll<HTMLInputElement>('[type=radio]')
      .forEach((r) => (r.checked = draft[r.name as Look] === r.value))
    studio.showModal()
    studio.querySelector('.edit')!.scrollTop = 0
    update()
    if (!stage) {
      const module = await import('./preview')
      if (!studio.open) return
      stage ??= module.preview(get('preview') as HTMLCanvasElement)
      update()
    }
  }
  get('athlete').onclick =
    get('edit-player').onclick =
    get('edit-lan').onclick =
      open
  get('turn-left').onclick = () => stage?.rotate(-Math.PI / 6)
  get('turn-right').onclick = () => stage?.rotate(Math.PI / 6)
  get('discard').onclick = () => studio.close()
  studio.onclose = () => stage?.close()
  form.onsubmit = (e) => {
    e.preventDefault()
    if (country.disabled) {
      search.focus()
      return
    }
    const p = parsePlayer({ ...draft, name: name.value })
    if (!p) {
      get('validation').textContent = nameRules
      name.focus()
      return
    }
    const persisted = storeProfile(p)
    summary()
    studio.close()
    apply()
    if (!persisted) get('badge').textContent = p.sport + ' · Session only'
  }
  // Edge-triggered navigation, including native selects and swatches.
  let prev = 0,
    timer = 0
  function pad() {
    if (document.hidden) return
    if (!studio.open && get('home').hidden) return
    let gamepad
    try {
      gamepad = navigator.getGamepads?.().find((p) => p?.connected)
    } catch {
      return
    }
    if (!gamepad) return
    const mask = gamepad.buttons
      .slice(0, 16)
      .reduce((n, b, i) => n | (b.pressed ? 1 << i : 0), 0)
    const press = mask & ~prev
    prev = mask
    if (!press) return
    if (!studio.open) {
      if (!document.querySelector('dialog[open]') && press & 4) void open()
      return
    }
    if (press & 2) {
      studio.close()
      return
    }
    const items = Array.from(
      studio.querySelectorAll<HTMLElement>('button,input,select'),
    ).filter(
      (n) =>
        n.getClientRects().length &&
        !n.matches(':disabled,input[type=radio]:not(:checked)'),
    )
    const active = document.activeElement as HTMLElement
    const delta = press & 32768 ? 1 : press & 16384 ? -1 : 0
    if (press & 3072) stage?.rotate(press & 1024 ? -0.52 : 0.52)
    if (press & 12288)
      items[
        (items.indexOf(active) + (press & 4096 ? -1 : 1) + items.length) %
          items.length
      ]?.focus()
    else if (delta && active instanceof HTMLSelectElement) {
      active.selectedIndex =
        (active.selectedIndex + delta + active.length) % active.length
      active.dispatchEvent(new Event('change', { bubbles: true }))
    } else if (delta && active.matches('input[type=radio]')) {
      const row = Array.from(active.parentElement!.querySelectorAll('input'))
      const next =
        row[
          (row.indexOf(active as HTMLInputElement) + delta + row.length) %
            row.length
        ]
      next.click()
      next.focus()
    } else if (press & 1) active?.click()
  }
  timer = window.setInterval(pad, 95)
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) clearInterval(timer)
  })
  // For name changes made outside the studio, e.g. in a LAN room.
  return summary
}
