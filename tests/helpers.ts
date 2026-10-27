// Test helpers. Every test file uses vitest's fake timers (call useFakeClock() in beforeEach), so the
// link's heartbeat and timeouts run on the same virtual clock as the simulated arm.
import { afterEach, beforeEach, vi } from 'vitest'
import { ArmLink } from '../src/ble/session.ts'
import { SimTransport } from '../src/sim/simarm.ts'

export function useFakeClock() {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
}

/** Let promises settle without moving the clock. */
export const flush = () => vi.advanceTimersByTimeAsync(0)

/** Run the simulated arm and the page's timers together for `seconds` of virtual time. */
export async function run(t: SimTransport, seconds: number, step = 1 / 30, each?: (dt: number) => void) {
  for (let i = 0; i < Math.round(seconds / step); i++) {
    each?.(step)
    t.tick(step)
    await vi.advanceTimersByTimeAsync(step * 1000)
  }
}

/** A connected link to a manually stepped simulated arm. */
export async function connected(opts: ConstructorParameters<typeof SimTransport>[0] = {}) {
  const transport = new SimTransport({ ...opts, auto: false })
  const opening = ArmLink.open(transport, 200)
  opening.catch(() => {})
  await flush()
  await run(transport, 0.2)
  const link = await opening
  return { transport, link }
}
