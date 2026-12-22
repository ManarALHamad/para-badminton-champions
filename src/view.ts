import { matchView, pose, type Visuals } from './matchView'
import { seatName, type MatchFrame } from './matchFrame'
import type { Chair } from './movement'
import type { LanSide } from './lan'
import * as T from 'three'
import { gsap } from 'gsap'
import { arena } from './arena'
import { build, release, unloadModels } from './models'
import { opponent, type Player } from './profile'
import { profile } from './local'
import { mesh } from './geometry'

export const venues = [
  ['Apex Arena', '#068aa5', '#12529b'],
  ['Emerald Hall', '#078359', '#103766'],
  ['Violet Dome', '#5347b0', '#282565'],
]
export function createView(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(42, 1, 0.05, 58)
  const { surface, apron } = arena(scene)
  const refresh = () => {
    dirty = true
    if (home) render()
  }
  const low = () => quality >= 2 || navigator.hardwareConcurrency <= 2
  let quality = 0
  let blue = build(profile.player, false, low(), refresh),
    red = build(opponent(profile.player.sport), true, low(), refresh)
  let extras: [typeof blue, typeof blue] | undefined
  let player = blue,
    rival = red
  scene.add(blue.root, red.root)
  rival.root.position.set(-0.85, 0, -4.1)
  const marker = mesh(
    scene,
    new T.RingGeometry(0.46, 0.54, 64),
    new T.MeshBasicMaterial({ color: 0xd0ff38 }),
  )
  marker.rotation.x = -Math.PI / 2
  marker.visible = false
  let home = true,
    fixed = false,
    swing = 0,
    dirty = true,
    lan = false,
    peerX = 0,
    peerZ = -4.6,
    peerSwing = 0
  const labels = document.getElementById('court-labels')!
  const badges = Array.from({ length: 4 }, () => {
    const badge = document.createElement('span')
    labels.append(badge)
    return badge
  })
  const court = matchView(scene, camera, blue, red, badges)
  const raycaster = new T.Raycaster(),
    floor = new T.Plane(new T.Vector3(0, 1, 0), 0),
    spot = new T.Vector3()
  let current: MatchFrame | undefined, visual: Visuals | undefined
  let previousPhase = '',
    idle = 0
  const pixelBudgets = [2800000, 1400000, 700000, 400000]
  let slowFrames = 0
  const render = () => renderer.render(scene, camera)
  function frame() {
    const { x, z } = player.root.position
    const aspect = camera.aspect
    if (home) {
      const portrait = aspect <= 1
      const distance = portrait
        ? Math.max(5.15, 2.58 / aspect) * (player.legs.length ? 1.19 : 1)
        : Math.max(3.1, 4.84 / aspect)
      const stand = player.legs.length > 0 && player.player.sport !== 'SH6'
      camera.position.set(
        x + distance * 0.39,
        (portrait ? 1.48 : 1.08) + (stand ? 0.26 : 0),
        z + distance * 0.921,
      )
      camera.rotation.set(
        portrait ? (stand ? -0.157 : -0.186) : -0.106,
        0.401 + Math.atan((portrait ? -0.09 : 0.324) * aspect * 0.384),
        0,
        'YXZ',
      )
    } else {
      const distance = Math.max(4.7, 6.25 / aspect)
      camera.position.set(
        fixed ? 0 : x * 0.24,
        (fixed ? 5.4 : 4.1) + Math.max(0, distance - 5) * 0.32,
        (fixed ? 6.55 : Math.max(5.85, z)) + distance,
      )
      camera.lookAt(
        fixed ? 0 : x * 0.16,
        0.64,
        fixed ? 2.7 : Math.max(5.85, z) - 2.1,
      )
    }
  }
  function sizeBuffer() {
    renderer.setDrawingBufferSize(
      innerWidth,
      innerHeight,
      Math.min(
        devicePixelRatio,
        1.65,
        Math.sqrt(pixelBudgets[quality] / (innerWidth * innerHeight)),
      ),
    )
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    sizeBuffer()
    if (current && visual) court.draw(current, visual, 0, player === red)
    else frame()
    render()
  }
  window.addEventListener('resize', resize)
  function reset(
    menu: boolean,
    reduced: boolean,
    side: LanSide | null = null,
    defer = false,
  ) {
    current = undefined
    court.group.visible = false
    lan = side !== null
    labels.hidden = true
    court.clearSwing()
    if (lan && quality === 0) {
      quality = 1
      sizeBuffer()
    }
    player = !extras && side === 'red' ? red : blue
    rival = !extras && side === 'red' ? blue : red
    peerX = 0
    peerZ = -4.6
    peerSwing = 0
    for (const a of [player, rival]) {
      a.animate(1, 0, 0, true)
      a.pivot.quaternion.identity()
    }
    player.pivot.quaternion.identity()
    rival.pivot.quaternion.identity()
    player.bat.rotation.set(-0.19, 0, -0.47)
    rival.bat.rotation.set(-0.19, 0, -0.47)
    rival.root.position.set(lan ? peerX : -0.85, 0, lan ? peerZ : -4.1)
    rival.root.rotation.y = Math.PI
    home = menu
    fixed = reduced
    swing = 0
    dirty = true
    player.bat.rotation.x = -0.19
    player.root.position.set(menu ? -0.3 : 0, 0, menu ? 4.3 : 4.6)
    player.root.rotation.y = menu ? -0.25 : 0
    player.root.visible = true
    rival.root.visible = !menu
    marker.visible = false
    if (!defer) resize()
    gsap.killTweensOf(canvas)
    canvas.style.opacity = '1'
    if (!fixed && !home)
      gsap.fromTo(
        canvas,
        { opacity: 0.45 },
        { opacity: 1, duration: 0.32, overwrite: true },
      )
  }
  function update(dt: number, chair: Chair) {
    const { x, z } = chair
    const pos = player.root.position
    const dx = x - pos.x,
      dz = z - pos.z
    const peer = rival.root.position
    const peerMoving =
      lan && Math.abs(peerX - peer.x) + Math.abs(peerZ - peer.z) > 0.001
    if (
      !dirty &&
      !swing &&
      !peerSwing &&
      !peerMoving &&
      Math.abs(dx) + Math.abs(dz) < 1e-6 &&
      Math.abs(player.root.rotation.y - chair.yaw) < 0.001
    )
      return
    dirty = false
    pose(player, chair, 0, 0)
    player.animate(dt, chair.speed, chair.yaw, fixed)
    swing = Math.max(0, swing - dt)
    player.bat.rotation.x = -0.19 - 1.65 * Math.sin((Math.PI * swing) / 0.38)
    if (peerMoving) {
      const px = T.MathUtils.damp(peer.x, peerX, 20, dt)
      const pz = T.MathUtils.damp(peer.z, peerZ, 20, dt)
      for (const wheel of rival.wheels)
        wheel.rotateX(
          (peer.z - pz + (peer.x - px) * Math.sign(wheel.position.x)) / 0.32,
        )
      peer.set(px, 0, pz)
    }
    if (peerSwing > 0) {
      peerSwing = Math.max(0, peerSwing - dt)
      rival.bat.rotation.x =
        -0.19 - 1.65 * Math.sin((Math.PI * peerSwing) / 0.38)
    }
    frame()
    render()
  }
  return {
    roster(
      first: Player,
      second: Player,
      doubles?: { partner: Player; other: Player; order: number[] },
    ) {
      const replace = (
        a: typeof blue | undefined,
        p: Player,
        away: boolean,
      ) => {
        if (a && JSON.stringify(a.player) === JSON.stringify(p)) return a
        if (a) release(a)
        const next = build(p, away, low(), refresh)
        scene.add(next.root)
        return next
      }
      blue = replace(blue, first, false)
      red = replace(red, second, true)
      if (doubles) {
        extras = [
          replace(extras?.[0], doubles.partner, false),
          replace(extras?.[1], doubles.other, true),
        ]
        badges.forEach((badge, i) => {
          const slot = doubles.order[i]
          badge.className = slot < 2 ? 'team-blue' : 'team-red'
          badge.classList.toggle('local-athlete', i === 0)
          // Isolated, so a right-to-left name cannot reorder the tag after it.
          const name = document.createElement('bdi')
          name.textContent =
            [first, second, doubles.partner, doubles.other][i].name ||
            seatName(slot)
          badge.replaceChildren(
            name,
            i === 0 ? ' · You' : i === 2 ? ' · Partner' : '',
          )
        })
      } else if (extras) {
        extras.forEach(release)
        extras = undefined
      }
      court.setPlayers(blue, red, extras)
    },
    framePace(ms: number) {
      if (document.hidden || ms > 800) {
        slowFrames = 0
        return
      }
      if (quality >= pixelBudgets.length - 1) return
      slowFrames = ms > 25 ? slowFrames + 1 : Math.max(0, slowFrames - 2)
      if (slowFrames < 7) return
      slowFrames = 0
      quality++
      // Drop the dynamic shadow pass only when resolution by itself isn't enough.
      renderer.shadowMap.enabled = quality < 2
      sizeBuffer()
      dirty = true
    },
    // Court point under a screen position, or null when the pointer is off the floor.
    aim(clientX: number, clientY: number) {
      const box = canvas.getBoundingClientRect()
      if (!box.width || !box.height) return null
      raycaster.setFromCamera(
        new T.Vector2(
          ((clientX - box.left) / box.width) * 2 - 1,
          -(((clientY - box.top) / box.height) * 2 - 1),
        ),
        camera,
      )
      // Lane-local x, like the match, so the lane offset is removed.
      return raycaster.ray.intersectPlane(floor, spot)
        ? { x: spot.x - court.lane(), z: spot.z }
        : null
    },
    setAim(p: { x: number; z: number } | null) {
      court.setAim(p)
      dirty = true
    },
    // `live` is a local match object that changes in place every tick, so the
    // same reference can still hold a new picture. Network frames are new objects.
    draw(m: MatchFrame, v: Visuals, dt: number, live = false) {
      const open = m.free || m.doubles
      if (
        !dirty &&
        open &&
        !live &&
        m === current &&
        !court.swinging() &&
        m.phase !== 'Result'
      )
        return
      const waiting = !open && (m.phase === 'Countdown' || m.phase === 'Ready')
      if (waiting && !v.reduced && quality < 2) {
        idle += dt
        if (idle >= 0.08) {
          dirty = true
          dt = idle
          idle = 0
        }
      } else idle = 0
      if (
        !dirty &&
        (current === m || (!open && m.phase !== 'Rally')) &&
        previousPhase === m.phase &&
        m.phase !== 'Rally' &&
        m.phase !== 'Result' &&
        !open &&
        !court.swinging()
      )
        return
      previousPhase = m.phase
      dirty = false
      current = m
      visual = v
      labels.hidden = !m.doubles
      court.draw(m, v, dt, player === red)
      render()
    },
    dispose() {
      window.removeEventListener('resize', resize)
      gsap.killTweensOf(canvas)
      const used = new Set<T.Material>()
      release(blue)
      release(red)
      extras?.forEach(release)
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Sprite) {
          o.geometry.dispose()
          if (!used.has(o.material)) {
            o.material.map?.dispose()
            o.material.dispose()
            used.add(o.material)
          }
        }
        if (o instanceof T.DirectionalLight) o.shadow.dispose()
      })
      unloadModels()
      renderer.dispose()
    },
    setFixed(value: boolean) {
      fixed = value
      dirty = true
    },
    reset,
    update,
    peer(x: number, z: number, swing: boolean) {
      peerX = x
      peerZ = z
      if (swing) peerSwing = 0.38
    },
    hit() {
      swing = 0.38
    },
    // Local swing in a match room: plays at once, even when nothing is in reach.
    swingNow() {
      court.punch()
      dirty = true
    },
    target(point: number[]) {
      dirty = true
      marker.visible = true
      marker.position.set(point[0], 0.012, point[1])
    },
    venue(index: number, immediate = true) {
      surface.color.set(venues[index][1])
      apron.color.set(venues[index][2])
      if (immediate) render()
    },
  }
}
