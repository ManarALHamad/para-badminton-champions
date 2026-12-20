import { full, seated, type Sport } from './sport.ts'
import { type Shot, type predict, strokes } from './flight.ts'
import { type Position, sign, type Side } from './rules.ts'
import { clamp } from './movement.ts'
export type Difficulty = 'Easy' | 'Medium' | 'Hard'
const tuning = {
  Easy: { reaction: 0.45, error: 0.49, aim: 0.69, read: 0.32, judgment: 0.24 },
  Medium: {
    reaction: 0.27,
    error: 0.29,
    aim: 0.45,
    read: 0.65,
    judgment: 0.135,
  },
  Hard: { reaction: 0.16, error: 0.13, aim: 0.3, read: 0.91, judgment: 0.068 },
}
export function approach(
  target: Position,
  s: Side,
  sport: Sport = 'WH1',
  wide = false,
) {
  const w = wide ? 2.5 : full(sport) ? 2.26 : 1.04
  return {
    x: clamp(target.x - 0.12 * sign(s), -w, w),
    z:
      sign(s) *
      clamp(Math.abs(target.z) + 0.55, seated(sport) ? 2.53 : 0.64, 6.1),
  }
}
export class Opponent {
  state: 'Serve' | 'Recover' | 'Read' | 'Attack' | 'Defend' | 'Leave' =
    'Recover'
  goal = { x: 0, z: -4.34 }
  reaction = 0
  swingTime = 0
  level: (typeof tuning)[Difficulty]
  random: () => number
  sport: Sport
  // Free-roam practice: the AI covers the whole court width.
  wide = false
  constructor(level: Difficulty, random: () => number, sport: Sport = 'WH1') {
    this.sport = sport
    this.level = tuning[level]
    this.random = random
  }
  recover() {
    this.state = 'Recover'
    this.goal.x = 0
    this.goal.z = -4.34
  }
  watch(f: ReturnType<typeof predict>, out: boolean) {
    const p = this.level,
      noise = () => this.random() * 2 - 1
    this.reaction = p.reaction * (1 + noise() * 0.22)
    this.swingTime = f.intercept.time + noise() * p.error * 0.28
    this.state = (
      out ? this.random() < p.read : this.random() < p.judgment * 0.6
    )
      ? 'Leave'
      : 'Read'
    this.goal = approach(f.intercept, 1, this.sport, this.wide)
    this.goal.x += noise() * p.error
    this.goal.z += noise() * p.error
  }
  decide(time: number, height: number, player: Position): Shot | null {
    if (this.state === 'Read' && time >= this.reaction)
      this.state = height < 1.2 || this.goal.z > -3 ? 'Defend' : 'Attack'
    if (
      (this.state !== 'Attack' && this.state !== 'Defend') ||
      time < this.swingTime
    )
      return null
    if (height < 1.15) return 'Defense'
    if (this.random() > this.level.read)
      return this.random() < 0.55 ? 'Clear' : 'Drive'
    if (player.z > 4.86) return 'Drop'
    if (player.z < 3.7) return 'Clear'
    return height > 1.47 ? 'Smash' : this.random() < 0.5 ? 'Drive' : 'Drop'
  }
  quality() {
    return this.random() < this.level.judgment ? 0.57 : 1
  }
  aim(shot: Shot, player: Position) {
    const side = this.random() < this.level.read ? -Math.sign(player.x) : 0
    const noise = () => this.random() * 2 - 1
    return {
      x:
        (side || Math.sign(noise())) * (shot === 'Serve' ? 0.52 : 1.11) +
        noise() * this.level.aim,
      z: strokes[shot].depth + noise() * this.level.aim,
    }
  }
}
