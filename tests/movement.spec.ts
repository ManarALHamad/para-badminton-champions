import { test, expect } from '@playwright/test'
import { movement } from '../src/movement'
import { dt } from '../src/flight'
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
