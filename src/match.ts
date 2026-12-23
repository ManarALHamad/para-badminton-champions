import { full, seated, serveHeight, stature, type Sport } from './sport.ts'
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
import {
  validLanding,
  serviceSign,
  legalService,
  other,
  Score,
  sign,
  courtFor,
  type Position,
  type Side,
} from './rules.ts'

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
  // Where the player pointed the shot, in the same court coordinates as the ball.
  private swingAim: Position | null = null
  delay = 0
  cooldown = 0
  out = false
  cue = false
  switched = false
  random: () => number
  effect: (name: Effect) => void
  // Free-roam rooms: whole-court movement, no resets, serve whenever you are ready.
  readonly free: boolean
  readonly sport: Sport
  private returnFrom = { x: 0, y: 0, z: 0 }
  // Training: free-roam play against the AI with a rally counter, no match end.
  training = false
  rally = 0
  lastRally = 0
  best = 0
  constructor(
    rig: Rig,
    level: Difficulty,
    quick: boolean,
    effect: (name: Effect) => void,
    random = Math.random,
    pvp = false,
    free = false,
    sport: Sport = 'WH1',
  ) {
    this.rig = rig
    this.free = free
    this.sport = sport
    if (free) rig.reset(false, 0, sport)
    this.score = new Score(quick)
    this.random = random
    this.bot = pvp ? null : new Opponent(level, random, sport)
    this.effect = effect
    this.prepare()
  }
  // Turn this into an endless practice game against the AI on the open court.
  practice() {
    this.training = true
    this.score.endless = true
    if (this.bot) this.bot.wide = true
  }
  // Free rooms are more forgiving about swing timing.
  private scale(window: number) {
    return this.free ? window * 1.5 : window
  }
  prepare() {
    const s = this.score.server
    this.rally = 0
    if (!this.free)
      this.rig.reset(true, s, this.sport, serviceSign(this.score.points[s]))
    this.bot?.recover()
    if (s && this.bot) this.bot.state = 'Serve'
    Object.assign(this.ball, shuttle(), this.serveBall())

    this.forecast = null
    this.feedback = ''
    this.message = ''
    this.power = 0
    this.pending = null
    this.flight = 0
    this.time = 0
    this.cooldown = 0
  }
  private serveBall() {
    const s = this.score.server
    if (!this.free)
      return {
        x: this.rig.chairs[s].x + sign(s) * 0.46,
        y: serveHeight(this.sport),
        z: sign(s) * 3.36,
      }
    const chair = this.rig.chairs[s]
    return {
      x: chair.x + sign(s) * 0.46,
      y: serveHeight(this.sport),
      z: sign(s) * Math.max(0.1, Math.abs(chair.z) - 0.64),
    }
  }
  award(winner: Side, reason: string) {
    this.switched = this.score.award(winner)
    this.lastRally = this.rally
    this.best = Math.max(this.best, this.rally)
    if (this.free) {
      this.returnFrom = { x: this.ball.x, y: this.ball.y, z: this.ball.z }
    }
    const name = this.bot ? (winner ? 'Alex' : 'You') : winner ? 'Red' : 'Blue'
    this.message =
      name +
      ' +1 · ' +
      reason +
      (this.training ? ' · ' + this.rally + ' shots' : '') +
      (this.switched ? ' · Change ends' : '')
    this.time = 0
    this.phase = this.score.winner === null ? 'Point' : 'Result'
    this.effect(this.phase === 'Result' && winner === 0 ? 'victory' : 'point')
  }
  strike(
    side: Side,
    shot: Shot,
    x: number,
    quality: number,
    depthAim = 0,
    point: Position | null = null,
  ) {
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
            x:
              s *
              (aim * (shot === 'Serve' ? 0.62 : this.free ? 1.8 : 1.02) +
                noise() * error),
            z:
              s *
              (-strokes[shot].depth +
                noise() * error +
                (shot === 'Serve' ? clamp(depthAim) * 1.12 : 0)),
          }
    if (this.free && side === 1 && this.bot && shot !== 'Serve') target.x *= 1.6
    if (this.free && !point && !(side === 1 && this.bot) && shot !== 'Serve') {
      // Stick or key aim: forward shortens the shot, back lengthens it.
      const depth = clamp(strokes[shot].depth + depthAim * 1.6, 1.5, 6.3)
      target.z = -s * (depth + noise() * error * 0.4)
    }
    if (full(this.sport) && !this.free) {
      if (shot === 'Serve')
        target.x =
          -s *
          serviceSign(this.score.points[side]) *
          clamp(
            1.22 - aim * serviceSign(this.score.points[side]) * 0.69,
            0.36,
            2.2,
          )
      else target.x *= 1.52
    }
    if (!seated(this.sport) && shot === 'Drop') target.z -= s * 0.85
    // Pointed shot: land near the aimed spot (poor timing spreads it). Serves in
    // matches keep their legal diagonal.
    if (point && !(side === 1 && this.bot) && (this.free || shot !== 'Serve')) {
      const court = courtFor(this.sport, this.free)
      const reach = error * 0.6,
        half = this.free ? 2.5 : court.half - 0.08
      target.x = clamp(point.x + noise() * reach, -half, half)
      target.z =
        -s *
        clamp(
          Math.abs(point.z) + noise() * reach,
          Math.max(0.9, court.short + 0.07),
          shot === 'Serve' ? 5.8 : this.free ? 6.3 : court.long - 0.1,
        )
    }
    let speed = launch(b, shot, target, quality)
    let f = predict(b, this.sport)
    // Lower contacts need more lift. A well timed stroke can still skim the tape.
    if (quality >= 0.8 && shot !== 'Serve') {
      for (let lift = 0.065; f.event === 'Net' && lift <= 0.52; lift += 0.065) {
        speed = launch(b, shot, target, quality, lift)
        f = predict(b, this.sport)
      }
    }
    if (
      shot === 'Serve' &&
      !this.free &&
      !legalService(
        this.rig.chairs[side],
        opponent,
        side,
        b.y + 0.08 * stature(this.sport),
        b.vy,
        !player.speed && !rival.speed,
        b.y < (seated(this.sport) ? 1.01 : 1.35 * stature(this.sport)),
        this.sport,
        this.score.points[side],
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
    this.rally++
    this.strokesPlayed++
    this.flight = 0
    this.pending = null
    if (side === 0 || !this.bot)
      this.power = Math.min(100, Math.round(speed * 3.7))
    this.forecast = f
    this.out =
      f.event === 'Net' ||
      !validLanding(
        f.landing,
        this.receiver,
        shot === 'Serve',
        this.sport,
        this.score.points[side],
        this.free,
        this.score.end,
      )
    // Assisted returns must use the same court width as the active mode.
    if (side === 0) {
      this.bot?.watch(f, this.out)
      this.goal = { x: 0, z: 4.42 }
      if (!this.bot) this.guestGoal = approach(f.intercept, 1, this.sport, this.free)
    } else {
      this.bot?.recover()
      this.goal = approach(f.intercept, 0, this.sport, this.free)
      if (!this.bot) this.guestGoal = { x: 0, z: -4.42 }
    }
    this.effect(shot)
  }
  press(
    shot: Shot | null,
    assist: Assistance,
    x: number,
    depthAim = 0,
    aim: Position | null = null,
  ) {
    this.pressFor(0, shot, assist, x, depthAim, aim)
  }
  pressFor(
    side: Side,
    shot: Shot | null,
    assist: Assistance,
    x: number,
    depthAim = 0,
    aim: Position | null = null,
  ) {
    if (side === 1 && this.bot) return
    if (this.phase === 'Ready' && this.score.server === side) {
      this.feedback = 'Serve'
      // Light serves land short, heavy serves land deep.
      this.strike(
        side,
        'Serve',
        x,
        1,
        this.free ? (shot === 'Smash' ? -0.7 : 0.6) : depthAim,
        aim,
      )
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
    // Free rooms buffer an early press: the swing fires when the shuttle arrives
    // and counts as a Good hit, so network lag and eager taps are never wasted.
    const window = this.scale(assist.window)
    const early = this.free && this.pressDelta < -0.29 * window
    const wait = this.pressDelta
    if (early) this.pressDelta = -0.1
    else if (this.pressDelta < -0.29 * window) {
      this.feedback = 'Early'
      this.effect('miss')
      return
    }
    this.pending = this.free
      ? this.pick(side, shot, aim)
      : assist.single || !shot || shot === 'Serve'
        ? Math.abs(this.rig.chairs[other(side)].z) > 4.75
          ? 'Drop'
          : 'Clear'
        : shot
    this.swingX = x
    this.swingAim = aim
    this.swingWindow = window
    this.delay = Math.max(0, -wait - 0.035)
  }
  // Light hit: clear, or a drop when the rival is deep. Heavy hit: smash from a
  // high contact, otherwise a flat drive.
  private pick(side: Side, shot: Shot | null, aim: Position | null): Shot {
    if (shot === 'Smash')
      return this.forecast && this.forecast.intercept.y >= 1.1
        ? 'Smash'
        : 'Drive'
    // Pointed light shot: short spots become drops, deep spots clears.
    if (aim) return Math.abs(aim.z) < 3.2 ? 'Drop' : 'Clear'
    return Math.abs(this.rig.chairs[other(side)].z) > 4.75 ? 'Drop' : 'Clear'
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
    // A queued swing slides the chair under the shuttle in free rooms.
    const auto =
      assist.automatic ||
      assist.single ||
      (this.free && this.pending !== null && this.receiver === side)
    this.rig.drive(
      side,
      auto ? clamp((goal.x - c.x) * 3) : x * s,
      auto || assist.simple ? clamp((goal.z - c.z) * 3) : z * s,
      auto,
    )
  }
  tick(x: number, z: number, assist: Assistance, guest?: MatchInput) {
    if (this.free && this.phase !== 'Rally') {
      // Chairs stay under player control between rallies.
      this.driveHuman(0, x, z, assist)
      if (guest) this.driveHuman(1, guest.x, guest.z, guest.assist)
      else if (this.bot)
        // The AI settles back toward its recovery spot between rallies.
        this.rig.drive(
          1,
          clamp((this.bot.goal.x - this.rig.chairs[1].x) * 3),
          clamp((this.bot.goal.z - this.rig.chairs[1].z) * 3),
        )
      else this.rig.drive(1, 0, 0, false)
      this.rig.integrate()
      // Until the serve, the server holds the shuttle at the racket.
      if (this.phase === 'Countdown' || this.phase === 'Ready') {
        const s = this.score.server,
          c = this.rig.chairs[s]
        Object.assign(this.ball, {
          x: c.x + sign(s) * 0.46,
          y: serveHeight(this.sport),
          z: sign(s) * Math.max(0.1, Math.abs(c.z) - 0.64),
        })
      }
    }
    if (this.phase === 'Countdown') {
      if (this.time >= 3) {
        this.phase = 'Ready'
        this.time = 0
        this.effect('whistle')
      }
      return
    }
    if (this.phase === 'Point' && this.free) {
      // Hold on the result, then fly the shuttle to the next server.
      const pause = 0.9,
        fly = 1.1,
        p = Math.min(1, Math.max(0, (this.time - pause) / fly))
      if (p > 0) {
        const to = this.serveBall(),
          e = p * p * (3 - 2 * p),
          b = this.ball
        b.x = this.returnFrom.x + (to.x - this.returnFrom.x) * e
        b.z = this.returnFrom.z + (to.z - this.returnFrom.z) * e
        b.y =
          this.returnFrom.y +
          (to.y - this.returnFrom.y) * e +
          Math.sin(Math.PI * p) * 1.2
        b.vx = b.vy = b.vz = 0
      }
      if (this.time >= pause + fly) {
        this.prepare()
        this.phase = 'Ready'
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
        validLanding(
          b,
          this.receiver,
          this.lastShot === 'Serve',
          this.sport,
          this.score.points[this.hitBy],
          this.free,
          this.score.end,
        )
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
      if (choice && contact(b, p, 1, this.sport)) {
        this.strike(1, choice, 0, ai.quality())
        return
      }
    } else {
      if (!this.out && !this.cue && this.flight >= f.intercept.time - 0.32) {
        this.cue = true
        this.effect('incoming')
      }
      if (this.pending && this.delay <= 0) {
        if (contact(b, p, this.receiver, this.sport)) {
          this.feedback = timing(
            this.pressDelta,
            ai ? this.scale(assist.window) : this.swingWindow,
          )
          const q =
            this.feedback === 'Perfect'
              ? 1
              : this.feedback === 'Good'
                ? 0.85
                : 0.55
          this.strike(
            this.receiver,
            this.pending,
            ai ? x : this.swingX,
            q,
            0,
            this.swingAim,
          )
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
      b.y < (seated(this.sport) ? 1.45 : 1.79 * stature(this.sport))
    )
      this.award(this.hitBy, 'Body contact')
  }
}
