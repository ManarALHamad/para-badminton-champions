import { seated, full, stature, type Sport } from './sport.ts'
export type Side = 0 | 1
export const other = (p: Side): Side => (p === 0 ? 1 : 0)
export const sign = (p: Side) => (p === 0 ? 1 : -1)
export type Position = { x: number; z: number }
// Lane-local X, signed Z from the net. Include the painted lines.
export const wheelchair = {
  half: 1.535,
  offset: 1.515,
  short: 1.98,
  long: 6.7,
  service: 5.94,
  radius: 0.49,
}
// Free-roam rooms judge the shuttle against the painted singles court.
export const openCourt = { ...wheelchair, half: 2.59 }
export function courtFor(sport: Sport, free = false) {
  if (free)
    return seated(sport)
      ? openCourt
      : { ...openCourt, short: 0, service: 6.7, radius: 0.3 }
  if (seated(sport)) return wheelchair
  return {
    ...wheelchair,
    half: full(sport) ? 2.59 : 1.535,
    offset: full(sport) ? 0 : wheelchair.offset,
    short: 0,
    service: 6.7,
    radius: 0.3,
  }
}
export const serviceSign = (points: number) => (points % 2 === 0 ? 1 : -1)
export function validLanding(
  p: Position,
  side: Side,
  service: boolean,
  sport: Sport,
  points: number,
  free = false,
  end = 1,
) {
  const court = courtFor(sport, free)
  if (!inCourt(p, side, service, court)) return false
  if (!service || free || seated(sport)) return true
  if (p.z * sign(side) < 1.98) return false
  // SL3 uses the rear tramline for service but excludes the side tramline.
  if (sport === 'SL3') return p.x * end + court.offset <= 2.59
  return p.x * sign(side) * serviceSign(points) >= -0.02
}
export function inCourt(
  p: Position,
  side: Side,
  service = false,
  court = wheelchair,
) {
  const depth = p.z * sign(side)
  return (
    Math.abs(p.x) <= court.half &&
    depth >= court.short &&
    depth <= (service ? court.service : court.long)
  )
}
export function legalService(
  server: Position,
  receiver: Position,
  side: Side,
  top: number,
  upward: number,
  stationary: boolean,
  shaftDown: boolean,
  sport: Sport = 'WH1',
  points = 0,
) {
  if (!seated(sport)) {
    const inside = (p: Position, side: Side) => {
      const x = full(sport)
        ? p.x * sign(side) * serviceSign(points)
        : p.x + wheelchair.offset
      return (
        x > 0.32 &&
        x < 2.29 &&
        p.z * sign(side) > 2.28 &&
        p.z * sign(side) < 6.4
      )
    }
    return (
      stationary &&
      shaftDown &&
      top < 0.95 * stature(sport) &&
      upward > 0 &&
      inside(server, side) &&
      inside(receiver, other(side))
    )
  }
  const inside = (p: Position, s: Side) =>
    Math.abs(p.x) < wheelchair.half - 0.51 &&
    p.z * sign(s) > wheelchair.short + 0.51 &&
    p.z * sign(s) < wheelchair.service - 0.51
  return (
    stationary &&
    shaftDown &&
    top < 0.99 &&
    upward > 0 &&
    inside(server, side) &&
    inside(receiver, other(side))
  )
}
export class Score {
  points = [0, 0]
  games = [0, 0]
  history: number[][] = []
  server: Side = 0
  winner: Side | null = null
  end = 1
  quick: boolean
  // Practice games keep counting points and never end.
  endless = false
  constructor(quick = false) {
    this.quick = quick
  }
  award(p: Side) {
    if (this.winner !== null) return false
    this.server = p
    const n = ++this.points[p]
    const previous = this.end
    if (this.endless) return false
    if (
      this.quick
        ? n >= 5
        : n === 30 || (n >= 21 && n - this.points[other(p)] >= 2)
    ) {
      this.history.push(this.points.slice())
      if (++this.games[p] === (this.quick ? 1 : 2)) this.winner = p
      else {
        this.end *= -1
        this.points = [0, 0]
      }
    } else if (
      this.history.length === 2 &&
      n === 11 &&
      this.points[other(p)] < 11
    )
      this.end *= -1
    return previous !== this.end
  }
}
