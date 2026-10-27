// The simulated arm must obey the same rules as sixeyes-host/protocol/PROTOCOL.md.
import { describe, expect, it } from 'vitest'
import { Fault, HomingState } from '../src/vendor/protocol/messages.ts'
import { connected, run, useFakeClock } from './helpers.ts'

async function ready() {
  const c = await connected()
  await c.link.home()
  await run(c.transport, 3)
  return c
}

useFakeClock()

describe('SimArm rules', () => {
  it('clamps targets to the joint limits and flags it', async () => {
    const { transport, link } = await ready()
    link.sendTargets([99, 0, 0, 0, 0, 500])
    await run(transport, 0.2)
    expect(link.state!.target[0]).toBeLessThanOrEqual(3.0)
    expect(link.state!.target[5]).toBe(100)
    expect(link.state!.faults & Fault.joint_limit).not.toBe(0)
  })

  it('rejects non-numbers', async () => {
    const { transport, link } = await ready()
    const before = [...link.state!.target]
    link.sendTargets([NaN, 0, 0, 0, 0, 0])
    await run(transport, 0.2)
    expect(link.state!.target).toEqual(before)
  })

  it('stops by itself when the host goes quiet for 200 ms', async () => {
    const { transport, link } = await ready()
    link.sendTargets([2, 0, 0, 0, 0, 0])
    await run(transport, 0.1)
    link.close() // silences the link's own heartbeat; the arm is now on its own
    await run(transport, 1)
    expect(transport.arm.faults & Fault.watchdog).not.toBe(0)
    expect(transport.arm.measured[0]).toBeLessThan(1.0)
  })

  it('the hardware e-stop faults the arm until cleared and homed again', async () => {
    const { transport, link } = await ready()
    transport.arm.pressEstop()
    await run(transport, 0.2)
    expect(link.state!.homing).toBe(HomingState.fault)
    await expect(link.clearFault()).rejects.toThrow(/fault/)
    transport.arm.releaseEstop()
    await link.clearFault()
    await run(transport, 0.2)
    expect(link.state!.homing).toBe(HomingState.unhomed)
  })

  it('stop holds position and stays ready', async () => {
    const { transport, link } = await ready()
    link.sendTargets([2, 0, 0, 0, 0, 0])
    await run(transport, 0.2)
    await link.stop()
    const held = transport.arm.measured[0]
    await run(transport, 1)
    expect(transport.arm.measured[0]).toBe(held)
    expect(link.state!.homing).toBe(HomingState.ready)
  })
})
