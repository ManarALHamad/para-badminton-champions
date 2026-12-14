import { test, expect } from '@playwright/test'
import { Match } from '../src/match'
import { movement } from '../src/movement'
import { dt } from '../src/flight'
const assist = { single: true, automatic: true, simple: false, window: 1 }
test('complete a quick match with actual AI rallies and scoring', async () => {
  const rig = await movement()
  try {
    let seed = 3
    const m = new Match(
      rig,
      'Medium',
      true,
      () => {},
      () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    )
    m.press(null, assist, 0)
    expect(m.phase).toBe('Countdown')
    let longest = 0,
      sequence = 0
    for (let i = 0; i < 120 * 180 && m.phase !== 'Result'; i++) {
      if (m.phase === 'Ready') {
        m.press(null, assist, 0)
        sequence = m.strokesPlayed - 1
      }
      if (
        m.phase === 'Rally' &&
        m.receiver === 0 &&
        m.forecast &&
        m.flight >= m.forecast.intercept.time - 0.08
      )
        m.press(null, assist, 0)
      m.step(dt, 0, 0, assist)
      longest = Math.max(longest, m.strokesPlayed - sequence)
    }
    expect(longest).toBeGreaterThanOrEqual(4)
    expect(m.phase).toBe('Result')
    expect(Math.max(...m.score.points)).toBe(5)
  } finally {
    rig.dispose()
  }
})
test('missing the return gives opponent service and finishes a standard match', async () => {
  const rig = await movement()
  try {
    const m = new Match(
      rig,
      'Hard',
      false,
      () => {},
      () => 0.55,
    )
    for (let i = 0; i < 120 * 350 && m.phase !== 'Result'; i++) {
      if (m.phase === 'Ready') m.press(null, assist, 0)
      m.step(dt, 0, 0, assist)
    }
    expect(m.score.winner).toBe(1)
    expect(m.score.history).toHaveLength(2)
  } finally {
    rig.dispose()
  }
})
test('deep serve outside the short service box loses the rally without a return', async () => {
  const rig = await movement()
  try {
    const m = new Match(
      rig,
      'Hard',
      true,
      () => {},
      () => 0.5,
    )
    m.step(3.1, 0, 0, assist)
    m.press(null, assist, 0, -1)
    expect(m.out).toBe(true)
    m.step(1.6, 0, 0, assist)
    expect(m.score.server).toBe(1)
    expect(m.message).toContain('Service out')
  } finally {
    rig.dispose()
  }
})
test('a queued swing outside racket reach cannot redirect the shuttle', async () => {
  const rig = await movement()
  try {
    const m = new Match(
      rig,
      'Medium',
      true,
      () => {},
      () => 0.5,
    )
    m.score.server = 1
    m.prepare()
    m.step(4.1, 0, 0, assist)
    const manual = { ...assist, automatic: false, single: false }
    const t = m.forecast!.intercept.time
    m.step(t - m.flight - 0.05, -1, 1, manual)
    m.press('Smash', manual, 0)
    m.step(0.24, -1, 1, manual)
    expect(m.strokesPlayed).toBe(1)
  } finally {
    rig.dispose()
  }
})
