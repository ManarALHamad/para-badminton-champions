import { test, expect } from '@playwright/test'
import { classes, seated, full, shoulder, type Sport } from '../src/sport'
import { movement } from '../src/movement'
import { Match } from '../src/match'
import { validLanding, legalService, courtFor } from '../src/rules'
import { shuttle, contact } from '../src/flight'
import { athlete } from '../src/athlete'
import { defaultPlayer, parsePlayer, looks } from '../src/profile'
import { release, loadParts, unloadModels } from '../src/models'
import * as T from 'three'

const manual = { simple: false, single: false, automatic: false, window: 1 }
for (const sport of Object.keys(classes) as Sport[]) {
  test(
    sport + ' service, rally area, reach and movement boundaries',
    async () => {
      const rig = await movement()
      try {
        const c = courtFor(sport)
        expect(validLanding({ x: 0, z: 0.72 }, 0, false, sport, 0)).toBe(
          !seated(sport),
        )
        expect(validLanding({ x: 0, z: 6.65 }, 0, true, sport, 0)).toBe(
          !seated(sport),
        )
        expect(validLanding({ x: 0, z: 1.7 }, 0, true, sport, 0)).toBe(false)
        expect(validLanding({ x: 1.49, z: 4 }, 0, true, sport, 0)).toBe(
          sport !== 'SL3',
        )
        expect(validLanding({ x: 2.55, z: 4 }, 0, false, sport, 0)).toBe(
          full(sport),
        )
        expect(validLanding({ x: -1, z: -4 }, 1, true, sport, 0)).toBe(true)
        expect(validLanding({ x: -1, z: -4 }, 1, true, sport, 1)).toBe(
          !full(sport),
        )
        rig.reset(true, 0, sport)
        expect(
          legalService(
            rig.chairs[0],
            rig.chairs[1],
            0,
            1.2,
            3,
            true,
            true,
            sport,
          ),
        ).toBe(false)
        expect(
          contact(
            { ...shuttle(), y: shoulder(sport), vz: 3, z: 4 },
            { x: 0, z: 4.6 },
            0,
            sport,
          ),
        ).toBe(true)
        expect(
          contact(
            { ...shuttle(), y: 3.5, vz: 3, z: 4 },
            { x: 0, z: 4.6 },
            0,
            sport,
          ),
        ).toBe(false)
        for (let i = 0; i < 330; i++) {
          rig.drive(0, 1, -1)
          rig.integrate()
        }
        expect(rig.chairs[0].x).toBeCloseTo(c.half - c.radius, 1)
        expect(rig.chairs[0].z).toBeGreaterThanOrEqual(c.short + c.radius)
      } finally {
        rig.dispose()
      }
    },
  )
  test(
    sport + ' AI, quick, standard, two-player and free rallies',
    async () => {
      const rig = await movement()
      try {
        for (const [quick, pvp, free] of [
          [true, false, false],
          [false, false, false],
          [true, true, true],
          [true, true, false],
          [false, true, false],
        ]) {
          const m = new Match(
            rig,
            'Hard',
            quick,
            () => {},
            () => 0.52,
            pvp,
            free,
            sport,
          )
          m.step(3.1, 0, 0, manual)
          m.press(null, manual, 0)
          expect(m.phase).toBe('Rally')
          expect(m.out).toBe(false)
          for (let i = 0; i < 1200 && m.phase !== 'Result'; i++) {
            if (m.phase === 'Ready') m.pressFor(m.score.server, null, manual, 0)
            m.step(0.5, 0, 0, manual)
          }
          expect(m.phase).toBe('Result')
          expect(m.score.history.length).toBe(quick ? 1 : 2)
        }
      } finally {
        rig.dispose()
      }
    },
  )
}
test('profile rejects unsafe display names and unknown equipment', () => {
  for (const entry of [
    { name: '<img>' },
    { sport: 'Z' },
    { country: 'XYZ' },
    { wheel: 'invalid' },
  ])
    expect(parsePlayer({ ...defaultPlayer, ...entry })).toBeNull()
  for (const [key, values] of Object.entries(looks))
    for (const value of values)
      expect(parsePlayer({ ...defaultPlayer, [key]: value })).toBeTruthy()
})
test('every procedural rig animates, a glTF part loads, and invalid assets retain the fallback', async () => {
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Racket', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [
      {
        byteLength: 36,
        uri: 'data:application/octet-stream;base64,AAAAAAAAAAAAAAAAAACAPwAAAAAAAAAAAAAAAAAAgD8AAAAA',
      },
    ],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
  }
  const url = 'data:model/gltf+json,' + encodeURIComponent(JSON.stringify(gltf))
  Object.assign(globalThis, {
    document: {
      createElement: () => ({
        getContext: () =>
          new Proxy(
            {},
            {
              get: (_, prop) =>
                prop === 'createRadialGradient'
                  ? () => ({ addColorStop() {} })
                  : () => {},
            },
          ),
      }),
    },
  })
  if (!globalThis.ProgressEvent)
    Object.assign(globalThis, { ProgressEvent: class {} })
  for (const sport of Object.keys(classes) as Sport[])
    for (const model of looks.model) {
      const a = athlete(
        false,
        { ...defaultPlayer, sport, model },
        model === 'Male',
      )
      expect(a.wheels.length).toBe(seated(sport) ? 2 : 0)
      expect(a.legs.length).toBe(seated(sport) ? 0 : 2)
      a.animate(0.12, 3, 0.4, false)
      expect(a.upper.rotation.z).not.toBe(0)
      a.animate(0.12, 0, 0, false, 1)
      expect(a.pivot.rotation.x).toBeGreaterThan(2)
      expect(await loadParts(a, 'data:model/gltf+json,invalid')).toBe(false)
      expect(a.bat.children[0]).toBeInstanceOf(T.Mesh)
      expect(await loadParts(a, url)).toBe(true)
      expect(a.bat.getObjectByName('Racket')).toBeTruthy()
      release(a)
    }
  unloadModels()
  Reflect.deleteProperty(globalThis, 'document')
})
