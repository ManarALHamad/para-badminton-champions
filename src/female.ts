import * as T from 'three'
import { mesh, oval, rod, type Point } from './geometry'
import type { Player } from './profile'

const hair = '#241826',
  white = '#f5faff',
  trim = '#101925'
// Horizontal sections ordered from the hem to the neckline (or chin to crown).
type Section = [height: number, width: number, front: number, back: number]
function contour(
  parent: T.Group,
  color: string,
  sections: Section[],
  panels?: string,
) {
  const n = 32
  const g = new T.CylinderGeometry(1, 1, 1, n, sections.length - 1, true)
  const p = g.attributes.position
  for (let j = 0; j < sections.length; j++) {
    const [y, w, f, b] = sections[sections.length - 1 - j]
    for (let i = 0; i <= n; i++) {
      const a = (i * 2 * Math.PI) / n
      p.setXYZ(
        j * (n + 1) + i,
        w * Math.sin(a),
        y,
        (b + f + (b - f) * Math.cos(a)) / 2,
      )
    }
  }
  g.computeVertexNormals()
  mesh(parent, g, color)
  if (panels)
    for (const s of [-1, 1]) {
      let last: Point | undefined
      for (const [y, w, f, b] of sections.slice(1, -2)) {
        const x = w * 0.81
        const point: Point = [s * x, y, (b + f - (b - f) * 0.59) / 2]
        if (last) rod(parent, panels, last, point, 0.007)
        last = point
      }
    }
}

export function womensKit(
  body: T.Group,
  base: T.Group,
  player: Player,
  accent: string,
  chair: boolean,
) {
  const { skin, jersey } = player
  contour(
    body,
    jersey,
    [
      [0.56, 0.17, -0.105, 0.132],
      [0.62, 0.195, -0.123, 0.151],
      [0.69, 0.18, -0.119, 0.14],
      [0.765, 0.149, -0.119, 0.112],
      [0.84, 0.154, -0.147, 0.104],
      [0.92, 0.18, -0.199, 0.107],
      [0.96, 0.187, -0.207, 0.103],
      [1.02, 0.195, -0.182, 0.088],
      [1.068, 0.205, -0.159, 0.071],
      [1.101, 0.164, -0.139, 0.04],
      [1.13, 0.084, -0.125, 0.01],
      [1.132, 0, -0.06, -0.06],
    ],
    accent,
  )
  rod(body, skin, [0, 1.079, -0.061], [0, 1.232, -0.09], 0.064, 0.054)
  oval(body, trim, 0, 1.115, -0.061, 0.097, 0.016, 0.086)
  oval(body, accent, 0, 1.124, -0.061, 0.092, 0.009, 0.08)
  for (const s of [-1, 1]) {
    rod(body, white, [s * 0.066, 1.116, -0.124], [0, 1.034, -0.184], 0.007)
    rod(
      body,
      accent,
      [s * 0.082, 1.114, -0.106],
      [s * 0.18, 1.075, -0.093],
      0.009,
    )
  }
  if (!chair) {
    contour(base, trim, [
      [0.726, 0.25, -0.191, 0.143],
      [0.821, 0.223, -0.158, 0.151],
      [0.945, 0.209, -0.144, 0.157],
      [1.007, 0.184, -0.116, 0.124],
    ])
    contour(base, jersey, [
      [0.74, 0.248, -0.189, 0.147],
      [0.762, 0.242, -0.182, 0.147],
    ])
  }
}

