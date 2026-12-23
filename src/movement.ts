import { seated, full, type Sport } from './sport.ts'
import RAPIER from '@dimforge/rapier3d-compat'
import { dt } from './flight.ts'
import { courtFor, sign, wheelchair, type Side } from './rules.ts'
export const targets = [
  [1.95, 2],
  [-2, 5.4],
  [0.6, 3.1],
  [2.1, 5.65],
  [-1.9, 1.45],
  [0, 4.6],
]
const chair = () => ({ x: 0, z: 0, yaw: 0, speed: 0, left: 0, right: 0 })
export type Chair = ReturnType<typeof chair>
export const clamp = (v: number, lo = -1, hi = 1) =>
  Math.min(hi, Math.max(lo, v))
// Keep the original 60 Hz acceleration/braking curve at the 120 Hz timestep.
const inputResponse = 1 - Math.pow(1 - 0.26, dt * 60)
function inputVelocity(current: number, desired: number) {
  const next = current + (desired - current) * inputResponse
  return desired === 0 && Math.abs(next) < 0.001 ? 0 : next
}
export async function movement(players: 2 | 4 = 2) {
  await RAPIER.init()
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 })
  world.timestep = dt
  const doubles = players === 4
  const sideOf = (slot: number): Side => (slot < players / 2 ? 0 : 1)
  const chairs = Array.from({ length: players }, chair)
  const colliders: RAPIER.Collider[] = []
  const bodies = chairs.map(() => {
    const b = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .lockRotations()
        .enabledTranslations(true, false, true),
    )
    colliders.push(
      world.createCollider(
        RAPIER.ColliderDesc.cylinder(0.3, wheelchair.radius).setFriction(0),
        b,
      ),
    )
    return b
  })
  const walls = [1, -1].map((s) => {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(4, 1, 0.1).setTranslation(0, 0, 6.8 * s),
    )
    return world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.1, 1, 7).setTranslation(s * 3.15, 0, 0),
    )
  })
  const center = world.createCollider(RAPIER.ColliderDesc.cuboid(4, 1, 0.01))
  let sport: Sport = 'WH1',
    court = wheelchair
  let elapsed = 0,
    match = false
  function reset(
    singles = false,
    server: Side = 0,
    kind: Sport = 'WH1',
    service = 1,
  ) {
    sport = kind
    court = courtFor(kind)
    for (const collider of colliders) collider.setRadius(court.radius)
    elapsed = 0
    match = singles && !doubles
    center.setHalfExtents({
      x: 4,
      y: 1,
      z: match ? Math.max(0.01, court.short) : 0.01,
    })
    for (const i of [0, 1] as const) {
      walls[i].setTranslation({
        x: sign(i) * ((match ? court.half : 3.05) + 0.1),
        y: 0,
        z: 0,
      })
    }
    for (let i = 0; i < players; i++) {
      const side = sideOf(i)
      const z = sign(side) * (match && server === side ? 4 : 4.6)
      const x = doubles
        ? sign(side) * (i % 2 === 0 ? -0.9 : 0.9)
        : match && full(kind)
          ? sign(side) * service * 1.12
          : 0
      Object.assign(chairs[i], chair(), { x, z })
      bodies[i].setTranslation({ x, y: 0, z }, true)
      bodies[i].setLinvel({ x: 0, y: 0, z: 0 }, true)
    }
  }
  const velocity = { x: 0, y: 0, z: 0 }
  function drive(i: number, x: number, z: number, steered = !doubles && i === 1) {
    if (Math.abs(z) < 0.07) z = 0
    if (Math.abs(x) < 0.07) x = 0
    if (!seated(sport)) steered = false
    const c = chairs[i],
      s = sign(sideOf(i)),
      len = Math.hypot(x, z)
    // Manual controls keep the chair facing the net, with the original sideways lean.
    let target = steered
      ? len > 0.04
        ? Math.atan2(-x * s, -z * s)
        : 0
      : clamp(-x * s * 0.55, -0.5, 0.5)
    let direction = 1
    if (steered && Math.abs(target) > Math.PI / 2) {
      target -= Math.sign(target) * Math.PI
      direction = -1
    }
    if (steered && Math.abs(target - c.yaw) > Math.PI * 0.501 && len > 0.04) {
      target -= Math.sign(target - c.yaw) * Math.PI
      direction *= -1
    }
    target = clamp(target, -1.87, 1.87)
    const turn = clamp((target - c.yaw) * 11, -6, 6) * dt
    c.yaw += turn
    const forwardX = -Math.sin(c.yaw) * s
    const forwardZ = -Math.cos(c.yaw) * s
    let roll: number
    if (steered) {
      const desired =
        direction *
        Math.min(1, len) *
        3.65 *
        Math.max(0, Math.cos(target - c.yaw))
      c.speed += clamp(desired - c.speed, -13 * dt, 13 * dt)
      roll = c.speed
      velocity.x = forwardX * roll
      velocity.z = forwardZ * roll
    } else {
      // Manual translation follows court axes; yaw and wheel turn are visual.
      const current = bodies[i].linvel()
      const rate = (seated(sport) ? 3.45 : 4.35) / Math.max(1, len)
      velocity.x = inputVelocity(current.x, x * rate)
      velocity.z = inputVelocity(current.z, z * rate)
      roll = velocity.x * forwardX + velocity.z * forwardZ
      c.speed = (roll < 0 ? -1 : 1) * Math.hypot(velocity.x, velocity.z)
    }
    bodies[i].setLinvel(velocity, true)
    c.left += (-roll * dt + 0.365 * turn) / 0.32
    c.right += (-roll * dt - 0.365 * turn) / 0.32
  }
  function integrate() {
    world.step()
    for (let i = 0; i < players; i++) {
      const v = bodies[i].translation(),
        c = chairs[i],
        r = court.radius
      const limit = (match ? court.half : 3.05) - r
      c.x = clamp(v.x, -limit, limit)
      c.z =
        sign(sideOf(i)) *
        clamp(
          Math.abs(v.z),
          (match ? Math.max(0.01, court.short) : 0.01) + r,
          6.7 - r,
        )
    }
  }
  return {
    reset,
    chairs,
    drive,
    integrate,
    dispose: () => world.free(),
    step(time: number, x: number, z: number, automaticDepth?: number) {
      elapsed += time
      while (elapsed >= dt) {
        drive(
          0,
          x,
          automaticDepth === undefined
            ? z
            : clamp((automaticDepth - chairs[0].z) * 2),
        )
        integrate()
        elapsed -= dt
      }
      return chairs[0]
    },
  }
}
export type Rig = Awaited<ReturnType<typeof movement>>
