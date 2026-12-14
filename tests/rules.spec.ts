import { test, expect } from '@playwright/test'
import { Score, inCourt, legalService } from '../src/rules'
import {
  advance,
  contact,
  launch,
  predict,
  shots,
  shuttle,
  timing,
} from '../src/flight'
test('rally scoring, deuce, cap, service, change ends and final game', () => {
  const score = new Score()
  score.points = [20, 20]
  score.award(1)
  expect(score.server).toBe(1)
  expect(score.history).toHaveLength(0)
  expect(score.award(1)).toBe(true)
  expect(score.games).toEqual([0, 1])
  score.points = [29, 29]
  score.award(0)
  expect(score.end).toBe(1)
  score.points = [10, 10]
  expect(score.award(0)).toBe(true)
  expect(score.award(1)).toBe(false)
  score.points = [20, 17]
  score.award(0)
  score.award(1)
  expect(score.winner).toBe(0)
  expect(score.points).toEqual([21, 17])
})
test('service box, rear and side tramlines, wheel and height faults', () => {
  const a = { x: 0, z: 4 },
    b = { x: 0, z: -4 }
  expect(inCourt({ x: 1.535, z: -6.7 }, 1)).toBe(true)
  expect(inCourt({ x: 1.536, z: 5 }, 0)).toBe(false)
  expect(inCourt({ x: 0, z: 1.97 }, 0)).toBe(false)
  expect(inCourt({ x: 0, z: 6 }, 0, true)).toBe(false)
  expect(inCourt({ x: 0, z: 5.94 }, 0, true)).toBe(true)
  expect(legalService(a, b, 0, 0.9, 2, true, true)).toBe(true)
  expect(legalService(a, b, 0, 1, 2, true, true)).toBe(false)
  expect(legalService(a, b, 0, 0.9, 2, false, true)).toBe(false)
})
test('drag, floor interpolation, net and constrained racket contact', () => {
  const b = { ...shuttle(), y: 1.5, z: 4, vz: 6 }
  expect(contact(b, { x: 0, z: 4.6 }, 0)).toBe(true)
  expect(contact(b, { x: 2, z: 4.6 }, 0)).toBe(false)
  expect(contact(b, { x: 0, z: 4.6 }, 1)).toBe(false)
  expect(timing(-0.16, 1)).toBe('Early')
  expect(timing(0.16, 1)).toBe('Late')
  expect(timing(0.01, 1)).toBe('Perfect')
  b.z = -0.01
  b.y = 1
  expect(advance(b)).toBe('Net')
  expect(b.vz).toBeLessThan(6)
})
test('all six flights reach distinct targets when struck high enough', () => {
  for (const shot of shots) {
    const b = { ...shuttle(), z: 3.9, y: shot === 'Serve' ? 0.78 : 2 }
    launch(b, shot, { x: 0.85, z: -5 })
    const f = predict(b)
    expect(f.event, shot).toBe('Floor')
    expect(f.landing.z).toBeCloseTo(-5, 2)
    expect(f.landing.x).toBeCloseTo(0.85, 2)
  }
})
