import * as T from 'three'
import { batch, box, glowMap, mesh, rod, texture } from './geometry'

const lit = (color: string) => new T.MeshBasicMaterial({ color })
function seating() {
  return texture(2048, 512, (c) => {
    c.fillStyle = '#041025'
    c.fillRect(0, 0, 2048, 512)
    for (let i = 0; i < 16; i++) {
      const y = i * 32
      c.fillStyle = '#152846'
      c.fillRect(0, y + 27, 2048, 4)
      for (let j = 0; j < 80; j++) {
        const x = j * 26
        if (j % 20 < 2) {
          c.fillStyle = '#345685'
          c.fillRect(x, y, 26, 31)
          c.fillStyle = '#9acedf'
          c.fillRect(x + 12, y + 27, 4, 2)
          continue
        }
        c.fillStyle = ['#102445', '#16366a', '#224579', '#112f53'][
          Math.floor(Math.random() * 4)
        ]
        c.beginPath()
        c.roundRect(x, y, 23, 25, 5)
        c.fill()
        c.fillStyle = '#456697'
        c.fillRect(x + 2, y, 19, 2)
        if (Math.random() < 0.76) {
          c.fillStyle = [
            '#081229',
            '#101b38',
            '#234070',
            '#273d61',
            '#384067',
            '#512f48',
          ][Math.floor(Math.random() * 6)]
          c.beginPath()
          c.arc(x + 11, y + 25, 11, Math.PI, 2 * Math.PI)
          c.fill()
          c.fillStyle = '#0c1527'
          c.beginPath()
          c.arc(x + 11, y + 10, 6, 0, 7)
          c.fill()
        }
      }
    }
  })
}
function stadium(scene: T.Scene) {
  const structure = new T.Group()
  scene.add(structure)
  const rail = lit('#55cdff'),
    lamp = lit('#ffffff'),
    deck = lit('#071427')
  const seats = new T.MeshBasicMaterial({ map: seating() })
  const banner = new T.MeshBasicMaterial({
    map: texture(2048, 96, (c) => {
      c.fillStyle = '#092253'
      c.fillRect(0, 0, 2048, 96)
      c.transform(1, 0, -0.2, 1, 0, 0)
      for (let i = 0; i < 4; i++) {
        c.fillStyle = i % 2 ? '#c0ff38' : '#f3fbff'
        for (let j = 0; j < 3; j++)
          c.fillRect(i * 512 + 64 + j * 17, 29, 11, 38)
        c.font = '900 39px Arial'
        c.fillText(i % 2 ? 'CHAMPIONS' : 'PARA BADMINTON', i * 512 + 134, 63)
      }
    }),
  })
  const halo = new T.SpriteMaterial({
    map: glowMap(),
    color: 0x56acff,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  const haze = new T.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    map: texture(128, 128, (c) => {
      for (let y = 0; y < 128; y++) {
        const g = c.createLinearGradient(0, 0, 128, 0)
        for (const stop of [0, 0.12, 0.5, 0.88, 1])
          g.addColorStop(
            stop,
            'rgba(83,165,255,' +
              Math.sin(stop * Math.PI) * (1 - y / 128) * 0.18 +
              ')',
          )
        c.fillStyle = g
        c.fillRect(0, y, 128, 1)
      }
    }),
  })
  for (let i = 0; i < 4; i++) {
    if (i === 2) continue // Leave the camera end open for portrait and fixed views.
    const side = new T.Group()
    scene.add(side)
    side.rotation.y = (i * Math.PI) / 2
    const d = i % 2 ? 6 : 10,
      w = i % 2 ? 20 : 12
    box(side, deck, 0, 6, -d - 6, 40, 15, 0.3)
    mesh(side, new T.PlaneGeometry(w, 0.79), banner, 0, 0.407, -d)
    box(side, rail, 0, 0.83, -d, w, 0.025, 0.04)
    for (const y of [2.62, 6.95]) {
      mesh(
        side,
        new T.PlaneGeometry(w + 6, 5.25),
        seats,
        0,
        y,
        -d - 2.7,
      ).rotation.x = -0.75
      box(side, deck, 0, y + 2.16, -d - 1, w + 6, 0.44, 2)
      box(side, rail, 0, y + 2.41, -d + 0.018, w + 11, 0.045, 0.04)
      box(side, rail, 0, y + 2.61, -d + 0.018, w + 11, 0.018, 0.04)
    }
    for (let k = -2; k <= 2; k++) {
      const x = k * w * 0.195
      if (i % 2 && Math.abs(k) === 2) continue
      for (const offset of [-0.72, 0.72])
        box(side, deck, x + offset, 5.72, -d + 0.43, 0.064, 2.7, 0.074)
      box(side, deck, x, 4.05, -d + 0.43, 2.3, 0.72, 0.14)
      for (let j = 0; j < 8; j++)
        for (let row = 0; row < 2; row++)
          box(
            side,
            lamp,
            x + (j - 3.5) * 0.267,
            4.05 + row * 0.255 - 0.12,
            -d + 0.53,
            0.21,
            0.167,
            0.05,
          )
      for (const [width, height] of [
        [7, 5],
        [4, 1.8],
        [10, 0.43],
      ]) {
        const s = new T.Sprite(halo)
        s.scale.set(width, height, 1)
        s.position.set(x, 4.05, -d + 0.65)
        side.add(s)
      }
      mesh(
        side,
        new T.PlaneGeometry(2.6, 6.5),
        haze,
        x * 0.85,
        1.52,
        -d + 2.52,
      ).rotation.set(-0.64, 0, -x * 0.055)
      for (const y of [7, 7.52]) box(side, deck, x, y, 0, 0.15, 0.13, 29)
    }
    batch(side)
  }
  box(structure, deck, 0, 9, 0, 40, 0.1, 40)
  batch(structure)
}
export function arena(scene: T.Scene) {
  scene.background = new T.Color('#061631')
  scene.fog = new T.FogExp2('#133261', 0.034)
  stadium(scene)
  scene.add(new T.HemisphereLight(0xe6f3ff, 0x89afff, 1.65))
  const key = new T.DirectionalLight(0xfff8ec, 2.12)
  key.position.set(-4, 9, -5)
  key.castShadow = true
  Object.assign(key.shadow.camera, {
    left: -9,
    right: 9,
    top: 9,
    bottom: -9,
    near: 0.2,
    far: 26,
  })
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.normalBias = 0.012
  key.shadow.bias = -0.0003
  scene.add(key)
  const rim = new T.DirectionalLight(0x83dfff, 2.15)
  rim.position.set(4, 3, -5)
  scene.add(rim)
  const fill = new T.DirectionalLight(0xffeedb, 1.25)
  fill.position.set(2, 4, 5)
  scene.add(fill)
  const surface = new T.MeshStandardMaterial({
    color: '#068aa5',
    roughness: 0.64,
  })
  const floor = mesh(scene, new T.PlaneGeometry(6.1, 13.4), surface)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  const apron = mesh(
    scene,
    new T.PlaneGeometry(35, 55),
    new T.MeshStandardMaterial({ color: '#12529b' }),
    0,
    -0.01,
    0,
  )
  apron.rotation.x = -Math.PI / 2
  apron.receiveShadow = true
  const lines = new T.Group(),
    posts = new T.Group()
  scene.add(lines, posts)
  const paint = lit('#e1faff')
  for (const s of [-1, 1]) {
    for (const x of [2.59, 3.03])
      box(lines, paint, x * s, 0.001, 0, 0.04, 0.002, 13.4)
    for (const z of [1.98, 5.94, 6.68])
      box(lines, paint, 0, 0.001, z * s, 6.1, 0.002, 0.04)
    box(lines, paint, 0, 0.001, 4.34 * s, 0.04, 0.002, 4.72)
    box(posts, '#123475', 3.08 * s, 0.104, 0, 0.28, 0.21, 0.69)
    rod(posts, '#2472df', [3.08 * s, 0, 0], [3.08 * s, 1.56, 0], 0.041)
  }
  const cord = texture(32, 32, (c) => {
    c.fillStyle = '#051127'
    c.fillRect(0, 0, 3, 32)
    c.fillRect(0, 0, 32, 3)
  })
  cord.wrapS = cord.wrapT = T.RepeatWrapping
  cord.repeat.set(246, 30)
  mesh(
    scene,
    new T.PlaneGeometry(6.13, 0.75),
    new T.MeshBasicMaterial({
      map: cord,
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
    }),
    0,
    1.151,
    0,
  )
  box(posts, paint, 0, 1.533, 0, 6.17, 0.045, 0.021)
  box(posts, '#071633', 0, 0.78, 0, 6.17, 0.012, 0.012)
  batch(posts, true)
  batch(lines)
  return { surface, apron: apron.material as T.MeshStandardMaterial }
}
