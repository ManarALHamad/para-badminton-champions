import { femaleHead, womensKit } from './female'
import { defaultPlayer, type Player } from './profile'
import { seated, stature } from './sport'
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
function wheel(side: number, accent: string, light = false) {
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
  for (let i = 0; i < 28; i += light ? 2 : 1) {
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
export function athlete(
  opponent = false,
  player: Player = defaultPlayer,
  light = false,
) {
  const root = new T.Group(),
    base = new T.Group(),
    body = new T.Group(),
    upper = new T.Group(),
    leftArm = new T.Group()
  const { jersey: kit, skin, sport, frame } = player
  const accent = kit === '#f3f6ff' || kit === '#ffac12' ? carbon : '#c4ff30'
  const chair = seated(sport),
    female = player.model === 'Female'
  const wheels = chair
    ? [wheel(-1, player.wheel, light), wheel(1, player.wheel, light)]
    : []
  const legs: T.Group[] = []
  const bat = racket(player.racket),
    rightArm = new T.Group()
  const lift = chair ? 0 : 0.397
  root.add(base, upper, ...wheels)
  root.scale.setScalar(stature(sport))
  upper.position.y = lift
  upper.add(body)
  if (chair) {
    box(base, carbon, 0, 0.449, 0, 0.477, 0.082, 0.43)
    box(base, carbon, 0, 0.61, 0.202, 0.45, 0.28, 0.055)
    box(base, '#283449', 0, 0.62, 0.234, 0.39, 0.21, 0.012)
    box(base, accent, 0, 0.69, 0.242, 0.16, 0.008, 0.006)
    rod(base, carbon, [-0.38, 0.326, 0.045], [0.38, 0.326, 0.045], 0.024)
    box(base, carbon, 0, 0.118, -0.462, 0.32, 0.026, 0.22)
    for (const s of [-1, 1]) {
      const x = s * 0.22
      rod(base, metal, [x, 0.76, 0.212], [x, 0.31, 0.06], 0.015)
      rod(base, frame, [x, 0.32, 0.06], [s * 0.155, 0.135, -0.51], 0.022)
      rod(base, frame, [x, 0.45, -0.17], [s * 0.155, 0.135, -0.51], 0.019)
      rod(base, carbon, [x, 0.45, -0.17], [x, 0.315, 0.05], 0.018)
      rod(base, metal, [x, 0.23, -0.28], [x, 0.066, -0.32], 0.014)
      rod(base, carbon, [x, 0.32, 0.05], [x, 0.23, -0.28], 0.019)
      rod(
        base,
        rubber,
        [x - 0.017, 0.064, -0.32],
        [x + 0.017, 0.064, -0.32],
        0.064,
      )
      rod(
        base,
        metal,
        [x - 0.02, 0.064, -0.32],
        [x + 0.02, 0.064, -0.32],
        0.036,
      )
      rod(
        base,
        carbon,
        [s * 0.1, 0.55, 0.04],
        [s * 0.133, 0.543, -0.36],
        0.115,
        0.094,
      )
      oval(base, carbon, s * 0.132, 0.54, -0.36, 0.095, 0.094, 0.095)
      rod(
        base,
        skin,
        [s * 0.13, 0.53, -0.36],
        [s * 0.084, 0.21, -0.4],
        0.076,
        0.043,
      )
      rod(
        base,
        white,
        [s * 0.094, 0.32, -0.39],
        [s * 0.084, 0.19, -0.4],
        0.061,
        0.05,
      )
      oval(base, kit, s * 0.083, 0.19, -0.461, 0.072, 0.061, 0.131)
      oval(base, white, s * 0.083, 0.155, -0.461, 0.075, 0.026, 0.132)
    }

    // Cambered sports chair with a frame brace, rear anti-tip caster and seat strap.
    for (const s of [-1, 1]) {
      rod(base, frame, [s * 0.23, 0.427, 0.15], [-s * 0.22, 0.28, -0.14], 0.014)
      rod(base, metal, [s * 0.19, 0.32, 0.09], [0, 0.066, 0.37], 0.013)
      rod(base, carbon, [s * 0.21, 0.55, 0.17], [s * 0.2, 0.55, -0.18], 0.022)
      rod(
        base,
        carbon,
        [s * 0.14, 0.538, -0.25],
        [s * 0.14, 0.635, -0.25],
        0.017,
      )
    }
    rod(base, rubber, [-0.018, 0.048, 0.37], [0.018, 0.048, 0.37], 0.047)
    box(base, carbon, 0, 0.643, -0.25, 0.313, 0.02, 0.059)
    if (sport === 'WH1') {
      box(base, carbon, 0, 0.752, 0.166, 0.409, 0.23, 0.064)
      box(base, frame, 0, 0.838, 0.201, 0.38, 0.013, 0.014)
    }
  } else {
    oval(base, carbon, 0, 0.957, 0.01, 0.2, 0.128, 0.145)
    for (const side of [-1, 1]) {
      const thigh = new T.Group(),
        shin = new T.Group()
      thigh.position.set(side * 0.105, 0.944, 0)
      root.add(thigh)
      legs.push(thigh)
      shin.position.set(0, -0.43, 0)
      thigh.add(shin)
      const hem = female ? -0.175 : -0.268
      rod(thigh, carbon, [0, 0, 0], [0, hem, 0], 0.109, 0.097)
      if (!female) rod(thigh, kit, [0, -0.246, 0], [0, -0.263, 0], 0.099)
      rod(thigh, skin, [0, hem + 0.05, 0], [0, -0.43, 0], 0.092, 0.064)
      oval(shin, skin, 0, 0, 0, 0.066, 0.08, 0.073)
      rod(shin, skin, [0, 0, 0], [0, -0.408, 0], 0.065, 0.039)
      oval(shin, skin, 0, -0.127, 0.012, 0.066, 0.147, 0.068)
      rod(shin, white, [0, -0.256, 0], [0, -0.442, 0], 0.058, 0.045)
      rod(shin, kit, [0, -0.273, 0], [0, -0.287, 0], 0.06)
      oval(shin, white, 0, -0.451, -0.054, 0.074, 0.062, 0.146)
      oval(shin, kit, 0, -0.483, -0.054, 0.076, 0.027, 0.15)
      rod(shin, carbon, [0, -0.41, -0.056], [0, -0.427, -0.13], 0.013)
      if (side === -1 && sport === 'SL3')
        rod(shin, carbon, [0, -0.01, 0], [0, -0.125, 0], 0.072)
      if (side === 1 && sport === 'SL4')
        rod(shin, carbon, [0, -0.33, 0], [0, -0.409, 0], 0.054)
      thigh.rotation.z = side * 0.11
      thigh.rotation.x = 0.19
      shin.rotation.x = -0.37
      batch(thigh, true)
      batch(shin, true)
    }
  }
  if (female) womensKit(body, base, player, accent, chair)
  batch(base, true)
  if (!female) {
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

    for (const side of [-1, 1]) {
      rod(
        body,
        accent,
        [side * 0.167, 0.64, 0.056],
        [side * 0.227, 1.019, 0.026],
        0.012,
      )
      rod(body, white, [side * 0.064, 1.11, -0.164], [0, 1.035, -0.224], 0.009)
    }
    box(body, accent, 0.104, 1.018, -0.206, 0.059, 0.018, 0.012)
    oval(body, kit, 0, 0.623, 0.019, 0.19, 0.072, 0.134)
    oval(body, kit, 0, 1.05, -0.044, 0.254, 0.103, 0.167)
    rod(body, skin, [0, 1.09, -0.062], [0, 1.24, -0.094], 0.082)
    oval(body, carbon, 0, 1.136, -0.066, 0.118, 0.026, 0.106)
  }
  const badge = texture(256, 128, (c) => {
    c.textAlign = 'center'
    c.fillStyle = accent === carbon ? carbon : white
    c.font = 'bold 65px Arial'
    c.fillText(player.country, 128, 86)
  })
  mesh(
    body,
    new T.PlaneGeometry(0.132, 0.066),
    new T.MeshBasicMaterial({ map: badge, transparent: true }),
    0,
    0.946,
    female ? -0.212 : -0.203,
  ).rotation.y = Math.PI
  const print = texture(256, 256, (c) => {
    c.textAlign = 'center'
    c.fillStyle = accent === carbon ? carbon : white
    c.font = 'bold 42px Arial'
    c.fillText(player.country, 128, 46)
    c.font = 'bold 195px Arial'
    c.fillText(opponent ? '12' : '07', 128, 217)
  })
  mesh(
    body,
    new T.PlaneGeometry(0.242, 0.25),
    new T.MeshBasicMaterial({ map: print, transparent: true }),
    0,
    0.939,
    female ? 0.113 : 0.143,
  ).rotation.x = -0.06
  if (female) femaleHead(body, player, accent, light)
  else {
    oval(body, skin, 0, 1.281, -0.102, 0.115, 0.151, 0.131)
    if (player.hair !== 'Shaved') {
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
      if (player.hair === 'Curls')
        for (let i = 0; i < (light ? 6 : 12); i++)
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
      if (player.hair === 'Ponytail' || player.hair === 'Bun') {
        oval(body, hair, 0, 1.399, 0.058, 0.082, 0.08, 0.083)
        if (player.hair === 'Ponytail') {
          rod(
            body,
            hair,
            [0, 1.409, 0.082],
            [0.012, 1.207, 0.169],
            0.062,
            0.039,
          )
          rod(body, accent, [0, 1.36, 0.105], [0.002, 1.347, 0.111], 0.067)
        }
      }
    }
    oval(body, skin, 0, 1.222, -0.127, 0.089, 0.081, 0.099)
    oval(body, '#65352d', 0, 1.204, -0.225, 0.029, 0.004, 0.004)
    oval(body, skin, 0, 1.264, -0.23, 0.022, 0.028, 0.021)
    for (const s of [-1, 1]) {
      oval(body, skin, s * 0.113, 1.28, -0.084, 0.022, 0.037, 0.024)
      oval(body, hair, s * 0.047, 1.295, -0.222, 0.009, 0.01, 0.007)
      rod(
        body,
        hair,
        [s * 0.027, 1.316, -0.228],
        [s * 0.074, 1.32, -0.209],
        0.005,
      )
      oval(body, white, s * 0.05, 1.295, -0.222, 0.019, 0.008, 0.005)
      oval(body, hair, s * 0.05, 1.295, -0.227, 0.007, 0.008, 0.004)
    }
  }
  for (const s of [-1, 1]) {
    const shoulder: Point = [s * 0.211, 1.053, -0.043]
    const elbow: Point = s < 0 ? [-0.371, 0.846, 0.094] : [0.405, 0.849, -0.077]
    const hand: Point = s < 0 ? [-0.373, 0.603, 0.119] : [0.478, 1.01, -0.33]
    if (s < 0 && !chair) {
      elbow.splice(0, 3, -0.334, 0.791, -0.025)
      hand.splice(0, 3, -0.337, 0.622, -0.231)
    }
    const along = (a: Point, b: Point, t: number) =>
      a.map((v, i) => v + (b[i] - v) * t) as Point
    const arm = s < 0 ? leftArm : rightArm
    if (female) {
      oval(arm, skin, ...shoulder, 0.066, 0.071, 0.077)
      rod(arm, skin, shoulder, elbow, 0.066, 0.045)
      oval(arm, kit, ...shoulder, 0.074, 0.078, 0.085)
      const cuff = shoulder.map((v, i) => v + (elbow[i] - v) * 0.28) as Point
      rod(arm, kit, shoulder, cuff, 0.078, 0.071)
      oval(arm, skin, ...elbow, 0.048, 0.05, 0.049)
    } else {
      oval(arm, kit, ...shoulder, 0.093, 0.093, 0.106)
      rod(arm, skin, shoulder, elbow, 0.073, 0.057)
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
    }
    if (s < 0 && sport === 'SU5') continue
    rod(arm, skin, elbow, hand, female ? 0.048 : 0.058, female ? 0.03 : 0.035)
    rod(
      arm,
      carbon,
      along(elbow, hand, 0.65),
      along(elbow, hand, 0.83),
      0.051,
      0.046,
    )
    oval(arm, skin, ...hand, 0.042, 0.054, 0.044)
    if (!light)
      for (let k = 0; k < 4; k++)
        oval(
          arm,
          skin,
          hand[0] - 0.021,
          hand[1] + 0.014 * k - 0.023,
          hand[2] - 0.023,
          0.023,
          0.011,
          0.022,
        )
  }
  batch(rightArm, true)
  rightArm.add(bat)
  const pivot = new T.Group()
  pivot.position.set(0.211, 1.053, -0.043)
  rightArm.position.copy(pivot.position).negate()
  pivot.add(rightArm)
  const leftPivot = new T.Group()
  leftPivot.position.set(-0.211, 1.053, -0.043)
  leftArm.position.copy(leftPivot.position).negate()
  batch(leftArm, true)
  leftPivot.add(leftArm)
  upper.add(pivot, leftPivot)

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
  root.traverse((o) => {
    if (o instanceof T.Mesh && o.material instanceof T.MeshBasicMaterial)
      o.material.userData.athleteOwned = true
  })
  if (opponent) root.rotation.y = Math.PI
  let clock = 0,
    move = 0,
    stride = 0
  function animate(
    dt: number,
    speed: number,
    turn: number,
    reduced: boolean,
    victory = 0,
  ) {
    clock += dt
    stride += dt * (5 + Math.abs(speed) * 1.35)
    move = T.MathUtils.damp(move, Math.min(1, Math.abs(speed) / 3.4), 12, dt)
    upper.position.y =
      lift +
      (reduced
        ? 0
        : Math.sin(clock * 3) * 0.004 +
          (!chair ? 0.018 * move * Math.abs(Math.sin(stride)) : 0))
    upper.rotation.z = reduced ? 0 : turn * 0.055 * move
    upper.rotation.x = -(sport === 'WH1' ? 0.024 : 0.054) * move
    leftPivot.rotation.x = victory
      ? 2.6 * victory
      : chair
        ? move * Math.sin(stride) * 0.38
        : move * Math.sin(stride) * 0.49
    leftPivot.rotation.z = chair
      ? Math.min(0.12, Math.abs(turn) * 0.09) * move
      : 0
    if (!chair)
      for (let i = 0; i < 2; i++) {
        const step = Math.sin(stride + i * Math.PI) * move
        legs[i].rotation.x = 0.19 + step * 0.48
        legs[i].children[0].rotation.x = -0.37 - Math.max(0, step) * 0.52
      }
    if (victory) {
      pivot.rotation.x = 2.52 * victory
      pivot.rotation.z = -0.46 * victory
      bat.rotation.set(-0.19 - 1.76 * victory, 0, -0.47 + 0.17 * victory)
    }
  }
  return {
    root,
    bat,
    wheels,
    pivot,
    upper,
    legs,
    base,
    body,
    rightArm,
    leftArm,
    animate,
    player,
  }
}
