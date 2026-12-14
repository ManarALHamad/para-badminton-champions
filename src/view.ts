import { matchView, pose, type Visuals } from './matchView'
import type { Match } from './match'
import type { Chair } from './movement'
import * as T from 'three'
import { gsap } from 'gsap'
import { arena } from './arena'
import { athlete } from './athlete'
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
  const player = athlete(),
    rival = athlete(true)
  scene.add(player.root, rival.root)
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
    dirty = true
  const court = matchView(scene, camera, player, rival)
  let current: Match | undefined, visual: Visuals | undefined
  let previousPhase = ''
  const render = () => renderer.render(scene, camera)
  function frame() {
    const { x, z } = player.root.position
    const aspect = camera.aspect
    if (home) {
      const portrait = aspect <= 1
      const distance = portrait
        ? Math.max(5.15, 2.58 / aspect)
        : Math.max(3.1, 4.84 / aspect)
      camera.position.set(
        x + distance * 0.39,
        portrait ? 1.48 : 1.08,
        z + distance * 0.921,
      )
      camera.rotation.set(
        portrait ? -0.197 : -0.106,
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
  function resize() {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(
      Math.min(
        devicePixelRatio,
        1.65,
        Math.sqrt(2800000 / (innerWidth * innerHeight)),
      ),
    )
    renderer.setSize(innerWidth, innerHeight, false)
    if (current && visual) court.draw(current, visual, 0)
    else frame()
    render()
  }
  window.addEventListener('resize', resize)
  function reset(menu: boolean, reduced: boolean) {
    current = undefined
    court.group.visible = false
    player.pivot.quaternion.identity()
    rival.pivot.quaternion.identity()
    player.bat.rotation.set(-0.19, 0, -0.47)
    rival.bat.rotation.set(-0.19, 0, -0.47)
    rival.root.position.set(-0.85, 0, -4.1)
    rival.root.rotation.y = Math.PI
    home = menu
    fixed = reduced
    swing = 0
    dirty = true
    player.bat.rotation.x = -0.19
    player.root.position.set(menu ? -0.3 : 0, 0, menu ? 4.3 : 4.6)
    player.root.rotation.y = menu ? -0.25 : 0
    rival.root.visible = !menu
    marker.visible = false
    resize()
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
    if (
      !dirty &&
      !swing &&
      Math.abs(dx) + Math.abs(dz) < 1e-6 &&
      Math.abs(player.root.rotation.y - chair.yaw) < 0.001
    )
      return
    dirty = false
    pose(player, chair, 0, 0)
    swing = Math.max(0, swing - dt)
    player.bat.rotation.x = -0.19 - 1.65 * Math.sin((Math.PI * swing) / 0.38)
    frame()
    render()
  }
  return {
    draw(m: Match, v: Visuals, dt: number) {
      if (
        !dirty &&
        current === m &&
        previousPhase === m.phase &&
        m.phase !== 'Rally'
      )
        return
      previousPhase = m.phase
      dirty = false
      current = m
      visual = v
      court.draw(m, v, dt)
      render()
    },
    dispose() {
      window.removeEventListener('resize', resize)
      gsap.killTweensOf(canvas)
      const used = new Set<T.Material>()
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
      renderer.dispose()
    },
    setFixed(value: boolean) {
      fixed = value
      dirty = true
    },
    reset,
    update,
    hit() {
      swing = 0.38
    },
    target(point: number[]) {
      dirty = true
      marker.visible = true
      marker.position.set(point[0], 0.012, point[1])
    },
    venue(index: number) {
      surface.color.set(venues[index][1])
      apron.color.set(venues[index][2])
      render()
    },
  }
}
