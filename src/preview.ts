import * as T from 'three'
import { build, release, type Athlete } from './models'
import type { Player } from './profile'
import { seated, stature } from './sport'

export function preview(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(33, 1, 0.05, 20)
  const key = new T.DirectionalLight(0xfff5ea, 2.4),
    rim = new T.DirectionalLight(0x63bdff, 3.4)
  key.position.set(3, 4, 4)
  rim.position.set(-2, 3, -2)
  scene.add(key, rim, new T.HemisphereLight(0xffffff, 0xb6c5ff, 1.52))
  let actor: Athlete | undefined,
    angle = Math.PI - 0.43,
    request = 0,
    time = 0,
    reduce = false,
    drag: number | undefined
  const light = navigator.hardwareConcurrency <= 2
  function render() {
    if (!actor) return
    actor.root.rotation.y = angle
    renderer.render(scene, camera)
  }
  function fit() {
    if (!actor) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(1.65, devicePixelRatio))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    const height = seated(actor.player.sport)
      ? 1.54
      : 1.95 * stature(actor.player.sport)
    camera.position.set(
      0,
      height * 0.65,
      Math.max(height * 2.14, 3.55 / camera.aspect),
    )
    camera.lookAt(0, height * (w / h > 0.98 ? 0.55 : 0.64), 0)
    render()
  }
  const observer = new ResizeObserver(fit)
  function idle(now: number) {
    if (!actor || reduce) return
    if (now - time >= (light ? 80 : 40)) {
      actor.animate(Math.min(0.1, (now - time) / 1000), 0, 0, false)
      render()
      time = now
    }
    request = requestAnimationFrame(idle)
  }
  function close() {
    cancelAnimationFrame(request)
    observer.disconnect()
    if (actor) release(actor)
    actor = undefined
    drag = undefined
    renderer.renderLists.dispose()
  }
  function show(player: Player, reduced: boolean) {
    close()
    reduce = reduced
    actor = build(player, false, light, render)
    scene.add(actor.root)
    observer.observe(canvas)
    fit()
    if (!reduce) request = requestAnimationFrame(idle)
  }
  function rotate(change: number) {
    angle += change
    render()
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    drag = e.clientX
  }
  canvas.onpointermove = (e) => {
    if (drag === undefined || !canvas.hasPointerCapture(e.pointerId)) return
    rotate((e.clientX - drag) * 0.014)
    drag = e.clientX
  }
  canvas.onlostpointercapture = () => {
    drag = undefined
  }
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) {
      close()
      renderer.dispose()
    }
  })
  return { show, rotate, close }
}
