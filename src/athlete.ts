import * as T from 'three'
import {
  batch,
  box,
  mesh,
  oval,
  rod,
  texture,
  glowMap,
  type Point,
} from './geometry'

const carbon = '#101925',
  rubber = '#10131d',
  white = '#edf6ff',
  hair = '#211925'
const metal = new T.MeshStandardMaterial({
  color: '#b9d3e9',
  metalness: 0.36,
  roughness: 0.36,
})
function wheel(side: number, accent: string) {
  const w = new T.Group()
  w.position.set(0.365 * side, 0.326, 0.045)
  w.rotation.order = 'ZXY'
  w.rotation.z = side * 0.21
  for (const [radius, tube, offset, color] of [
    [0.318, 0.019, 0, rubber],
    [0.294, 0.012, 0, carbon],
    [0.302, 0.003, 0.015, accent],
    [0.276, 0.008, 0.056, metal],
    [0.041, 0.007, 0.031, accent],
  ] as const)
    mesh(
      w,
      new T.TorusGeometry(radius, tube, 8, 64),
      color,
      offset * side,
    ).rotation.y = Math.PI / 2
  rod(w, carbon, [-0.05, 0, 0], [0.05, 0, 0], 0.039)
  for (let i = 0; i < 28; i++) {
    const a = (i * Math.PI) / 14,
      s = Math.sin(a),
      c = Math.cos(a)
    rod(
      w,
      metal,
      [i % 2 ? 0.027 : -0.027, 0, 0],
      [0, 0.29 * c, 0.29 * s],
      0.0018,
      0.0018,
      5,
    )
    if (i % 4 === 0)
      rod(
        w,
        carbon,
        [0, 0.29 * c, 0.29 * s],
        [0.056 * side, 0.276 * c, 0.276 * s],
        0.005,
      )
  }
  batch(w, true)
  return w
}
function racket(accent: string) {
  const r = new T.Group()
  r.position.set(0.478, 1.01, -0.33)
  r.rotation.z = -0.47
  r.rotation.x = -0.19
  rod(r, carbon, [0, -0.09, 0], [0, 0.105, 0], 0.016)
  rod(r, accent, [0, 0.09, 0], [0, 0.112, 0], 0.017, 0.01)
  rod(r, metal, [0, 0.11, 0], [0, 0.39, 0], 0.005)
  for (const [radius, color] of [
    [0.114, carbon],
    [0.107, accent],
  ] as const) {
    mesh(
      r,
      new T.TorusGeometry(radius, 0.005, 8, 52),
      color,
      0,
      0.522,
    ).scale.y = 1.28
  }
  const string = new T.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.67,
  })
  for (let i = -10; i <= 10; i++) {
    const x = i * 0.01,
      y = Math.sqrt(0.107 ** 2 - x * x)
    box(r, string, x, 0.522, 0, 0.0016, y * 2.56, 0.001)
    box(r, string, 0, 0.522 + x * 1.28, 0, y * 2, 0.0016, 0.001)
  }
  batch(r, true)
  return r
}
export function athlete(opponent = false) {
  const root = new T.Group(),
    body = new T.Group()
  const kit = opponent ? '#ef3928' : '#104ad8',
    accent = opponent ? '#ffffff' : '#c4ff30',
    skin = opponent ? '#874634' : '#b86943'
  const wheels = [wheel(-1, accent), wheel(1, accent)]
  const bat = racket(accent),
    rightArm = new T.Group()
  root.add(body, ...wheels)
  box(body, carbon, 0, 0.449, 0, 0.477, 0.082, 0.43)
  box(body, carbon, 0, 0.61, 0.202, 0.45, 0.28, 0.055)
  box(body, '#283449', 0, 0.62, 0.234, 0.39, 0.21, 0.012)
  box(body, accent, 0, 0.69, 0.242, 0.16, 0.008, 0.006)
  rod(body, carbon, [-0.38, 0.326, 0.045], [0.38, 0.326, 0.045], 0.024)
  box(body, carbon, 0, 0.118, -0.462, 0.32, 0.026, 0.22)
  for (const s of [-1, 1]) {
    const x = s * 0.22
    rod(body, metal, [x, 0.76, 0.212], [x, 0.31, 0.06], 0.015)
    rod(body, kit, [x, 0.32, 0.06], [s * 0.155, 0.135, -0.51], 0.022)
    rod(body, kit, [x, 0.45, -0.17], [s * 0.155, 0.135, -0.51], 0.019)
    rod(body, carbon, [x, 0.45, -0.17], [x, 0.315, 0.05], 0.018)
    rod(body, metal, [x, 0.23, -0.28], [x, 0.066, -0.32], 0.014)
    rod(body, carbon, [x, 0.32, 0.05], [x, 0.23, -0.28], 0.019)
    rod(
      body,
      rubber,
      [x - 0.017, 0.064, -0.32],
      [x + 0.017, 0.064, -0.32],
      0.064,
    )
    rod(body, metal, [x - 0.02, 0.064, -0.32], [x + 0.02, 0.064, -0.32], 0.036)
    rod(
      body,
      carbon,
      [s * 0.1, 0.55, 0.04],
      [s * 0.133, 0.543, -0.36],
      0.115,
      0.094,
    )
    oval(body, carbon, s * 0.132, 0.54, -0.36, 0.095, 0.094, 0.095)
    rod(
      body,
      skin,
      [s * 0.13, 0.53, -0.36],
      [s * 0.084, 0.21, -0.4],
      0.076,
      0.043,
    )
    rod(
      body,
      white,
      [s * 0.094, 0.32, -0.39],
      [s * 0.084, 0.19, -0.4],
      0.061,
      0.05,
    )
    oval(body, kit, s * 0.083, 0.19, -0.461, 0.072, 0.061, 0.131)
    oval(body, white, s * 0.083, 0.155, -0.461, 0.075, 0.026, 0.132)
  }
  // Tailored jersey, tilted forward from the hips.
  const shirt = rod(
    body,
    kit,
    [0, 0.59, 0.018],
    [0, 1.07, -0.047],
    0.184,
    0.25,
    32,
  )
  shirt.scale.z = 0.69
  oval(body, kit, 0, 1.05, -0.044, 0.254, 0.103, 0.167)
  rod(body, skin, [0, 1.09, -0.062], [0, 1.24, -0.094], 0.082)
  oval(body, carbon, 0, 1.136, -0.066, 0.118, 0.026, 0.106)
  const print = texture(256, 256, (c) => {
    c.textAlign = 'center'
    c.fillStyle = 'white'
    c.font = 'bold 42px Arial'
    c.fillText('P B C', 128, 46)
    c.font = 'bold 195px Arial'
    c.fillText(opponent ? '12' : '07', 128, 217)
  })
  mesh(
    body,
    new T.PlaneGeometry(0.242, 0.25),
    new T.MeshBasicMaterial({ map: print, transparent: true }),
    0,
    0.939,
    0.143,
  ).rotation.x = -0.06
  oval(body, skin, 0, 1.281, -0.102, 0.115, 0.151, 0.131)
  oval(body, hair, 0, 1.357, -0.082, 0.127, 0.112, 0.14)
  oval(body, hair, 0, 1.316, -0.018, 0.107, 0.097, 0.081)
  rod(
    body,
    accent,
    [0, 1.334, -0.1],
    [0, 1.362, -0.1],
    0.136,
    0.136,
    36,
  ).scale.x = 0.94
  for (let i = 0; i < 12; i++)
    oval(
      body,
      hair,
      0.084 * Math.cos(i * 2.4),
      1.42 + 0.016 * Math.cos(i),
      -0.1 + 0.09 * Math.sin(i * 2.4),
      0.05,
      0.048,
      0.062,
    )
  oval(body, skin, 0, 1.264, -0.23, 0.022, 0.028, 0.021)
  for (const s of [-1, 1]) {
    oval(body, skin, s * 0.113, 1.28, -0.084, 0.022, 0.037, 0.024)
    oval(body, hair, s * 0.047, 1.295, -0.222, 0.009, 0.01, 0.007)
    const shoulder: Point = [s * 0.211, 1.053, -0.043]
    const elbow: Point = s < 0 ? [-0.371, 0.846, 0.094] : [0.405, 0.849, -0.077]
    const hand: Point = s < 0 ? [-0.373, 0.603, 0.119] : [0.478, 1.01, -0.33]
    const arm = s < 0 ? body : rightArm
    oval(arm, kit, ...shoulder, 0.093, 0.093, 0.106)
    rod(arm, skin, shoulder, elbow, 0.073, 0.057)
    const along = (a: Point, b: Point, t: number) =>
      a.map((v, i) => v + (b[i] - v) * t) as Point
    rod(arm, kit, shoulder, along(shoulder, elbow, 0.61), 0.098, 0.083)
    rod(
      arm,
      accent,
      along(shoulder, elbow, 0.55),
      along(shoulder, elbow, 0.61),
      0.085,
      0.084,
    )
    rod(arm, accent, [s * 0.1, 1.12, 0.051], [s * 0.237, 1.089, 0.053], 0.009)
    oval(arm, skin, ...elbow, 0.058, 0.06, 0.059)
    rod(arm, skin, elbow, hand, 0.058, 0.035)
    rod(
      arm,
      carbon,
      along(elbow, hand, 0.65),
      along(elbow, hand, 0.83),
      0.051,
      0.046,
    )
    oval(arm, skin, ...hand, 0.05, 0.065, 0.054)
  }
  batch(rightArm, true)
  rightArm.add(bat)
  const pivot = new T.Group()
  pivot.position.set(0.211, 1.053, -0.043)
  rightArm.position.copy(pivot.position).negate()
  pivot.add(rightArm)
  root.add(pivot)
  batch(body, true)
  mesh(
    root,
    new T.PlaneGeometry(2.3, 1.95),
    new T.MeshBasicMaterial({
      map: glowMap(),
      transparent: true,
      opacity: 0.89,
      color: 0x010516,
      depthWrite: false,
    }),
    0,
    0.005,
    0,
  ).rotation.x = -Math.PI / 2
  if (opponent) root.rotation.y = Math.PI
  return { root, bat, wheels, pivot }
}
