import type {
  DoublesInput,
  DoublesMatch,
  DoublesShot,
} from './doubles.ts'
import { contact, type Shot } from './flight.ts'
import { clamp } from './movement.ts'
import { approach, Opponent, type Difficulty } from './opponent.ts'
import { other, sign, type Position, type Side } from './rules.ts'
import type { Sport } from './sport.ts'

export type DoublesSwing = {
  shot: DoublesShot
  x: number
  z: number
  aim: Position | null
}
export type DoublesAiAction = { input: DoublesInput; swing: DoublesSwing | null }

// How much closer the partner must be before the current chaser hands over.
// Ownership only changes when the other teammate is clearly better placed.
const handover = 0.35
// Side-by-side base: lateral offset and depth from the net.
const baseX = 1.15
const baseDepth = 3.7
const coverDepth = 3.5

const teamOf = (slot: number): Side => (slot < 2 ? 0 : 1)

/**
 * The teammate who plays the incoming shuttle: the one nearer its approach
 * spot (ties go to the lower slot). The current owner keeps the shot unless
 * the partner is clearly closer, so two AI partners never swap back and forth
 * and an AI never cuts across a teammate who can reach it.
 */
export function shuttleOwner(
  match: DoublesMatch,
  team: Side,
  current: number | null = null,
): number | null {
  const f = match.forecast
  if (match.phase !== 'Rally' || match.receiver !== team || !f) return null
  const goal = approach(f.intercept, team, match.sport, true)
  const first = 2 * team
  const distance = [first, first + 1].map((slot) => {
    const c = match.rig.chairs[slot]
    return Math.hypot(goal.x - c.x, goal.z - c.z)
  })
  if (current === first || current === first + 1) {
    // Too late to hand over: the owner is swinging, or has already missed.
    if (match.flight >= f.intercept.time) return current
    const mine = current - first
    return distance[1 - mine] + handover < distance[mine] ? current ^ 1 : current
  }
  return distance[1] < distance[0] - 1e-9 ? first + 1 : first
}

/**
 * A server-side doubles player. It drives one slot through the same per-slot
 * input and `pressFor` swing path as a human client, using the singles
 * Opponent's difficulty tuning (reaction, error, read, judgment, aim).
 */
export class DoublesAi {
  readonly slot: number
  readonly team: Side
  readonly difficulty: Difficulty
  readonly brain: Opponent
  private random: () => number
  private seen = -1
  private owner: number | null = null
  private swung = false
  private loose = false
  private phase = ''
  private serveAt = Infinity
  /** Strokes this AI has queued a swing for (diagnostics and tests). */
  swings = 0

  constructor(
    slot: number,
    difficulty: Difficulty,
    random: () => number = Math.random,
    sport: Sport = 'WH1',
  ) {
    this.slot = slot
    this.team = teamOf(slot)
    this.difficulty = difficulty
    this.random = random
    this.brain = new Opponent(difficulty, random, sport)
    this.brain.side = this.team
    this.brain.wide = true
    this.brain.recover()
  }

  /** True while this AI is the teammate going for the incoming shuttle. */
  chasing() {
    return this.owner === this.slot
  }

