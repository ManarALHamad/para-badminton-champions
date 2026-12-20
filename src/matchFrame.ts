import type { Match } from './match'
import type { Chair } from './movement'
import type { Side } from './rules'

export type LanFormat = 'quick' | 'standard' | 'practice' | 'free'
export type MatchFrame = Pick<
  Match,
  | 'sport'
  | 'phase'
  | 'time'
  | 'flight'
  | 'message'
  | 'feedback'
  | 'power'
  | 'lastShot'
  | 'strokesPlayed'
  | 'hitBy'
  | 'contactPoint'
  | 'receiver'
  | 'ball'
  | 'forecast'
  | 'out'
  | 'switched'
  | 'free'
> &
  Partial<Pick<Match, 'training' | 'rally' | 'best'>> & {
    rig: { chairs: Chair[] }
  score: Pick<
    Match['score'],
    | 'points'
    | 'games'
    | 'history'
    | 'server'
    | 'winner'
    | 'end'
    | 'quick'
    | 'endless'
  >
}

// Convert the shared court to the guest's camera. Score rows follow the local athlete.
export function perspective(m: MatchFrame, side: Side): MatchFrame {
  if (side === 0) return m
  const mirror = <T extends { x: number; z: number }>(p: T): T => ({
    ...p,
    x: -p.x,
    z: -p.z,
  })
  const flip = (i: Side): Side => (i === 0 ? 1 : 0)
  const swap = ([a, b]: number[]) => [b, a]
  return {
    ...m,
    score: {
      ...m.score,
      points: swap(m.score.points),
      games: swap(m.score.games),
      history: m.score.history.map(swap),
      winner: m.score.winner === null ? null : flip(m.score.winner),
      server: flip(m.score.server),
      end: -m.score.end,
    },
    rig: { chairs: [mirror(m.rig.chairs[1]), mirror(m.rig.chairs[0])] },
    receiver: flip(m.receiver),
    hitBy: flip(m.hitBy),
    ball: { ...mirror(m.ball), vx: -m.ball.vx, vz: -m.ball.vz },
    contactPoint: mirror(m.contactPoint),
    forecast: m.forecast && {
      ...m.forecast,
      landing: mirror(m.forecast.landing),
      intercept: mirror(m.forecast.intercept),
    },
  }
}
