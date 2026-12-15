import * as T from 'three'
import { athlete } from './athlete'
import type { Player } from './profile'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'

export type Athlete = ReturnType<typeof athlete>
const files = new Map<string, Promise<GLTF>>()
// Optional developer-supplied rigid mesh replacements. All keys are local
// configuration, never URLs received from a LAN peer or profile.
export const assets: Partial<Record<string, string>> = {}
function disposeTree(root: T.Object3D, all = false) {
  const materials = new Set<T.Material>()
  root.traverse((o) => {
    if (!(o instanceof T.Mesh) || o.userData.sharedAsset) return
    o.geometry.dispose()
    for (const material of Array.isArray(o.material)
      ? o.material
      : [o.material]) {
      if (!all && !material.userData.athleteOwned) continue
      if (materials.has(material)) continue
      materials.add(material)
      for (const property of Object.values(material))
        if (property instanceof T.Texture) property.dispose()
      material.dispose()
    }
  })
}
export function release(a: Athlete) {
  a.root.userData.released = true
  a.root.removeFromParent()
  disposeTree(a.root)
}
export function unloadModels() {
  for (const file of files.values())
    void file.then((g) => disposeTree(g.scene, true)).catch(() => {})
  files.clear()
}
export async function loadParts(a: Athlete, url: string) {
  if (!files.has(url))
    files.set(
      url,
      import('three/examples/jsm/loaders/GLTFLoader.js').then(
        ({ GLTFLoader }) => new GLTFLoader().loadAsync(url),
      ),
    )
  try {
    const gltf = await files.get(url)!
    if (a.root.userData.released) return false
    const parts: Record<string, T.Object3D | undefined> = {
      Torso: a.body,
      Frame: a.base,
      LeftArm: a.leftArm,
      RightArm: a.rightArm,
      Racket: a.bat,
      WheelL: a.wheels[0],
      WheelR: a.wheels[1],
      ThighL: a.legs[0],
      ThighR: a.legs[1],
      ShinL: a.legs[0]?.children[0],
      ShinR: a.legs[1]?.children[0],
    }
    let loaded = false
    for (const [key, target] of Object.entries(parts)) {
      const src = gltf.scene.getObjectByName(key)
      if (!src || !target) continue
      let valid = true,
        count = 0
      src.traverse((o) => {
        if (o instanceof T.SkinnedMesh) valid = false
        if (o instanceof T.Mesh) count++
      })
      if (!valid || !count) continue
      const clone = src.clone()
      clone.traverse((o) => {
        o.userData.sharedAsset = true
        o.castShadow = true
      })
      for (const child of [...target.children])
        if (child instanceof T.Mesh) {
          target.remove(child)
          disposeTree(child)
        }
      target.add(clone)
      loaded = true
    }
    return loaded
  } catch {
    files.delete(url)
    return false
  }
}
export function build(
  player: Player,
  away: boolean,
  light: boolean,
  redraw: () => void,
) {
  const a = athlete(away, player, light)
  const url =
    assets[
      [
        player.sport,
        player.model,
        player.hair,
        player.skin,
        player.jersey,
        player.racket,
        player.frame,
        player.wheel,
        player.country,
      ].join('/')
    ]
  if (url && !light)
    void loadParts(a, url).then((ok) => {
      if (ok) redraw()
    })
  return a
}
