// The whole page logic, end to end, against the simulated arm: connect, home, drive, record, replay, stop.
import { describe, expect, it } from 'vitest'
import { App, TICK_HZ } from '../src/app.ts'
import { MemoryStore } from '../src/motions/store.ts'
import { SimTransport } from '../src/sim/simarm.ts'
import type { PhonePose } from '../src/teleop/clutch.ts'
import { Fault, HomingState } from '../src/vendor/protocol/messages.ts'
import { flush, run, useFakeClock } from './helpers.ts'

useFakeClock()

const DT = 1 / TICK_HZ
const pose = (x = 0, y = 1, z = 0): PhonePose => ({ position: [x, y, z], orientation: [0, 0, 0, 1] })

async function setup() {
  const app = new App(new MemoryStore())
  await app.init()
  const transport = new SimTransport({ auto: false })
  const connecting = app.connectPractice(transport)
  await flush()
  await run(transport, 0.2)
  await connecting
  const step = (seconds: number) => run(transport, seconds, DT, (dt) => app.tick(dt))
  return { app, transport, step }
}

async function homed() {
  const s = await setup()
  await s.app.home()
  await s.step(3)
  expect(s.app.view().homing).toBe(HomingState.ready)
  return s
}

describe('App', () => {
  it('connects in practice mode and shows the arm as not homed', async () => {
    const { app } = await setup()
    const v = app.view()
    expect(v.connected).toBe(true)
    expect(v.practice).toBe(true)
    expect(v.homing).toBe(HomingState.unhomed)
  })

  it('will not start the clutch, record or replay before homing, and says why', async () => {
    const { app } = await setup()
    app.pressClutch(pose())
    expect(app.view().notice?.text).toMatch(/not homed/)
    expect(app.view().clutch).toBe(false)
    app.clearNotice()
    app.startRecord()
    expect(app.view().recording).toBe(false)
    expect(app.view().notice?.hint).toMatch(/Home/)
  })

  it('moves the arm when the phone moves with the clutch held', async () => {
    const { app, step, transport } = await homed()
    const before = [...transport.arm.measured]
    app.pressClutch(pose())
    for (let i = 0; i < 60; i++) {
      app.updatePose(pose(0, 1, -0.0015 * i)) // phone slides forward 9 cm over 2 s
      await step(DT)
    }
    app.releaseClutch()
    await step(1)
    const after = transport.arm.measured
    expect(after.slice(0, 5).some((v, i) => Math.abs(v - before[i]) > 0.01)).toBe(true)
    expect(transport.arm.faults & Fault.watchdog).toBe(0)
  })

  it('does nothing while the clutch is not held', async () => {
    const { app, step, transport } = await homed()
    const before = [...transport.arm.target]
    app.updatePose(pose(0, 1, -0.5))
    await step(1)
    expect(transport.arm.target).toEqual(before)
  })

  it('opens and closes the gripper with the buttons', async () => {
    const { app, step, transport } = await homed()
    app.setGripper(1)
    await step(0.5)
    app.setGripper(0)
    await step(0.5)
    expect(transport.arm.measured[5]).toBeGreaterThan(20)
    const opened = transport.arm.measured[5]
    app.setGripper(-1)
    await step(2)
    app.setGripper(0)
    expect(transport.arm.measured[5]).toBeLessThan(opened)
  })

  it('follows a thumb position smoothly and stops when the thumb lifts', async () => {
    const { app, step, transport } = await homed()
    app.setGripperGoal(80)
    await step(0.1)
    expect(app.view().gripper).toBeLessThan(40) // slew-limited, not a jump
    await step(1)
    expect(app.view().gripper).toBeCloseTo(80, 0)
    expect(transport.arm.measured[5]).toBeGreaterThan(40)
    app.setGripperGoal(null)
    await step(0.5)
    expect(app.view().gripper).toBeCloseTo(80, 0)
  })

  it('records a motion, saves it, and replays it', async () => {
    const { app, step, transport } = await homed()
    app.startRecord()
    expect(app.view().recording).toBe(true)
    app.pressClutch(pose())
    for (let i = 0; i < 45; i++) {
      app.updatePose(pose(0, 1 + i * 0.002, -i * 0.002)) // forward and up for 1.5 s
      await step(DT)
    }
    app.releaseClutch()
    await step(0.5)
    await app.stopRecord('reach')
    await flush()
    expect(app.view().recording).toBe(false)
    expect(app.view().motions.map((m) => m.name)).toEqual(['reach'])
    const recorded = app.view().motions[0].samples
    expect(recorded.length).toBeGreaterThan(40)

    // Go back home position, then replay.
    app.setGripper(0)
    const endPose = [...transport.arm.measured]
    await app.home()
    await step(3)
    app.replaySpeed = 1
    app.replay('reach')
    expect(app.view().replay?.name).toBe('reach')
    await step(8)
    expect(app.view().replay).toBeNull() // finished by itself
    expect(app.view().notice?.text).toMatch(/Replay finished/)
    endPose.slice(0, 5).forEach((v, i) => expect(Math.abs(transport.arm.measured[i] - v)).toBeLessThan(0.05))
  })

  it('stop aborts a replay at once and holds position', async () => {
    const { app, step, transport } = await homed()
    app.startRecord()
    app.pressClutch(pose())
    for (let i = 0; i < 90; i++) {
      app.updatePose(pose(0, 1, -i * 0.002)) // 3 s of slow forward movement
      await step(DT)
    }
    app.releaseClutch()
    await app.stopRecord('long')
    await app.home()
    await step(3)
    app.replay('long')
    await step(1.5)
    expect(app.view().replay).not.toBeNull()
    await app.stop()
    expect(app.view().replay).toBeNull()
    const held = [...transport.arm.measured]
    await step(1)
    expect(transport.arm.measured).toEqual(held)
  })

  it('a dropped connection ends the replay and tells the user, and the arm stops by itself', async () => {
    const { app, step, transport } = await homed()
    app.startRecord()
    app.pressClutch(pose())
    for (let i = 0; i < 90; i++) {
      app.updatePose(pose(0, 1, -i * 0.002)) // 3 s of slow forward movement
      await step(DT)
    }
    app.releaseClutch()
    await app.stopRecord('drop')
    await app.home()
    await step(3)
    app.replay('drop')
    await step(1.5)
    const stopped = transport.arm.measured[0]
    transport.close()
    await flush()
    expect(app.view().connected).toBe(false)
    expect(app.view().replay).toBeNull()
    expect(app.view().notice?.hint).toMatch(/arm stops by itself/)
    await run(transport, 1)
    expect(transport.arm.faults & Fault.watchdog).not.toBe(0)
    expect(Math.abs(transport.arm.measured[0] - stopped)).toBeLessThan(0.3)
  })

  it('imports and exports motions, and rejects bad files politely', async () => {
    const { app } = await setup()
    await app.importMotion('nonsense')
    expect(app.view().notice?.text).toMatch(/not valid JSON/)
    const good = JSON.stringify({ version: 1, name: 'shared', createdAt: '2026-10-27T00:00:00Z', samples: [{ t: 0, joints: [0, 0, 0, 0, 0, 0] }, { t: 1, joints: [0.2, 0, 0, 0, 0, 10] }] })
    await app.importMotion(good)
    expect(app.view().motions.map((m) => m.name)).toEqual(['shared'])
    expect(JSON.parse(app.exportMotion('shared')!).name).toBe('shared')
  })

  it('a hardware e-stop ends recording and shows what to do', async () => {
    const { app, step, transport } = await homed()
    app.startRecord()
    await step(0.5)
    transport.arm.pressEstop()
    await step(0.3)
    expect(app.view().recording).toBe(false)
    expect(app.view().notice?.hint).toMatch(/e-stop/i)
  })
})
