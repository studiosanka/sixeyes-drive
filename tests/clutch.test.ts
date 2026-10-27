import { describe, expect, it } from 'vitest'
import { ClutchMapper, quatToMat3, xrToArm, type PhonePose, type Quat } from '../src/teleop/clutch.ts'
import { forwardKinematics } from '../src/vendor/kinematics/kinematics.ts'

const IDENTITY: Quat = [0, 0, 0, 1]
const yaw = (a: number): Quat => [0, Math.sin(a / 2), 0, Math.cos(a / 2)] // rotation about the vertical axis in WebXR (y up)
const pose = (position: [number, number, number], orientation: Quat = IDENTITY): PhonePose => ({ position, orientation })
const tool = () => forwardKinematics([0, 0.3, 0.5, -0.2, 0])
const near = (a: number[], b: number[], tol = 1e-9) => a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(tol))

describe('axis conventions', () => {
  it('maps WebXR (x right, y up, -z forward) to the arm (x forward, y left, z up)', () => {
    near(xrToArm([0, 0, -1]), [1, 0, 0]) // forward
    near(xrToArm([-1, 0, 0]), [0, 1, 0]) // left
    near(xrToArm([0, 1, 0]), [0, 0, 1]) // up
  })
  it('turns a quaternion into the right rotation matrix', () => {
    near(quatToMat3(IDENTITY), [1, 0, 0, 0, 1, 0, 0, 0, 1])
    near(quatToMat3(yaw(Math.PI / 2)), [0, 0, 1, 0, 1, 0, -1, 0, 0])
  })
})

describe('ClutchMapper', () => {
  it('does not move the gripper until the phone moves', () => {
    const m = new ClutchMapper()
    const t = tool()
    m.start(pose([0.3, 1.2, -0.4]), t)
    const out = m.update(pose([0.3, 1.2, -0.4]))
    near(out.position, t.position)
    near(out.rotation, t.rotation)
  })

  it('moving the phone forward moves the gripper forward, by the same distance', () => {
    const m = new ClutchMapper(1)
    const t = tool()
    m.start(pose([0, 1, 0]), t)
    const out = m.update(pose([0, 1, -0.1])) // 10 cm forward (the phone points along -z)
    near(out.position, [t.position[0] + 0.1, t.position[1], t.position[2]])
  })

  it('up is up, left is left', () => {
    const m = new ClutchMapper(1)
    const t = tool()
    m.start(pose([0, 1, 0]), t)
    near(m.update(pose([0, 1.05, 0])).position, [t.position[0], t.position[1], t.position[2] + 0.05])
    near(m.update(pose([-0.05, 1, 0])).position, [t.position[0], t.position[1] + 0.05, t.position[2]])
  })

  it('scale makes small hand movements bigger (or smaller)', () => {
    const m = new ClutchMapper(2)
    const t = tool()
    m.start(pose([0, 1, 0]), t)
    near(m.update(pose([0, 1, -0.1])).position, [t.position[0] + 0.2, t.position[1], t.position[2]])
  })

  it('"forward" is whichever way the phone points when you press, not a fixed compass direction', () => {
    const m = new ClutchMapper(1)
    const t = tool()
    // The phone is turned 90 degrees to the left when the clutch is pressed...
    const facing = yaw(Math.PI / 2)
    m.start(pose([0, 1, 0], facing), t)
    // ...and moves along its own forward, which is now world -x in WebXR.
    const out = m.update(pose([-0.1, 1, 0], facing))
    near(out.position, [t.position[0] + 0.1, t.position[1], t.position[2]])
  })

  it('turning the phone turns the gripper by the same angle, about the vertical axis', () => {
    const m = new ClutchMapper(1)
    const t = forwardKinematics([0, 0, 0, 0, 0])
    m.start(pose([0, 1, 0]), t)
    const out = m.update(pose([0, 1, 0], yaw(Math.PI / 6)))
    // a turn of +30 degrees about the vertical axis rotates the gripper's x axis towards +y
    expect(out.rotation[3]).toBeCloseTo(Math.sin(Math.PI / 6), 6)
    expect(out.rotation[0]).toBeCloseTo(Math.cos(Math.PI / 6), 6)
  })

  it('a new press starts from where the gripper is now (like lifting a mouse)', () => {
    const m = new ClutchMapper(1)
    m.start(pose([0, 1, 0]), tool())
    const moved = m.update(pose([0, 1, -0.2]))
    m.start(pose([0.5, 1.3, 0.2]), { position: moved.position, rotation: moved.rotation })
    near(m.update(pose([0.5, 1.3, 0.2])).position, moved.position)
  })
})
