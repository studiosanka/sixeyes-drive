import { describe, expect, it } from 'vitest'
import { ArmError, ArmLink } from '../src/ble/session.ts'
import { SimTransport } from '../src/sim/simarm.ts'
import { Fault, HomingState } from '../src/vendor/protocol/messages.ts'
import { connected, flush, run, useFakeClock } from './helpers.ts'

useFakeClock()

describe('ArmLink with the simulated arm', () => {
  it('connects, reads versions and streams state', async () => {
    const { link } = await connected()
    expect(link.info?.protocolVersion).toBe(1)
    expect(link.info?.firmware).toBe('0.1.0')
    expect(link.state?.homing).toBe(HomingState.unhomed)
  })

  it('explains a protocol mismatch', async () => {
    const t = new SimTransport({ protocolVersion: 99, auto: false })
    const opening = ArmLink.open(t, 200)
    opening.catch(() => {})
    await flush()
    await expect(opening).rejects.toThrow(/mismatch/)
  })

  it('refuses to move before homing, in plain words', async () => {
    const { link, transport } = await connected()
    const refusals: ArmError[] = []
    link.onRefusal((e) => refusals.push(e))
    link.sendTargets([0.1, 0, 0, 0, 0, 0])
    await flush()
    expect(refusals[0].message).toMatch(/not homed/)
    expect(refusals[0].hint).toMatch(/Home/)
    transport.close()
  })

  it('homes, then follows targets within the speed cap', async () => {
    const { link, transport } = await connected()
    await link.home()
    await run(transport, 3)
    expect(link.state?.homing).toBe(HomingState.ready)
    link.sendTargets([0.5, 0, 0, 0, 0, 40])
    await run(transport, 0.2)
    expect(link.state!.measured[0]).toBeLessThan(0.5) // base is limited to 1 rad/s
    expect(link.state!.measured[0]).toBeGreaterThan(0.1)
    await run(transport, 1)
    expect(link.state!.measured[0]).toBeCloseTo(0.5, 2)
    expect(link.state!.measured[5]).toBeCloseTo(40, 0)
  })

  it('keeps the arm alive with heartbeats while ready, so it does not hit the 200 ms watchdog', async () => {
    const { link, transport } = await connected({})
    await link.home()
    await run(transport, 3)
    link.sendTargets([1.0, 0, 0, 0, 0, 0])
    await run(transport, 1.5)
    expect(link.state!.faults & Fault.watchdog).toBe(0)
    expect(link.state!.measured[0]).toBeCloseTo(1.0, 2)
  })

  it('reports a lost connection', async () => {
    const { link, transport } = await connected()
    let closed = false
    link.onClose(() => (closed = true))
    transport.close()
    expect(closed).toBe(true)
    await expect(link.home()).rejects.toThrow(/Not connected/)
  })
})
