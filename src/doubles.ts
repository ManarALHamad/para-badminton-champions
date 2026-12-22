import { seated, serveHeight, stature, type Sport } from './sport.ts'
import {
  advance,
  contact,
  dt,
  launch,
  predict,
  shuttle,
  strokes,
  timing,
  type Shot,
} from './flight.ts'
import { clamp, type Rig } from './movement.ts'
import { approach } from './opponent.ts'
import {
  courtFor,
  other,
  Score,
  sign,
  validLanding,
  type Position,
  type Side,
} from './rules.ts'
import type { Phase } from './match.ts'

export type DoublesFormat = 'quick' | 'standard' | 'free'
export type DoublesInput = { x: number; z: number }
export type DoublesShot = 'Smash' | null
const teamOf = (slot: number): Side => (slot < 2 ? 0 : 1)
// Floor the usual forward release at racket reach beside the server near the
// net. This gives the normal flight solver space to clear the tape.
const minServeReleaseDepth = 0.72
type Swing = {
  shot: DoublesShot
  x: number
  z: number
  aim: Position | null
  delta: number
  expires: number
}

export class DoublesMatch {
  phase: Phase = 'Countdown'
  readonly score: Score
  readonly rig: Rig
  readonly sport: Sport
  readonly free: boolean
  readonly doubles = {
    serverPlayer: 0,
    hitterPlayer: 0,
    feedbackByPlayer: ['', '', '', ''],
  }
  ball = shuttle()
  forecast: ReturnType<typeof predict> | null = null
  receiver: Side = 1
  hitBy: Side = 0
  time = 0
  flight = 0
  message = ''
  feedback = ''
  power = 0
  lastShot: Shot = 'Serve'
  strokesPlayed = 0
  contactPoint = { x: 0, y: 0, z: 0 }
  out = false
  readonly switched = false

  private elapsed = 0
  private gameBreak = false
  private lastServer: [number, number] = [0, 3]
  private returnFrom = { x: 0, y: 0, z: 0 }
  private random: () => number
  private swings: (Swing | null)[] = [null, null, null, null]
  private assistSlot: number | null = null

  constructor(
    rig: Rig,
    format: DoublesFormat,
    sport: Sport = 'WH1',
    random = Math.random,
  ) {
    if (rig.chairs.length !== 4)
      throw new Error('Doubles requires four movement slots')
    this.rig = rig
    this.sport = sport
    this.free = format === 'free'
    this.score = new Score(format === 'quick')
    this.score.endless = this.free
    this.random = random
    rig.reset(false, 0, sport)
    Object.assign(this.ball, this.serveBall())
  }

  private serveBall() {
    const chair = this.rig.chairs[this.doubles.serverPlayer]
    const s = sign(this.score.server)
    return {
      x: clamp(chair.x + s * 0.46, -3, 3),
      y: serveHeight(this.sport),
      z: s * Math.max(minServeReleaseDepth, Math.abs(chair.z) - 0.64),
    }
  }

