import RAPIER from '@dimforge/rapier3d-compat'

export const targets = [
  [1.95, 2],
  [-2, 5.4],
  [0.6, 3.1],
  [2.1, 5.65],
  [-1.9, 1.45],
  [0, 4.6],
]
export async function movement() {
  await RAPIER.init()
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 })
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .lockRotations()
      .enabledTranslations(true, false, true),
  )
  world.createCollider(
    RAPIER.ColliderDesc.cylinder(0.3, 0.49).setFriction(0),
    body,
  )
  for (const side of [-1, 1]) {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.1, 1, 4).setTranslation(
        3.15 * side,
        0,
        3.35,
      ),
    )
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(4, 1, 0.1).setTranslation(
        0,
        0,
        3.35 + 3.45 * side,
      ),
    )
  }
  let elapsed = 0
  return {
    reset() {
      elapsed = 0
      body.setTranslation({ x: 0, y: 0, z: 4.6 }, true)
      body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    },
    step(dt: number, x: number, z: number, automaticDepth?: number) {
      elapsed += dt
      while (elapsed >= world.timestep) {
        const v = body.linvel()
        const depth =
          automaticDepth === undefined
            ? z
            : Math.max(
                -1,
                Math.min(1, (automaticDepth - body.translation().z) * 2),
              )
        const rate = 3.45 / Math.max(1, Math.hypot(x, depth))
        body.setLinvel(
          {
            x: v.x + (x * rate - v.x) * 0.26,
            y: 0,
            z: v.z + (depth * rate - v.z) * 0.26,
          },
          true,
        )
        world.step()
        elapsed -= world.timestep
      }
      return body.translation()
    },
  }
}
