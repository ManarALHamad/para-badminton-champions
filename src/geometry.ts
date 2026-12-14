import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export type Finish = string | T.Material
const paints = new Map<string, T.Material>()
export function mesh(
  parent: T.Object3D,
  geo: T.BufferGeometry,
  color: Finish,
  x = 0,
  y = 0,
  z = 0,
) {
  if (typeof color === 'string' && !paints.has(color))
    paints.set(color, new T.MeshStandardMaterial({ color }))
  const m = new T.Mesh(
    geo,
    typeof color === 'string' ? paints.get(color)! : color,
  )
  m.position.set(x, y, z)
  parent.add(m)
  return m
}
export function box(
  p: T.Object3D,
  c: Finish,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  return mesh(p, new T.BoxGeometry(w, h, d), c, x, y, z)
}
export function oval(
  p: T.Object3D,
  c: Finish,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const m = mesh(p, new T.SphereGeometry(1, 20, 14), c, x, y, z)
  m.scale.set(w, h, d)
  return m
}
export type Point = [number, number, number]
export function rod(
  p: T.Object3D,
  c: Finish,
  a: Point,
  b: Point,
  r: number,
  end = r,
  n = 12,
) {
  const v = new T.Vector3(...b).sub(new T.Vector3(...a))
  const m = mesh(p, new T.CylinderGeometry(end, r, v.length(), n), c)
  m.position.set(...a).addScaledVector(v, 0.5)
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize())
  return m
}
// Batch rigid parts by material in the local space of their parent.
export function batch(p: T.Group, shadow = false) {
  const batches = new Map<T.Material, T.BufferGeometry[]>()
  for (const child of [...p.children]) {
    if (!(child instanceof T.Mesh)) continue
    child.updateMatrix()
    const geo = child.geometry as T.BufferGeometry
    geo.applyMatrix4(child.matrix)
    if (!batches.has(child.material)) batches.set(child.material, [])
    batches.get(child.material)!.push(geo)
    p.remove(child)
  }
  batches.forEach((parts, material) => {
    const m = mesh(p, mergeGeometries(parts), material)
    m.castShadow = shadow
    parts.forEach((g) => g.dispose())
  })
}
export function texture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}
export function glowMap() {
  return texture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    for (const [i, a] of [1, 0.5, 0.23, 0.1, 0.04, 0].entries())
      g.addColorStop(i / 5, 'rgba(255,255,255,' + a + ')')
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
  })
}
