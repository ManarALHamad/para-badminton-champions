import { shoulder, maxHeight, type Sport } from './sport.ts'
import { type Position, type Side, sign } from './rules.ts'

export const dt = 1 / 120
export const shots = [
  'Serve',
  'Smash',
  'Clear',
  'Drop',
  'Drive',
  'Defense',
] as const
export type Shot = (typeof shots)[number]
export const strokes = {
  Serve: { time: 1.52, depth: 4.95, swing: 0.4, arc: 1.7, pitch: 1.15 },
  Smash: { time: 0.65, depth: 4.55, swing: 0.23, arc: 2.52, pitch: 0.77 },
  Clear: { time: 1.89, depth: 6.14, swing: 0.46, arc: 2.2, pitch: 1.34 },
  Drop: { time: 1.15, depth: 2.52, swing: 0.36, arc: 1.22, pitch: 1.72 },
  Drive: { time: 0.91, depth: 5.3, swing: 0.27, arc: 1.5, pitch: 1.01 },
  Defense: { time: 1.72, depth: 5.53, swing: 0.5, arc: 2, pitch: 1.49 },
}
export const shuttle = () => ({ x: 0, y: 0.8, z: 0, vx: 0, vy: 0, vz: 0 })
export type Bird = ReturnType<typeof shuttle>
export function advance(b: Bird) {
  const { x, y, z } = b
  const drag =
    1 - 0.135 * Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz) * dt
  b.vx *= drag
  b.vy = b.vy * drag - 9.81 * dt
  b.vz *= drag
  b.x += b.vx * dt
  b.y += b.vy * dt
  b.z += b.vz * dt
  if (z * b.z <= 0 && z !== b.z && z !== 0) {
    const t = z / (z - b.z),
      height = y + t * (b.y - y)
    const offset = Math.abs(x + t * (b.x - x))
    if (
      height < 1.525 + 0.025 * (offset / 3.05) ** 2 + 0.013 ||
      offset > 3.05
    ) {
      b.x = x + t * (b.x - x)
      b.z = 0
      b.y = height
      return 'Net'
    }
  }
  if (b.y <= 0.013) {
    const t = (y - 0.013) / (y - b.y)
    b.x = x + t * (b.x - x)
    b.z = z + t * (b.z - z)
    b.y = 0.013
    return 'Floor'
  }
  return null
}
// Solve in the shot's vertical plane, using the same quadratic drag as flight.
// Fixed flight time and landing range give two constraints on launch velocity.
function integrate(speed: number, lift: number, steps: number) {
  let x = 0,
    y = 0
  for (let i = 0; i < steps; i++) {
    const drag = 1 - 0.135 * Math.sqrt(speed * speed + lift * lift) * dt
    speed *= drag
    lift = lift * drag - 9.81 * dt
    x += speed * dt
    y += lift * dt
  }
  return { x, y }
}
export function launch(
  b: Bird,
  shot: Shot,
  target: Position,
  quality = 1,
  extraLift = 0,
) {
  const dx = target.x - b.x,
    dz = target.z - b.z,
    distance = Math.hypot(dx, dz)
  const steps = Math.round(
    (strokes[shot].time + 0.18 * (1 - quality) + extraLift) / dt,
  )
  const t = steps * dt
  let speed = Math.expm1(0.135 * distance) / (0.135 * t),
    lift = t * 5 - b.y / t
  for (let i = 0; i < 7; i++) {
    const a = integrate(speed, lift, steps),
      u = integrate(speed + 0.01, lift, steps),
      v = integrate(speed, lift + 0.01, steps)
    const ex = distance - a.x,
      ey = 0.013 - b.y - a.y
    if (Math.abs(ex) + Math.abs(ey) < 0.0001) break
    const det = (u.x - a.x) * (v.y - a.y) - (u.y - a.y) * (v.x - a.x)
    speed += (0.01 * (ex * (v.y - a.y) - ey * (v.x - a.x))) / det
    lift += (0.01 * (ey * (u.x - a.x) - ex * (u.y - a.y))) / det
  }
  b.vx = (speed * dx) / distance
  b.vz = (speed * dz) / distance
  b.vy = lift
  return Math.hypot(speed, lift)
}
export function predict(b: Bird, sport: Sport = 'WH1') {
  const p = { ...b }
  let intercept = { x: p.x, y: p.y, z: p.z, time: 0 },
    event: ReturnType<typeof advance> = null
  for (let i = 1; i < 600; i++) {
    event = advance(p)
    if (
      !intercept.time &&
      p.vy < 0 &&
      p.y <= 1.68 &&
      Math.abs(p.z) >= (sport.startsWith('WH') ? 1.93 : 0.46) &&
      p.z * p.vz > 0
    )
      intercept = { x: p.x, y: p.y, z: p.z, time: i * dt }
    if (event) break
  }
  return { landing: p, intercept, event }
}
// Reach envelope of the shoulder, arm and racket. The head tracks the
// incoming cork during an active swing, limited to the actual extension.
export function contact(
  b: Bird,
  p: Position,
  side: Side,
  sport: Sport = 'WH1',
) {
  const s = sign(side),
    forward = (p.z - b.z) * s
  if (
    b.z * s <= 0 ||
    b.vz * s <= 0 ||
    forward < -0.28 ||
    b.y < 0.28 ||
    b.y > maxHeight(sport)
  )
    return false
  const dx = b.x - p.x - 0.12 * s,
    dy = b.y - Math.min(shoulder(sport), b.y + 0.78),
    dz = forward - 0.08
  const extension = Math.sqrt(dx * dx + dy * dy + dz * dz)
  const headDistance = Math.max(0, extension - 1.16)
  return headDistance <= 0.13
}
export function timing(delta: number, window: number) {
  return Math.abs(delta) <= 0.063 * window
    ? 'Perfect'
    : Math.abs(delta) <= 0.145 * window
      ? 'Good'
      : delta < 0
        ? 'Early'
        : 'Late'
}
