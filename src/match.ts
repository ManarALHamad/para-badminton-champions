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
import { Opponent, approach, type Difficulty } from './opponent.ts'
import { inCourt, legalService, other, Score, sign, type Side } from './rules.ts'

export type Effect =
  | 'ground'
  | 'net'
  | 'whistle'
  | 'point'
  | 'victory'
  | 'incoming'
  | 'miss'
  | Shot
export type Assistance = {
  automatic: boolean
  simple: boolean
  single: boolean
  window: number
}
export type MatchInput = { x: number; z: number; assist: Assistance }
export type Phase = 'Countdown' | 'Ready' | 'Rally' | 'Point' | 'Result'
export class Match {
  phase: Phase = 'Countdown'
  score: Score
  readonly bot: Opponent | null
  rig: Rig
  ball = shuttle()
  forecast: ReturnType<typeof predict> | null = null
  receiver: Side = 1
  goal = { x: 0, z: 4.4 }
  private guestGoal = { x: 0, z: -4.42 }
  time = 0
  flight = 0
  elapsed = 0
  message = ''
  feedback = ''
  power = 0
  lastShot: Shot = 'Serve'
  strokesPlayed = 0
  hitBy: Side = 0
  contactPoint = { x: 0, y: 0, z: 0 }
  pending: Shot | null = null
  pressDelta = 0
  private swingX = 0
  private swingWindow = 1
  delay = 0
  cooldown = 0
  out = false
  cue = false
  switched = false
  random: () => number
  effect: (name: Effect) => void
  constructor(
    rig: Rig,
    level: Difficulty,
    quick: boolean,
    effect: (name: Effect) => void,
    random = Math.random,
    pvp = false,
  ) {
    this.rig = rig
    this.score = new Score(quick)
    this.random = random
    this.bot = pvp ? null : new Opponent(level, random)
    this.effect = effect
    this.prepare()
  }
  prepare() {
    const s = this.score.server
    this.rig.reset(true, s)
    this.bot?.recover()
    if (s && this.bot) this.bot.state = 'Serve'
    Object.assign(this.ball, shuttle(), {
      x: sign(s) * 0.46,
      y: 0.78,
      z: sign(s) * 3.36,
    })
    this.forecast = null
    this.feedback = ''
    this.message = ''
    this.power = 0
    this.pending = null
    this.flight = 0
    this.time = 0
    this.cooldown = 0
  }
  award(winner: Side, reason: string) {
    this.switched = this.score.award(winner)
    const name = this.bot ? (winner ? 'Alex' : 'You') : (winner ? 'Red' : 'Blue')
    this.message =
      name + ' +1 · ' + reason + (this.switched ? ' · Change ends' : '')
    this.time = 0
    this.phase = this.score.winner === null ? 'Point' : 'Result'
    this.effect(this.phase === 'Result' && winner === 0 ? 'victory' : 'point')
  }
  strike(side: Side, shot: Shot, x: number, quality: number, depthAim = 0) {
    const b = this.ball,
      [player, rival] = this.rig.chairs,
      s = sign(side),
      opponent = this.rig.chairs[other(side)]
    const error = (1 - quality) * 1.65
    const noise = () => this.random() * 2 - 1
    const aim = Math.abs(x) > 0.15 ? clamp(x) : opponent.x * s > 0 ? -1 : 1
    const target =
      side === 1 && this.bot
        ? this.bot.aim(shot, player)
        : {
            x: s * (aim * (shot === 'Serve' ? 0.62 : 1.02) + noise() * error),
            z:
              s *
              (-strokes[shot].depth + noise() * error +
                (shot === 'Serve' ? clamp(depthAim) * 1.12 : 0)),
          }
    let speed = launch(b, shot, target, quality)
    let f = predict(b)
    // Lower contacts need more lift. A well timed stroke can still skim the tape.
    if (quality >= 0.8 && shot !== 'Serve') {
      for (let lift = 0.065; f.event === 'Net' && lift <= 0.52; lift += 0.065) {
        speed = launch(b, shot, target, quality, lift)
        f = predict(b)
      }
    }
    if (
      shot === 'Serve' &&
      !legalService(
        this.rig.chairs[side],
        opponent,
        side,
        b.y + 0.09,
        b.vy,
        !player.speed && !rival.speed,
        b.y < 1.01,
      )
    ) {
      this.award(other(side), 'Service fault')
      return
    }
    this.phase = 'Rally'
    this.receiver = other(side)
    this.hitBy = side
    this.cue = false
    this.contactPoint.x = b.x
    this.contactPoint.y = b.y
    this.contactPoint.z = b.z
    this.lastShot = shot
    this.strokesPlayed++
    this.flight = 0
    this.pending = null
    if (side === 0 || !this.bot) this.power = Math.min(100, Math.round(speed * 3.7))
    this.forecast = f
    this.out =
      f.event === 'Net' || !inCourt(f.landing, this.receiver, shot === 'Serve')
    if (side === 0) {
      this.bot?.watch(f, this.out)
      this.goal = { x: 0, z: 4.42 }
      if (!this.bot) this.guestGoal = approach(f.intercept, 1)
    } else {
      this.bot?.recover()
      this.goal = approach(f.intercept, 0)
      if (!this.bot) this.guestGoal = { x: 0, z: -4.42 }
    }
    this.effect(shot)
  }
  press(shot: Shot | null, assist: Assistance, x: number, depthAim = 0) {
    this.pressFor(0, shot, assist, x, depthAim)
  }
  pressFor(
    side: Side,
    shot: Shot | null,
    assist: Assistance,
    x: number,
    depthAim = 0,
  ) {
    if (side === 1 && this.bot) return
    if (this.phase === 'Ready' && this.score.server === side) {
      this.feedback = 'Serve'
      this.strike(side, 'Serve', x, 1, depthAim)
      return
    }
    if (
      this.phase !== 'Rally' ||
      this.receiver !== side ||
      this.cooldown > 0 ||
      !this.forecast ||
      this.pending
    )
      return
    this.pressDelta = this.flight - this.forecast.intercept.time
    this.cooldown = 0.22
    if (this.pressDelta < -0.29 * assist.window) {
      this.feedback = 'Early'
      this.effect('miss')
      return
    }
    this.pending =
      assist.single || !shot || shot === 'Serve'
        ? Math.abs(this.rig.chairs[other(side)].z) > 4.75
          ? 'Drop'
          : 'Clear'
        : shot
    this.swingX = x
    this.swingWindow = assist.window
    this.delay = Math.max(0, -this.pressDelta - 0.035)
  }
  // Each input is local to its player: positive X is right, negative Z is forward.
  step(
    seconds: number,
    x: number,
    z: number,
    assist: Assistance,
    guest?: MatchInput,
  ) {
    this.elapsed += seconds
    while (this.elapsed >= dt && this.phase !== 'Result') {
      this.elapsed -= dt
      this.time += dt
      this.tick(x, z, assist, guest)
    }
  }
  private driveHuman(side: Side, x: number, z: number, assist: Assistance) {
    const c = this.rig.chairs[side]
    const goal = side === 0 ? this.goal : this.guestGoal
    const s = sign(side)
    const auto = assist.automatic || assist.single
    this.rig.drive(
      side,
      auto ? clamp((goal.x - c.x) * 3) : x * s,
      auto || assist.simple ? clamp((goal.z - c.z) * 3) : z * s,
      auto,
    )
  }
  tick(x: number, z: number, assist: Assistance, guest?: MatchInput) {
    if (this.phase === 'Countdown') {
      if (this.time >= 3) {
        this.phase = 'Ready'
        this.time = 0
        this.effect('whistle')
      }
      return
    }
    if (this.phase === 'Point') {
      if (this.time > (this.switched ? 2.6 : 1.65)) {
        this.prepare()
        this.phase = 'Ready'
      }
      return
    }
    if (this.phase === 'Ready') {
      if (this.bot && this.score.server === 1 && this.time > 0.98)
        this.strike(1, 'Serve', 0, 1)
      return
    }
    const [player, rival] = this.rig.chairs,
      b = this.ball,
      f = this.forecast!,
      ai = this.bot
    this.flight += dt
    this.cooldown -= dt
    this.delay -= dt
    this.driveHuman(0, x, z, assist)
    if (ai) {
      const wait = ai.state === 'Read' || ai.state === 'Leave'
      this.rig.drive(
        1,
        wait ? 0 : clamp((ai.goal.x - rival.x) * 3),
        wait ? 0 : clamp((ai.goal.z - rival.z) * 3),
      )
    } else if (guest) {
      this.driveHuman(1, guest.x, guest.z, guest.assist)
    } else {
      this.rig.drive(1, 0, 0, false)
    }
    this.rig.integrate()
    const event = advance(b)
    if (event) {
      if (this.pending) this.feedback = 'Late'
      this.effect(event === 'Net' ? 'net' : 'ground')
      const valid =
        event === 'Floor' &&
        inCourt(b, this.receiver, this.lastShot === 'Serve')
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
    const p = this.rig.chairs[this.receiver]
    if (ai && this.receiver === 1) {
      const choice = ai.decide(this.flight, b.y, player)
      if (choice && contact(b, p, 1)) {
        this.strike(1, choice, 0, ai.quality())
        return
      }
    } else {
      if (!this.out && !this.cue && this.flight >= f.intercept.time - 0.32) {
        this.cue = true
        this.effect('incoming')
      }
      if (this.pending && this.delay <= 0) {
        if (contact(b, p, this.receiver)) {
          this.feedback = timing(
            this.pressDelta,
            ai ? assist.window : this.swingWindow,
          )
          const q =
            this.feedback === 'Perfect'
              ? 1
              : this.feedback === 'Good'
                ? 0.85
                : 0.55
          this.strike(this.receiver, this.pending, ai ? x : this.swingX, q)
          return
        }
        if (this.flight > f.intercept.time + 0.21 || this.delay < -0.18) {
          this.feedback =
            this.flight > f.intercept.time + 0.12 ? 'Late' : 'Out of reach'
          this.pending = null
          this.effect('miss')
        }
      }
    }
    if (
      Math.abs(b.z - p.z) < 0.24 &&
      Math.abs(b.x - p.x) < (b.y < 0.68 ? 0.4 : 0.21) &&
      b.y < 1.45
    )
      this.award(this.hitBy, 'Body contact')
  }
}
