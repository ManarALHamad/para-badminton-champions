import { defaultPlayer, parsePlayer, nations } from './profile'
const key = 'pbc.profile.v1'
function restore() {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}
const saved = restore()
export const profile = {
  id:
    typeof saved?.id === 'string'
      ? saved.id
      : crypto.getRandomValues(new Uint32Array(4)).join('-'),
  player: parsePlayer(saved?.player) ?? { ...defaultPlayer },
  accessibility: {} as Record<string, string>,
}
export function storeProfile(player = profile.player) {
  profile.player = { ...player }
  try {
    const settings: Record<string, string> = {}
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!
      if (k.startsWith('pbc.') && k !== key)
        settings[k.slice(4)] = localStorage.getItem(k)!
    }
    document
      .querySelectorAll<HTMLInputElement>(
        '#preferences input,#preferences select',
      )
      .forEach((o) => {
        if (o.id)
          settings[o.id] = o.type === 'checkbox' ? String(o.checked) : o.value
      })
    profile.accessibility = settings
    localStorage.setItem(key, JSON.stringify(profile))
    return true
  } catch {
    return false
  }
}
const flags = import.meta.glob<string>(
  '/node_modules/flag-icons/flags/4x3/*.svg',
  { query: '?url&no-inline', import: 'default', eager: true },
)
const regions = new Intl.DisplayNames(['en'], { type: 'region' })
export const countryName = (code: string) => regions.of(nations[code]) || code
export function flag(code: string) {
  const img = document.createElement('img')
  img.className = 'flag'
  img.alt = countryName(code)
  img.src =
    flags[
      '/node_modules/flag-icons/flags/4x3/' +
        nations[code].toLowerCase() +
        '.svg'
    ]
  return img
}
