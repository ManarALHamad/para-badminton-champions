export const classes = {
  WH1: 'Wheelchair • Supported seated posture, half-width singles and no forecourt.',
  WH2: 'Wheelchair • Active seated posture, half-width singles and no forecourt.',
  SL3: 'Standing • Lower limb class. Half-width singles with the forecourt in play.',
  SL4: 'Standing • Lower limb class. Full singles court and diagonal service.',
  SU5: 'Standing • Upper limb class. Full singles court and diagonal service.',
  SH6: 'Standing • Short stature. Full singles court and diagonal service.',
}
export type Sport = keyof typeof classes
export const seated = (sport: Sport) => sport === 'WH1' || sport === 'WH2'
export const full = (sport: Sport) => !seated(sport) && sport !== 'SL3'
export const stature = (sport: Sport) => (sport === 'SH6' ? 0.795 : 1)
export const shoulder = (sport: Sport) =>
  seated(sport) ? 1.053 : 1.45 * stature(sport)
export const serveHeight = (sport: Sport) =>
  seated(sport) ? 0.78 : 0.83 * stature(sport)
export const maxHeight = (sport: Sport) =>
  seated(sport) ? 2.15 : shoulder(sport) + 1.12