  pressFor(
    slot: number,
    shot: DoublesShot,
    x: number,
    z = 0,
    aim: Position | null = null,
  ) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= 4) return
    if (shot !== null && shot !== 'Smash') return
    if (this.phase === 'Ready' && slot === this.doubles.serverPlayer) {
      this.setFeedback(slot, 'Serve')
      this.strike(slot, 'Serve', x, z, aim, 1, shot === 'Smash')
      return
    }
    if (
      this.phase !== 'Rally' ||
      teamOf(slot) !== this.receiver ||
      !this.forecast ||
      this.swings[slot]
    )
      return
    const intercept = this.forecast.intercept.time
    const delta = this.flight - intercept
    const starts = Math.max(this.flight, intercept - 0.035)
    this.swings[slot] = {
      shot,
      x,
      z,
      aim: aim && { ...aim },
      // The earliest buffered presses get a good, rather than perfect, return.
      delta: Math.max(-0.1, delta),
      expires: Math.max(starts + dt, Math.min(starts + 0.18, intercept + 0.21)),
    }
  }

  private setFeedback(slot: number, feedback: string) {
    this.feedback = feedback
    this.doubles.feedbackByPlayer[slot] = feedback
  }

  private strike(
    slot: number,
    shot: Shot,
    x: number,
    z: number,
    aim: Position | null,
    quality: number,
    heavy = false,
  ) {
    const b = this.ball
    const team = teamOf(slot)
    const s = sign(team)
    const serving = shot === 'Serve'
    const court = courtFor(this.sport, true)
    const error = (1 - quality) * 1.65
    const noise = () => (this.random() * 2 - 1) * error
    const limit = serving ? court.service : court.long
    const target = {
      x: aim
        ? clamp(aim.x + noise() * 0.6, -court.half + 0.08, court.half - 0.08)
        : s * (clamp(x) * (serving ? 0.62 : 1.8) + noise()),
      z:
        -s *
        clamp(
          aim
            ? Math.abs(aim.z) + noise() * 0.6
            : strokes[shot].depth +
                (serving ? (heavy ? 0.78 : -0.67) : clamp(z) * 1.6) +
                noise() * 0.4,
          Math.max(0.9, court.short + 0.07),
          limit - 0.1,
        ),
    }
    let speed = launch(b, shot, target, quality)
    let f = predict(b, this.sport)
    if (quality >= 0.8) {
      for (let lift = 0.065; f.event === 'Net' && lift <= 0.52; lift += 0.065) {
        speed = launch(b, shot, target, quality, lift)
        f = predict(b, this.sport)
      }
    }
    this.phase = 'Rally'
    this.receiver = other(team)
    this.hitBy = team
    this.doubles.hitterPlayer = slot
    this.contactPoint = { x: b.x, y: b.y, z: b.z }
    this.lastShot = shot
    this.strokesPlayed++
    this.flight = 0
    this.power = Math.min(100, Math.round(speed * 3.7))
    this.forecast = f
    this.out = f.event === 'Net' || !this.inBounds(f.landing)
    this.clearSwings()
  }

  private clearSwings() {
    this.swings.fill(null)
    this.assistSlot = null
  }

  private inBounds(landing: Position) {
    // Every format uses the class's existing open-court calls, not service boxes.
    return validLanding(
      landing,
      this.receiver,
      this.lastShot === 'Serve',
      this.sport,
      this.score.points[this.hitBy],
      true,
    )
  }

  private award(winner: Side, reason: string) {
    this.clearSwings()
    const previous = this.score.server
    const gamesPlayed = this.score.history.length
    this.score.award(winner)
    // Shared singles scoring flips ends; doubles keeps the same physical ends.
    this.score.end = 1
    this.gameBreak =
      this.score.winner === null && this.score.history.length > gamesPlayed
    if (previous !== winner) {
      // Red's first server is slot 2; Blue has already used slot 0.
      this.lastServer[winner] ^= 1
      this.doubles.serverPlayer = this.lastServer[winner]
    }
    const { x, y, z } = this.ball
    this.returnFrom = { x, y, z }
    this.message = `${winner ? 'Red' : 'Blue'} +1 · ${reason}`
    this.time = 0
    this.phase = this.score.winner === null ? 'Point' : 'Result'
  }

  step(seconds: number, inputs: readonly DoublesInput[]) {
    this.elapsed += seconds
    while (this.elapsed >= dt && this.phase !== 'Result') {
      this.elapsed -= dt
      this.time += dt
      this.tick(inputs)
    }
  }

  private tick(inputs: readonly DoublesInput[]) {
    const goal = this.assistGoal()
    for (let slot = 0; slot < 4; slot++) {
      const s = sign(teamOf(slot))
      let x = (inputs[slot]?.x ?? 0) * s,
        z = (inputs[slot]?.z ?? 0) * s
      if (goal && slot === this.assistSlot && Math.hypot(x, z) < 0.07) {
        const c = this.rig.chairs[slot]
        x = clamp((goal.x - c.x) * 3)
        z = clamp((goal.z - c.z) * 3)
      }
      this.rig.drive(slot, x, z, false)
    }
    this.rig.integrate()
    if (this.phase === 'Countdown' || this.phase === 'Ready') {
      Object.assign(this.ball, this.serveBall())
      if (this.phase === 'Countdown' && this.time >= 3) {
        this.phase = 'Ready'
        this.time = 0
      }
      return
    }
    if (this.phase === 'Point') {
      this.returnShuttle()
      return
    }
    if (this.phase !== 'Rally') return
    this.flight += dt
    const event = advance(this.ball)
    if (event) {
      this.swings.forEach((swing, slot) => {
        if (swing) this.setFeedback(slot, 'Late')
      })
      const valid = event === 'Floor' && this.inBounds(this.ball)
      this.award(
        valid ? this.hitBy : this.receiver,
        valid
          ? 'In'
          : event === 'Net'
            ? 'Net fault'
            : this.lastShot === 'Serve'
              ? 'Service out'
              : 'Out',
      )
      return
    }
    if (this.returnSwing()) return
    const { x, y, z } = this.ball
    const first = 2 * this.receiver
    for (let slot = first; slot < first + 2; slot++) {
      const chair = this.rig.chairs[slot]
      if (
        Math.abs(z - chair.z) < 0.24 &&
        Math.abs(x - chair.x) < (y < 0.68 ? 0.4 : 0.21) &&
        y < (seated(this.sport) ? 1.45 : 1.79 * stature(this.sport))
      ) {
        this.award(this.hitBy, 'Body contact')
        return
      }
    }
  }

  private assistGoal() {
    const intercept = this.forecast?.intercept
    if (this.phase !== 'Rally' || !intercept?.time) return null
    const s = this.receiver
    const goal = approach(intercept, s, this.sport, true)
    const first = 2 * s
    let nearest = Infinity
    let selected = this.assistSlot
    for (let slot = first; slot < first + 2; slot++) {
      const swing = this.swings[slot],
        c = this.rig.chairs[slot]
      if (!swing) continue
      // If a queued swing is already in reach, don't nudge either candidate.
      if (contact(this.ball, c, s, this.sport)) return null
      if (this.assistSlot === null) {
        const distance = Math.hypot(goal.x - c.x, goal.z - c.z)
        if (distance < nearest) {
          nearest = distance
          selected = slot
        }
      }
    }
    this.assistSlot = selected
    return selected === null ? null : goal
  }

  private returnSwing() {
    const b = this.ball,
      side = this.receiver,
      first = 2 * side,
      s = sign(side)
    let winner = -1,
      best = Infinity
    for (let slot = first; slot < first + 2; slot++) {
      const swing = this.swings[slot],
        c = this.rig.chairs[slot]
      if (!swing) continue
      if (this.flight > swing.expires) {
        this.setFeedback(
          slot,
          this.flight > this.forecast!.intercept.time + 0.12
            ? 'Late'
            : 'Out of reach',
        )
        this.swings[slot] = null
        if (this.assistSlot === slot) this.assistSlot = null
      } else if (contact(b, c, side, this.sport)) {
        // Horizontal terms of the same reach envelope: vertical reach is
        // identical for teammates. Lower slot wins equal extensions.
        const extension =
          (b.x - c.x - 0.12 * s) ** 2 + ((c.z - b.z) * s - 0.08) ** 2
        if (extension < best - 1e-9) {
          winner = slot
          best = extension
        }
      }
    }
    if (winner < 0) return false
    const swing = this.swings[winner]!
    const result = timing(swing.delta, this.free ? 1.5 : 1)
    const quality = result === 'Perfect' ? 1 : result === 'Good' ? 0.85 : 0.55
    const opponents = 2 * other(side)
    const bothDeep = [opponents, opponents + 1].every(
      (slot) => Math.abs(this.rig.chairs[slot].z) > 4.75,
    )
    const shot: Shot =
      swing.shot === 'Smash'
        ? b.y >= 1.1
          ? 'Smash'
          : 'Drive'
        : (swing.aim ? Math.abs(swing.aim.z) < 3.2 : bothDeep)
          ? 'Drop'
          : 'Clear'
    this.setFeedback(winner, result)
    this.strike(winner, shot, swing.x, swing.z, swing.aim, quality)
    return true
  }

  private returnShuttle() {
    const duration = this.gameBreak ? 2.6 : this.free ? 2 : 1.65
    const fly = 1.1
    const p = clamp((this.time - (duration - fly)) / fly, 0, 1)
    if (p > 0) {
      const from = this.returnFrom,
        to = this.serveBall(),
        e = p * p * (3 - 2 * p)
      Object.assign(this.ball, {
        x: from.x + (to.x - from.x) * e,
        y: from.y + (to.y - from.y) * e + Math.sin(Math.PI * p) * 1.2,
        z: from.z + (to.z - from.z) * e,
        vx: 0,
        vy: 0,
        vz: 0,
      })
    }
    if (this.time >= duration) {
      Object.assign(this.ball, shuttle(), this.serveBall())
      this.phase = 'Ready'
      this.time = this.flight = this.power = 0
      this.message = this.feedback = ''
      this.doubles.feedbackByPlayer.fill('')
      this.forecast = null
      this.out = false
    }
  }
}