  act(match: DoublesMatch): DoublesAiAction {
    const c = match.rig.chairs[this.slot]
    let goal = this.base(match)
    let swing: DoublesSwing | null = null
    if (match.phase !== this.phase) {
      this.phase = match.phase
      if (match.phase === 'Ready')
        this.serveAt = 0.7 + this.brain.level.reaction * 2 + this.random() * 0.5
    }
    if (match.phase !== 'Rally') this.seen = -1
    if (match.phase !== 'Rally' || match.receiver !== this.team)
      this.owner = null
    if (match.phase === 'Ready' && match.doubles.serverPlayer === this.slot) {
      if (match.time >= this.serveAt) {
        this.serveAt = Infinity
        // A light serve is the short serve; the lateral stick varies it.
        swing = { shot: null, x: this.random() * 2 - 1, z: 0, aim: null }
      }
    } else if (
      match.phase === 'Rally' &&
      match.receiver === this.team &&
      match.forecast
    ) {
      if (match.strokesPlayed !== this.seen) {
        this.seen = match.strokesPlayed
        this.swung = false
        this.owner = null
        this.brain.watch(match.forecast, match.out)
        // Poor judgment: a loose return straight to the rivals.
        this.loose = this.random() < this.brain.level.judgment
      }
      this.owner = shuttleOwner(match, this.team, this.owner)
      if (this.owner === this.slot) {
        const rivals = this.rivals(match)
        // Never wait out a planned swing while the shuttle flies into us.
        if (this.jammed(match))
          this.brain.swingTime = Math.min(this.brain.swingTime, match.flight)
        const shot = this.swung
          ? null
          : this.brain.decide(match.flight, match.ball.y, rivals)
        const state = this.brain.state
        goal =
          state === 'Read'
            ? { x: c.x, z: c.z }
            : state === 'Leave'
              ? this.dodge(match)
              : this.brain.goal
        if (shot) {
          this.swung = true
          this.swings++
          swing = {
            shot: heavy(shot) ? 'Smash' : null,
            x: 0,
            z: 0,
            aim: this.loose ? rivals : this.aim(shot, rivals),
          }
        }
      } else goal = this.cover(match)
    }
    const s = sign(this.team)
    // DoublesMatch mirrors per-slot input by team, as for a client's stick.
    return {
      input: {
        x: clamp((goal.x - c.x) * 3) * s || 0,
        z: clamp((goal.z - c.z) * 3) * s || 0,
      },
      swing,
    }
  }

  // In reach now, but about to pass or hit us before the next chance to swing.
  private jammed(match: DoublesMatch) {
    const c = match.rig.chairs[this.slot],
      b = match.ball
    const ahead = (c.z - (b.z + b.vz * 0.075)) * sign(this.team)
    return (
      ahead < 0.24 &&
      Math.abs(b.x + b.vx * 0.075 - c.x) < 0.45 &&
      contact(b, c, this.team, match.sport)
    )
  }

  private rivals(match: DoublesMatch): Position {
    const first = 2 * other(this.team),
      [a, b] = [match.rig.chairs[first], match.rig.chairs[first + 1]]
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
  }

  private aim(shot: Shot, rivals: Position): Position {
    const aim = this.brain.aim(shot, rivals)
    // Opponent.aim gives an absolute x and a depth; doubles takes |z|.
    return { x: aim.x, z: -sign(this.team) * Math.abs(aim.z) }
  }

  // Side-by-side base on the AI's half of the width, away from its partner.
  private base(match: DoublesMatch): Position {
    const c = match.rig.chairs[this.slot],
      partner = match.rig.chairs[this.slot ^ 1]
    const left =
      c.x < partner.x - 1e-6 ||
      (Math.abs(c.x - partner.x) <= 1e-6 && this.slot % 2 === 0)
    return { x: left ? -baseX : baseX, z: sign(this.team) * baseDepth }
  }

  // Leaving a shuttle: roll sideways out of its path instead of being hit.
  private dodge(match: DoublesMatch): Position {
    const c = match.rig.chairs[this.slot],
      at = match.forecast?.landing ?? c
    const away = Math.sign(c.x - at.x) || (this.slot % 2 ? 1 : -1)
    return { x: clamp(at.x + away * 0.95, -2.4, 2.4), z: c.z }
  }

  // While the partner plays the shuttle, cover the other half of the court.
  private cover(match: DoublesMatch): Position {
    const partnerGoal = match.forecast
      ? approach(match.forecast.intercept, this.team, match.sport, true)
      : match.rig.chairs[this.slot ^ 1]
    const c = match.rig.chairs[this.slot]
    const away =
      Math.abs(partnerGoal.x) > 0.2
        ? -Math.sign(partnerGoal.x)
        : Math.sign(c.x - partnerGoal.x) || (this.slot % 2 ? 1 : -1)
    return { x: away * baseX, z: sign(this.team) * coverDepth }
  }
}

const heavy = (shot: Shot) => shot === 'Smash' || shot === 'Drive'

/** Apply AI actions to a match through the same per-slot paths as clients. */
export function driveAi(
  match: DoublesMatch,
  bots: readonly (DoublesAi | null | undefined)[],
  inputs: DoublesInput[],
) {
  for (const bot of bots) {
    if (!bot) continue
    const { input, swing } = bot.act(match)
    inputs[bot.slot] = input
    if (swing)
      match.pressFor(bot.slot, swing.shot, swing.x, swing.z, swing.aim)
  }
}
