// The Bluetooth contract with the firmware, and the advice shown when the arm cannot be reached.
import { describe, expect, it, vi } from 'vitest'
import { App, PAIRING_HINT } from '../src/app.ts'
import type { Transport } from '../src/ble/transport.ts'
import { MemoryStore } from '../src/motions/store.ts'
import { BLE } from '../src/vendor/protocol/messages.ts'
import { flush, useFakeClock } from './helpers.ts'

useFakeClock()

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** A Bluetooth link that connects but never answers, like an arm that turned the phone away. */
class SilentTransport implements Transport {
  readonly name = 'SixEyes-TEST'
  private closeCbs: (() => void)[] = []
  async send() {}
  onData() {}
  onClose(cb: () => void) {
    this.closeCbs.push(cb)
  }
  close() {
    this.closeCbs.forEach((cb) => cb())
  }
}

describe('Bluetooth contract with the firmware', () => {
  // These are the IDs in sixeyes/firmware/joint_node/src/modules/comms/ble/ble_transport.cpp.
  it('uses the firmware GATT service and characteristics', () => {
    expect(BLE.service).toBe('53495845-5945-5300-0001-000000000000')
    expect(BLE.rx).toBe('53495845-5945-5300-0002-000000000000')
    expect(BLE.tx).toBe('53495845-5945-5300-0003-000000000000')
    expect(BLE.namePrefix).toBe('SixEyes')
  })
})

describe('when the arm cannot be reached', () => {
  it('suggests pairing when a real arm connects but does not answer', async () => {
    const app = new App(new MemoryStore())
    const connecting = app.connectTransport(new SilentTransport(), false)
    await advance(3000)
    await connecting
    const v = app.view()
    expect(v.connected).toBe(false)
    expect(v.notice?.text).toMatch(/did not answer/)
    expect(v.notice?.hint).toBe(PAIRING_HINT)
    expect(v.notice?.hint).toMatch(/BOOT/)
    expect(v.notice?.hint).toMatch(/first minute/)
  })

  it('does not show pairing advice in practice mode', async () => {
    const app = new App(new MemoryStore())
    const connecting = app.connectTransport(new SilentTransport(), true)
    await advance(3000)
    await connecting
    expect(app.view().notice?.hint).not.toMatch(/BOOT/)
  })

  it('suggests pairing when the browser refuses the connection', async () => {
    // In Node there is no Bluetooth, so connectBle() fails the same way a refused connection does.
    const app = new App(new MemoryStore())
    await app.connectBle()
    await flush()
    expect(app.view().notice?.text).toBe('Could not connect to the arm.')
    expect(app.view().notice?.hint).toMatch(/BOOT/)
  })
})
