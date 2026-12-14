import { test, expect } from '@playwright/test'
import { movement } from '../src/movement'
import { dt } from '../src/flight'
import { Match } from '../src/match'

test('lateral practice input translates immediately without drifting in depth', async () => {
  const rig = await movement()
  try {
    rig.reset()
    const c = rig.chairs[0]
    const depth = c.z
    rig.step(dt, 1, 0)
    expect(c.x).toBeGreaterThan(0.003)
    for (let i = 1; i < 12; i++) rig.step(dt, 1, 0)
    expect(c.x).toBeGreaterThan(0.19)
    expect(c.z).toBeCloseTo(depth, 4)
    expect(c.yaw).toBeLessThan(0)
    expect(c.left).not.toBe(c.right)
  } finally {
    rig.dispose()
  }
})

test('forward movement faces the net after switching diagonals', async () => {
  const rig = await movement()
  try {
    rig.reset()
    const c = rig.chairs[0]
    for (let i = 0; i < 60; i++) rig.step(dt, 1, 0)
    for (let i = 0; i < 27; i++) rig.step(dt, -1, -1)
    const depth = c.z
    for (let i = 0; i < 35; i++) rig.step(dt, 0, -1)
    expect(c.z).toBeLessThan(depth)
    expect(Math.abs(c.yaw)).toBeLessThan(0.2)
  } finally {
    rig.dispose()
  }
})

test('reversing manual singles input quickly reverses lateral travel', async () => {
  const rig = await movement()
  try {
    const match = new Match(
      rig,
      'Medium',
      true,
      () => {},
      () => 0.5,
    )
    const manual = { automatic: false, simple: false, single: false, window: 1 }
    const c = rig.chairs[0]
    match.step(3.1, 0, 0, manual)
    match.press(null, manual, 0)
    expect(match.phase).toBe('Rally')
    for (let i = 0; i < 24; i++) match.step(dt, 1, 0, manual)
    const beforeReverse = c.x
    for (let i = 0; i < 6; i++) match.step(dt, -1, 0, manual)
    const afterSixSteps = c.x
    match.step(dt, -1, 0, manual)
    expect(c.x).toBeLessThan(afterSixSteps)
    for (let i = 7; i < 12; i++) match.step(dt, -1, 0, manual)
    expect(c.x).toBeLessThan(beforeReverse)
  } finally {
    rig.dispose()
  }
})

test('chairs accelerate, turn, brake and remain inside the singles lane', async () => {
  const rig = await movement()
  try {
    rig.reset(true)
    const c = rig.chairs[0]
    rig.drive(0, 1, -1)
    rig.integrate()
    expect(c.speed).toBeLessThan(1)
    expect(c.yaw).toBeLessThan(0)
    for (let i = 0; i < 3 / dt; i++) {
      rig.drive(0, 1, -1)
      rig.drive(1, -1, 1)
      rig.integrate()
    }
    expect(c.x).toBeCloseTo(1.045, 1)
    expect(c.z).toBeCloseTo(2.47, 1)
    expect(rig.chairs[1].z).toBeCloseTo(-2.47, 1)
    for (let i = 0; i < 60; i++) {
      rig.drive(0, 0, 0)
      rig.integrate()
    }
    expect(c.speed).toBe(0)
    rig.reset()
    for (let i = 0; i < 150; i++) rig.step(dt, 1, 0)
    expect(c.x).toBeGreaterThan(2.4)
  } finally {
    rig.dispose()
  }
})
test('lateral input after automatic depth settles does not oscillate', async () => {
  const rig = await movement()
  try {
    rig.reset()
    for (let i = 0; i < 200; i++) rig.step(dt, 0, 0, 2)
    for (let i = 0; i < 140; i++) rig.step(dt, 1, 0, 2)
    expect(rig.chairs[0].x).toBeGreaterThan(1.9)
  } finally {
    rig.dispose()
  }
})
