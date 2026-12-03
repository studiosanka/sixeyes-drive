import { describe, expect, it } from 'vitest'
import { ARC_GAIN, GripperThumb, arcPoint, arcPosition } from '../src/ui/arc.ts'
import { GRIPPER_SLEW, Teleop } from '../src/teleop/teleop.ts'

const W = 360
const H = 400

describe('arc position', () => {
  it('runs from bottom-left (closed) to straight up (open) for the right hand', () => {
    expect(arcPosition(20, H - 2, W, H, 'right')).toBeCloseTo(0, 1)
    expect(arcPosition(W - 2, 20, W, H, 'right')).toBeCloseTo(1, 1)
    expect(arcPosition(W - 150, H - 150, W, H, 'right')).toBeCloseTo(0.5, 2)
  })
  it('mirrors for the left hand', () => {
    expect(arcPosition(W - 20, H - 2, W, H, 'left')).toBeCloseTo(0, 1)
    expect(arcPosition(2, 20, W, H, 'left')).toBeCloseTo(1, 1)
    expect(arcPosition(150, H - 150, W, H, 'left')).toBeCloseTo(0.5, 2)
  })
  it('ignores the dead spot at the pivot', () => {
    expect(arcPosition(W - 5, H - 5, W, H, 'right')).toBeNull()
  })
  it('draws its ends on the matching corners and edges', () => {
    const a = arcPoint(0, W, H, 300, 'right')
    expect(a.x).toBeCloseTo(W - 300)
    expect(a.y).toBeCloseTo(H)
    const b = arcPoint(1, W, H, 300, 'left')
    expect(b.x).toBeCloseTo(0)
    expect(b.y).toBeCloseTo(H - 300)
  })
})

describe('gripper thumb', () => {
  it('does not move the gripper on the first touch, then follows the slide in proportion', () => {
    const g = new GripperThumb()
    g.down(0.2, 40)
    expect(g.move(0.2, 40)).toBeCloseTo(40)
    expect(g.move(0.2 + 0.1, 40)).toBeCloseTo(40 + 0.1 * ARC_GAIN * 100)
    expect(g.move(0.2 - 0.1, 40)).toBeCloseTo(40 - 0.1 * ARC_GAIN * 100)
  })
  it('clamps to the gripper range and starts fresh after lifting', () => {
    const g = new GripperThumb()
    g.down(0.1, 90)
    expect(g.move(1, 90)).toBe(100)
    g.up()
    g.down(0.9, 100)
    expect(g.move(0.9, 100)).toBeCloseTo(100)
  })
  it('keeps what it has in the dead spot', () => {
    const g = new GripperThumb()
    g.down(0.5, 50)
    expect(g.move(null, 50)).toBeNull()
  })
})

describe('smooth gripper', () => {
  it('follows the goal no faster than the slew limit', () => {
    const t = new Teleop()
    t.gripper = 0
    t.setGripperGoal(100)
    t.stepGripper(0.1)
    expect(t.gripper).toBeCloseTo(GRIPPER_SLEW * 0.1)
    for (let i = 0; i < 20; i++) t.stepGripper(0.1)
    expect(t.gripper).toBe(100)
    t.setGripperGoal(0)
    t.stepGripper(0.1)
    expect(t.gripper).toBeCloseTo(100 - GRIPPER_SLEW * 0.1)
  })
  it('does nothing without a goal', () => {
    const t = new Teleop()
    t.gripper = 30
    expect(t.stepGripper(1)).toBe(false)
    expect(t.gripper).toBe(30)
  })
})
