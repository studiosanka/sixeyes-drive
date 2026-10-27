import { describe, expect, it } from 'vitest'
import type { PhonePose } from '../src/teleop/clutch.ts'
import { Teleop } from '../src/teleop/teleop.ts'
import { forwardKinematics } from '../src/vendor/kinematics/kinematics.ts'

const at = (forward: number, up: number, left: number): PhonePose => ({ position: [-left, 1 + up, -forward], orientation: [0, 0, 0, 1] })
const drive = (t: Teleop, forward: number, up: number, left: number, steps = 30) => {
  for (let i = 1; i <= steps; i++) t.update(at((forward * i) / steps, (up * i) / steps, (left * i) / steps))
  for (let i = 0; i < 5; i++) t.update(at(forward, up, left)) // hold still for a few frames: the solver settles
}

describe('Teleop', () => {
  const start = (q = [0, 0.4, 1.3, -0.6, 0]) => {
    const t = new Teleop()
    t.syncFrom([...q, 0])
    t.pressClutch(at(0, 0, 0))
    return { t, from: forwardKinematics(q).position }
  }

  it('moves the gripper where the phone moves', () => {
    for (const [forward, up, left] of [[0.05, 0, 0], [0, 0.05, 0], [0, 0, 0.05], [0.04, -0.03, 0.02]]) {
      const { t, from } = start()
      drive(t, forward, up, left)
      const p = forwardKinematics(t.q).position
      expect(p[0]).toBeCloseTo(from[0] + forward, 2)
      expect(p[1]).toBeCloseTo(from[1] + left, 2)
      expect(p[2]).toBeCloseTo(from[2] + up, 2)
      expect(t.outOfReach).toBe(false)
    }
  })

  it('also works from the straight-up pose (where the arm starts after homing)', () => {
    const { t } = start([0, 0, 0, 0, 0])
    drive(t, 0.1, -0.05, 0)
    expect(t.outOfReach).toBe(false)
  })

  it('says so when the phone asks for a point the arm cannot reach, and stays inside the limits', () => {
    const { t } = start()
    drive(t, 1.5, 0, 0)
    expect(t.outOfReach).toBe(true)
    t.targets().slice(0, 5).forEach((v) => expect(Math.abs(v)).toBeLessThanOrEqual(3.01))
  })

  it('does nothing while the clutch is not held', () => {
    const t = new Teleop()
    t.syncFrom([0, 0.3, 0.8, -0.4, 0, 0])
    const before = t.targets()
    t.update(at(0.3, 0, 0))
    expect(t.targets()).toEqual(before)
  })

  it('the gripper opens and closes at a steady rate, within 0..100', () => {
    const t = new Teleop()
    t.moveGripper(1, 0.5)
    expect(t.gripper).toBe(40)
    t.moveGripper(1, 5)
    expect(t.gripper).toBe(100)
    t.moveGripper(-1, 5)
    expect(t.gripper).toBe(0)
  })
})