export function femaleHead(
  body: T.Group,
  player: Player,
  accent: string,
  light: boolean,
) {
  const { skin, hair: style } = player
  contour(body, skin, [
    [1.15, 0, -0.164, -0.164],
    [1.155, 0.032, -0.194, -0.108],
    [1.18, 0.064, -0.211, -0.055],
    [1.22, 0.087, -0.222, -0.009],
    [1.26, 0.104, -0.232, 0.011],
    [1.29, 0.105, -0.23, 0.02],
    [1.34, 0.106, -0.226, 0.018],
    [1.386, 0.091, -0.208, 0.002],
    [1.42, 0.06, -0.173, -0.031],
    [1.433, 0, -0.102, -0.102],
  ])
  oval(body, skin, 0, 1.253, -0.23, 0.014, 0.026, 0.014)
  oval(body, '#983e4a', 0, 1.207, -0.221, 0.026, 0.007, 0.004)
  for (const s of [-1, 1]) {
    oval(body, skin, s * 0.103, 1.262, -0.085, 0.017, 0.032, 0.019)
    oval(body, white, s * 0.111, 1.239, -0.096, 0.007, 0.007, 0.007)
    oval(body, white, s * 0.043, 1.28, -0.22, 0.022, 0.011, 0.006).rotation.y =
      -s * 0.48
    oval(body, hair, s * 0.041, 1.28, -0.227, 0.01, 0.012, 0.005)
    oval(body, white, s * 0.041 + 0.003, 1.284, -0.232, 0.003, 0.003, 0.002)
    rod(
      body,
      hair,
      [s * 0.023, 1.285, -0.23],
      [s * 0.05, 1.291, -0.224],
      0.0025,
      0.004,
    )
    rod(
      body,
      hair,
      [s * 0.05, 1.291, -0.224],
      [s * 0.071, 1.29, -0.204],
      0.004,
      0.001,
    )
    rod(
      body,
      hair,
      [s * 0.021, 1.307, -0.228],
      [s * 0.054, 1.316, -0.212],
      0.004,
      0.005,
    )
    rod(
      body,
      hair,
      [s * 0.054, 1.316, -0.212],
      [s * 0.074, 1.308, -0.192],
      0.005,
      0.001,
    )
  }
  if (style === 'Shaved') return
  oval(body, hair, 0, 1.362, -0.092, 0.121, 0.101, 0.145)
  oval(body, hair, 0, 1.322, -0.017, 0.111, 0.126, 0.099)
  for (const s of [-1, 1]) {
    oval(body, hair, s * 0.083, 1.355, -0.132, 0.034, 0.105, 0.078).rotation.x =
      0.51
    if (style !== 'Crop')
      rod(
        body,
        hair,
        [s * 0.095, 1.36, -0.169],
        [s * 0.098, 1.21, -0.134],
        0.017,
        0.003,
      )
  }
  rod(
    body,
    accent,
    [0, 1.339, -0.101],
    [0, 1.359, -0.101],
    0.143,
    0.145,
    32,
  ).scale.x = 0.85
  if (style === 'Crop') return
  oval(body, accent, 0, 1.417, 0.027, 0.068, 0.059, 0.052)
  if (style === 'Bun') oval(body, hair, 0, 1.465, 0.061, 0.088, 0.082, 0.086)
  else if (style === 'Curls') {
    oval(body, hair, 0, 1.433, 0.114, 0.124, 0.121, 0.118)
    for (let i = 0; i < (light ? 9 : 21); i++) {
      const t = i * 2.4
      oval(
        body,
        hair,
        0.102 * Math.cos(t),
        1.431 + 0.105 * Math.sin(t),
        0.116 + 0.057 * Math.cos(i),
        0.051,
        0.054,
        0.055,
      )
    }
  } else {
    const path = new T.CatmullRomCurve3(
      [
        [0, 1.423, 0.039],
        [0, 1.467, 0.125],
        [0.033, 1.386, 0.195],
        [0.065, 1.202, 0.216],
        [0.083, 1.114, 0.267],
      ].map((v) => new T.Vector3(...v)),
    )
    for (let i = 0; i < 10; i++)
      rod(
        body,
        hair,
        path.getPoint(i / 10).toArray(),
        path.getPoint((i + 1) / 10).toArray(),
        0.063 - i * 0.005,
        0.061 - i * 0.005,
      )
  }
}
