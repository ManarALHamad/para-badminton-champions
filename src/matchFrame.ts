import type { Match } from './match'
import type { Chair } from './movement'
import type { Side } from './rules'

export type LanFormat = 'quick' | 'standard' | 'practice' | 'free'
export type DoublesSlot = 0 | 1 | 2 | 3

export function doublesOrder(
  slot: DoublesSlot,
): [number, number, number, number] {
  const opponent = slot < 2 ? 2 : 0
  return [slot, opponent, slot ^ 1, opponent + 1]
}

export const seatName = (slot: number) =>
  `${slot < 2 ? 'Blue' : 'Red'} ${(slot % 2) + 1}`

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
    doubles?: {
      serverPlayer: number
      hitterPlayer: number
      feedbackByPlayer?: readonly string[]
    }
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
export function perspective(
  m: MatchFrame,
  side: Side,
  slot?: DoublesSlot,
): MatchFrame {
  const order = slot === undefined || !m.doubles ? null : doublesOrder(slot)
  const doubles = m.doubles
  if (order && doubles) {
    const feedbackByPlayer = doubles.feedbackByPlayer
    m = {
      ...m,
      rig: { chairs: order.map((i) => m.rig.chairs[i]) },
      feedback: feedbackByPlayer?.[order[0]] ?? m.feedback,
      doubles: {
        serverPlayer: order.indexOf(doubles.serverPlayer),
        hitterPlayer: order.indexOf(doubles.hitterPlayer),
        feedbackByPlayer:
          feedbackByPlayer && order.map((i) => feedbackByPlayer[i]),
      },
    }
  }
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
    rig: {
      chairs: (order ? m.rig.chairs : [m.rig.chairs[1], m.rig.chairs[0]]).map(
        mirror,
      ),
    },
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
