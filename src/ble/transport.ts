// A Transport moves raw bytes to and from an arm. Two kinds exist: Bluetooth (the real arm) and the
// built-in simulator (practice mode, tests). Framing lives in the vendored codec, meaning in session.ts.
import { BLE } from '../vendor/protocol/messages.ts'

export interface Transport {
  /** Short description for the status line, e.g. "SixEyes-1A2B" or "Practice arm". */
  readonly name: string
  /** Send bytes (whole frames). The transport splits them if the link needs it. */
  send(bytes: Uint8Array): Promise<void>
  onData(cb: (bytes: Uint8Array) => void): void
  onClose(cb: () => void): void
  close(): void
}

export class BluetoothUnavailable extends Error {}

// Web Bluetooth has no types in TypeScript's DOM library, so this file talks to it loosely.
/* eslint-disable @typescript-eslint/no-explicit-any */

export class BleTransport implements Transport {
  readonly name: string
  private dataCbs: ((b: Uint8Array) => void)[] = []
  private closeCbs: (() => void)[] = []
  private writing: Promise<void> = Promise.resolve()
  private closed = false

  private constructor(private device: any, private rx: any) {
    this.name = device.name || 'SixEyes'
  }

  /** Opens the browser's device picker (must be called from a tap), connects, and starts listening. */
  static async connect(): Promise<BleTransport> {
    const bt = (navigator as any).bluetooth
    if (!bt) throw new BluetoothUnavailable('This browser cannot use Bluetooth.')
    const device = await bt.requestDevice({
      filters: [{ services: [BLE.service] }, { namePrefix: BLE.namePrefix }],
      optionalServices: [BLE.service],
    })
    const server = await device.gatt.connect()
    const service = await server.getPrimaryService(BLE.service)
    const rx = await service.getCharacteristic(BLE.rx)
    const tx = await service.getCharacteristic(BLE.tx)
    const t = new BleTransport(device, rx)
    tx.addEventListener('characteristicvaluechanged', (e: any) => {
      const v: DataView = e.target.value
      const bytes = new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength))
      t.dataCbs.forEach((cb) => cb(bytes))
    })
    device.addEventListener('gattserverdisconnected', () => t.handleClose())
    await tx.startNotifications()
    return t
  }

  send(bytes: Uint8Array): Promise<void> {
    // One write at a time, in order; BLE keeps order, and the receiver's parser reassembles split frames.
    this.writing = this.writing.then(async () => {
      for (let i = 0; i < bytes.length && !this.closed; i += BLE.chunkBytes) {
        await this.rx.writeValueWithoutResponse(bytes.slice(i, i + BLE.chunkBytes))
      }
    })
    return this.writing.catch(() => this.handleClose())
  }

  onData(cb: (bytes: Uint8Array) => void) {
    this.dataCbs.push(cb)
  }
  onClose(cb: () => void) {
    this.closeCbs.push(cb)
  }
  close() {
    if (this.device.gatt?.connected) this.device.gatt.disconnect()
    this.handleClose()
  }

  private handleClose() {
    if (this.closed) return
    this.closed = true
    this.closeCbs.forEach((cb) => cb())
  }
}
