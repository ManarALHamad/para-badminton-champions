import iso from 'i18n-iso-countries'
import { classes, type Sport } from './sport.ts'
export const nations = iso.getAlpha3Codes()
export const looks = {
  model: ['Male', 'Female'],
  hair: ['Curls', 'Crop', 'Ponytail', 'Bun', 'Shaved'],
  skin: ['#ffdbbe', '#dfa277', '#b86943', '#874634', '#572c20', '#351e1c'],
  jersey: [
    '#104ad8',
    '#ef3928',
    '#0b876d',
    '#753acf',
    '#ffac12',
    '#da2b71',
    '#152337',
    '#f3f6ff',
  ],
  racket: ['#c4ff30', '#ffffff', '#fc713b', '#28eaff', '#f644bc', '#141b30'],
  frame: ['#104ad8', '#ef3928', '#00bc9a', '#f8af26', '#c8d4e8', '#141b30'],
  wheel: ['#c4ff30', '#ffffff', '#fc713b', '#28eaff', '#f644bc', '#141b30'],
}
export type Look = keyof typeof looks
export type Player = { name: string; country: string; sport: Sport } & Record<
  Look,
  string
>
export const defaultPlayer: Player = {
  name: '',
  country: 'BHR',
  sport: 'WH1',
  model: 'Male',
  hair: 'Curls',
  skin: '#b86943',
  jersey: '#104ad8',
  racket: '#c4ff30',
  frame: '#104ad8',
  wheel: '#c4ff30',
}
export const opponent = (sport: Sport): Player => ({
  ...defaultPlayer,
  sport,
  country: 'JPN',
  skin: '#874634',
  jersey: '#ef3928',
  racket: '#ffffff',
  frame: '#ef3928',
  wheel: '#ffffff',
})
export const nameRules =
  'Use letters, numbers, spaces, periods, hyphens or apostrophes.'
export function parsePlayer(value: unknown): Player | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Player
  if (
    typeof v.name !== 'string' ||
    v.name.length > 18 ||
    /[^\p{L}\p{M}\p{N} .'’_-]/u.test(v.name) ||
    typeof v.country !== 'string' ||
    !Object.hasOwn(nations, v.country) ||
    typeof v.sport !== 'string' ||
    !Object.hasOwn(classes, v.sport)
  )
    return null
  const result = {
    ...defaultPlayer,
    name: v.name.trim(),
    sport: v.sport,
    country: v.country,
  }
  for (const key of Object.keys(looks) as Look[]) {
    if (!looks[key].includes(v[key])) return null
    result[key] = v[key]
  }
  return result
}
