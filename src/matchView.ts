import * as T from 'three'
import { batch, mesh, oval, rod, glowMap } from './geometry'
import type { athlete } from './athlete'
import type { MatchFrame } from './matchFrame'
import { strokes } from './flight'
import { courtFor, serviceSign } from './rules'
import { full, seated } from './sport'
import type { Chair } from './movement'

type Athlete = ReturnType<typeof athlete>
export type Visuals = {
  contrast: boolean
  landing: boolean
  trail: boolean
  dynamic: boolean
  reduced: boolean
}
const up = new T.Vector3(0, 1, 0),
  direction = new T.Vector3(),
  bend = new T.Vector3(),
  arm = new T.Vector3()
const resting = new T.Vector3(0.267, -0.043, -0.287).normalize()
const restBat = new T.Quaternion().setFromEuler(new T.Euler(-0.19, 0, -0.47))
const rotation = new T.Quaternion()
export function pose(a: Athlete, c: Chair, offset: number, angle: number) {
  a.root.position.set(offset + c.x, 0, c.z)
  a.root.rotation.y = angle + c.yaw
  if (a.wheels.length) {
    a.wheels[0].rotation.x = c.left
    a.wheels[1].rotation.x = c.right
  }
  a.pivot.quaternion.identity()
  a.bat.quaternion.copy(restBat)
}
function swing(a: Athlete, m: MatchFrame, offset: number): boolean {
  const ready = m.phase === 'Ready' || m.phase === 'Countdown'
  const stroke = strokes[ready ? 'Serve' : m.lastShot]
  const t = ready ? 0 : m.flight / stroke.swing
  if (t > 1) return false
  const p = ready ? m.ball : m.contactPoint
  direction
    .set(p.x + offset, p.y, p.z)
    .sub(a.root.position)
    .applyAxisAngle(up, -a.root.rotation.y)
    .divideScalar(a.root.scale.x)
    .sub(a.upper.position)
    .sub(a.pivot.position)
  const length = Math.min(0.912, Math.max(0.14, direction.length()))
  direction.normalize()
  // Two-link inverse kinematics from the shoulder through the grip to the cork.
  const along = (length * length + 0.395 ** 2 - 0.522 ** 2) / (2 * length)
  bend
    .set(1, -0.42, 0.15)
    .addScaledVector(direction, -bend.dot(direction))
    .normalize()
  arm
    .copy(direction)
    .multiplyScalar(along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, 0.395 ** 2 - along ** 2)))
  direction.multiplyScalar(length).sub(arm).normalize()
  a.pivot.quaternion.setFromUnitVectors(resting, arm.normalize())
  direction.applyQuaternion(rotation.copy(a.pivot.quaternion).invert())
  a.bat.quaternion.setFromUnitVectors(up, direction)
  const follow = Math.sin(t * Math.PI) * stroke.arc
  a.pivot.rotateX(-follow * 0.38)
  a.bat.rotateX(-follow * 0.56)
  const ease = t * t * (3 - 2 * t)
  a.pivot.quaternion.slerp(rotation.identity(), ease)
  a.bat.quaternion.slerp(restBat, ease)
  return true
}
function bird() {
  const g = new T.Group(),
    ivory = new T.MeshBasicMaterial({ color: 0xfffef0 })
  oval(g, ivory, 0, 0, 0, 0.027, 0.032, 0.027)
  rod(g, '#182645', [0, 0.009, 0], [0, 0.023, 0], 0.028)
  for (let i = 0; i < 16; i++) {
    const x = Math.sin((i * Math.PI) / 8),
      z = Math.cos((i * Math.PI) / 8)
    rod(
      g,
      ivory,
      [x * 0.019, 0.02, z * 0.019],
      [x * 0.057, 0.126, z * 0.057],
      0.0024,
      0.003,
      5,
    )
    const feather = oval(
      g,
      ivory,
      x * 0.052,
      0.112,
      z * 0.052,
      0.011,
      0.041,
      0.005,
    )
    feather.rotation.set(0.33, (i * Math.PI) / 8, 0, 'YXZ')
  }
  mesh(
    g,
    new T.TorusGeometry(0.039, 0.004, 6, 24),
    '#c2ff24',
    0,
    0.074,
    0,
  ).rotation.x = Math.PI / 2
  batch(g, true)
  return g
}
export function matchView(
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  player: Athlete,
  rival: Athlete,
  badges: HTMLElement[],
) {
  let extras: [Athlete, Athlete] | undefined
  const labelPosition = new T.Vector3()
  // Names vary in length; measure a label once per text, not every frame.
  const labelSizes = badges.map(() => ({ text: '', width: 0 }))
  const group = new T.Group(),
    shuttle = bird()
  scene.add(group)
  group.add(shuttle)
  group.visible = false
  const halo = new T.Sprite(
    new T.SpriteMaterial({
      map: glowMap(),
      color: 0xd5ff32,
      transparent: true,
      depthWrite: false,
    }),
  )
  group.add(halo)
  const ring = mesh(
    group,
    new T.RingGeometry(0.22, 0.27, 48),
    new T.MeshBasicMaterial({ color: 0xbfff27 }),
  )
  ring.rotation.x = -Math.PI / 2
  // Aim reticle: where a pointed shot will land.
  const reticle = new T.Group()
  const reticleMaterial = new T.MeshBasicMaterial({
    color: 0xe8ff5a,
    transparent: true,
    opacity: 1,
    depthWrite: false,
  })
  const reticleRing = mesh(
    reticle,
    new T.RingGeometry(0.32, 0.4, 40),
    reticleMaterial,
  )
  reticleRing.rotation.x = -Math.PI / 2
  for (const rotation of [0, Math.PI / 2]) {
    const bar = mesh(reticle, new T.PlaneGeometry(1.0, 0.07), reticleMaterial)
    bar.rotation.set(-Math.PI / 2, 0, rotation)
  }
  reticle.visible = false
  group.add(reticle)
  let aimPoint: { x: number; z: number } | null = null
  let laneOffset = 0
  function setAim(p: { x: number; z: number } | null) {
    aimPoint = p
  }
  const shadow = mesh(
    group,
    new T.PlaneGeometry(0.5, 0.5),
    new T.MeshBasicMaterial({
      color: 0x021024,
      map: glowMap(),
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  const tail = mesh(
    group,
    new T.ConeGeometry(0.035, 1, 8),
    new T.MeshBasicMaterial({
      color: 0xe3ff90,
      transparent: true,
      opacity: 0.47,
      depthWrite: false,
    }),
  )
  const lane = new T.Group()
  group.add(lane)
  const courtPaint = new T.MeshBasicMaterial({
    color: 0x001539,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
  })
  const tint = (x: number, z: number, w: number, h: number) => {
    const plane = mesh(lane, new T.PlaneGeometry(w, h), courtPaint, x, 0.006, z)
    plane.rotation.x = -Math.PI / 2
    return plane
  }
  const unused = tint(-1.535, 0, 3.03, 13.4)
  const front = tint(1.515, 0, 3.07, 3.96)
  const boxes = [tint(1.515, 6.32, 3.07, 0.76), tint(1.515, -6.32, 3.07, 0.76)]
  const edges = [-1, 1].map((s) => tint(s * 2.82, 0, 0.46, 13.4))
  const diagonals = [-1, 1].map((s) => tint(0, s * 4.34, 2.59, 4.72))
  let track = 0,
    depth = 0
  // The local player's own swing, shown the moment they press: a miss still swings.
  let celebration = 0
  let flick = 0
  const flickTime = 0.38
  function punch() {
    flick = flickTime
  }
  function draw(m: MatchFrame, v: Visuals, dt: number, guest = false) {
    const local = guest ? rival : player
    const remote = guest ? player : rival
    const b = m.ball,
      ready = m.phase === 'Ready' || m.phase === 'Countdown'
    if (!group.visible || ready) {
      track = 0
      depth = 0
    }
    group.visible = true
    const end = m.phase === 'Point' && m.switched ? -m.score.end : m.score.end
    const open = Boolean(m.free || m.doubles)
    const court = courtFor(m.sport, open)
    const offset = open ? 0 : court.offset * end
    laneOffset = offset
    const service = ready || (m.lastShot === 'Serve' && m.phase === 'Rally')
    unused.visible = !full(m.sport)
    front.visible = seated(m.sport) || service
    front.scale.x = full(m.sport) ? 5.18 / 3.07 : 1
    front.position.x = full(m.sport) ? 0 : 1.515
    for (const edge of edges)
      edge.visible =
        full(m.sport) || (!seated(m.sport) && service && edge.position.x > 0)
    for (const plane of diagonals) {
      plane.visible = full(m.sport) && service
      plane.position.x =
        -Math.sign(plane.position.z) *
        serviceSign(m.score.points[m.score.server]) *
        1.295 *
        end
    }
    lane.visible = !open
    lane.scale.x = end
    for (const box of boxes) box.visible = seated(m.sport) && service
    const [c, r] = m.rig.chairs
    pose(local, c, offset, 0)
    pose(remote, r, offset, Math.PI)
    celebration = m.phase === 'Result' ? Math.min(1, celebration + dt * 3) : 0
    local.animate(
      dt,
      c.speed,
      c.yaw,
      v.reduced,
      m.score.winner === 0 ? celebration : 0,
    )
    remote.animate(
      dt,
      r.speed,
      r.yaw,
      v.reduced,
      m.score.winner === 1 ? celebration : 0,
    )
    reticle.visible = Boolean(aimPoint && m.phase !== 'Result')
    if (aimPoint) reticle.position.set(aimPoint.x + offset, 0.02, aimPoint.z)
    const doubles = m.doubles && extras
    if (doubles) {
      doubles.forEach((a, i) => {
        const chair = m.rig.chairs[i + 2]
        pose(a, chair, offset, i === 0 ? 0 : Math.PI)
        a.animate(
          dt,
          chair.speed,
          chair.yaw,
          v.reduced,
          m.score.winner === i ? celebration : 0,
        )
      })
    }
    const strikerIndex = ready
      ? (m.doubles?.serverPlayer ?? m.score.server)
      : (m.doubles?.hitterPlayer ?? m.hitBy)
    const striker =
      strikerIndex === 0
        ? local
        : strikerIndex === 1
          ? remote
          : extras?.[strikerIndex - 2]
    const struck = striker && m.phase !== 'Result' && swing(striker, m, offset)
    if (flick > 0 && m.phase !== 'Result') {
      if (!(struck && striker === local)) {
        const u = 1 - flick / flickTime
        const arc = Math.sin(u * Math.PI)
        local.pivot.rotateX(-arc * 1.15)
        local.bat.rotateX(-arc * 1.5)
      }
      flick = Math.max(0, flick - dt)
    }
    const pos = shuttle.position.set(offset + b.x, b.y, b.z)
    const scale =
      (v.contrast ? 2.1 : 1.37) * Math.max(1, (1 / camera.aspect) * 0.75)
    shuttle.scale.setScalar(scale)
    if (ready || (open && m.phase === 'Point' && m.time > 0.9))
      direction.set(0.23, 1, 0).normalize()
    else direction.set(-b.vx, -b.vy, -b.vz).normalize()
    shuttle.quaternion.setFromUnitVectors(up, direction)
    halo.position.copy(pos)
    halo.scale.setScalar((v.contrast ? 0.46 : 0.29) * scale)
    halo.material.opacity = v.contrast ? 0.99 : 0.63
    shadow.position.set(pos.x, 0.009, b.z)
    tail.visible = m.phase === 'Rally' && v.trail && !v.reduced
    if (tail.visible) {
      const length = Math.min(1.2, 0.044 * Math.hypot(b.vx, b.vy, b.vz))
      tail.position.copy(pos).addScaledVector(direction, length * 0.5)
      tail.quaternion.copy(shuttle.quaternion)
      tail.scale.y = length
    }
    ring.visible =
      v.landing && m.phase === 'Rally' && m.forecast?.event === 'Floor'
    if (ring.visible && m.forecast) {
      const p = m.forecast.landing
      ring.position.set(offset + p.x, 0.015, p.z)
      ;(ring.material as T.MeshBasicMaterial).color.setHex(
        m.out ? 0xff5739 : v.contrast ? 0xffff00 : 0xbfff27,
      )
      ring.scale.setScalar(v.contrast ? 1.35 : 1)
    }
    track = v.reduced ? 0 : T.MathUtils.damp(track, c.x * 0.44, 4, dt)
    depth = v.reduced ? 0 : T.MathUtils.damp(depth, (c.z - 4) * 0.16, 4, dt)
    const punch =
      v.dynamic && !v.reduced && m.lastShot === 'Smash' && m.phase === 'Rally'
        ? 0.32 * Math.exp(-m.flight * 6)
        : 0
    const extra = Math.max(0, 4.9 / camera.aspect - 5)
    camera.position.set(
      offset + track,
      4.85 + extra * 0.33,
      12.48 + extra + depth - punch,
    )
    camera.lookAt(offset + track * 0.25, 1.24, 2.12)
    if (doubles) {
      camera.updateMatrixWorld()
      const placed: { x: number; y: number; width: number }[] = []
      ;[local, remote, ...doubles].forEach((a, i) => {
        const badge = badges[i]
        labelPosition.copy(a.root.position)
        labelPosition.y = a.legs.length ? 2.19 : 1.87
        labelPosition.project(camera)
        const x = ((labelPosition.x + 1) * innerWidth) / 2
        let y = ((1 - labelPosition.y) * innerHeight) / 2
        const size = labelSizes[i]
        if (!size.width || size.text !== badge.textContent) {
          badge.hidden = false
          size.text = badge.textContent!
          size.width = badge.offsetWidth
        }
        // The extra 16 px leaves room for the serving dot.
        const near = (p: (typeof placed)[number]) =>
          Math.abs(p.x - x) < (p.width + size.width) / 2 + 16 &&
          Math.abs(p.y - y) < 20
        while (placed.some(near)) y -= 20
        placed.push({ x, y, width: size.width })
        badge.hidden = x < 0 || x > innerWidth || y < 0 || labelPosition.z > 1
        badge.classList.toggle('serving-athlete', ready && i === strikerIndex)
        badge.style.transform = `translate(${x}px,${y}px) translate(-50%, -100%)`
      })
    }
  }
  return {
    setPlayers(a: Athlete, b: Athlete, otherPlayers?: [Athlete, Athlete]) {
      player = a
      rival = b
      extras = otherPlayers
    },
    clearSwing() {
      flick = 0
    },
    group,
    draw,
    punch,
    setAim,
    lane: () => laneOffset,
    swinging: () => flick > 0,
  }
}
