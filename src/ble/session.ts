// ArmLink: the conversation with the arm (handshake, commands, state, heartbeat) over any Transport.
import { encodeFrame, FrameParser } from '../vendor/protocol/codec.ts'
import * as m from '../vendor/protocol/messages.ts'
import type { Transport } from './transport.ts'

/** Something went wrong. `message` says what, `hint` says what to try (both in plain words). */
export class ArmError extends Error {
  constructor(message: string, public hint = '') {
    super(message)
  }
}

const REFUSALS: Record<number, [string, string]> = {
  [m.Status.bad_version]: ['The arm and this page speak different protocol versions.', "Update the arm's firmware, or reload this page to get the latest."],
  [m.Status.not_homed]: ['The arm is not homed yet.', 'Press Home first.'],
  [m.Status.not_in_control]: ['Another device is in control of the arm.', 'Disconnect the computer, or switch control back to the phone.'],
  [m.Status.bad_args]: ['The arm rejected the values.', 'Try again; if it keeps happening, tell the team.'],
  [m.Status.faulted]: ['The arm has a fault.', 'Check the e-stop button, then clear the fault and home again.'],
  [m.Status.unsupported]: ["This arm's firmware cannot do that yet.", 'Update the firmware.'],
  [m.Status.busy]: ['The arm is busy moving.', 'Wait until it stops.'],
}

export interface ArmState {
  tMs: number
  homing: number
  controlSource: number
  faults: number
  /** Where the joints are now: five angles in radians, then the gripper 0..100. */
  measured: number[]
  /** The last target the arm accepted. */
  target: number[]
}

export interface Info {
  protocolVersion: number
  firmware: string
  capabilities: number
}

interface Pending {
  resolve: () => void
  reject: (e: ArmError) => void
  timer: ReturnType<typeof setTimeout>
}

export class ArmLink {
  info: Info | null = null
  state: ArmState | null = null
  private parser = new FrameParser()
  private seq = 0
  private pending = new Map<string, Pending>()
  private stateCbs: ((s: ArmState) => void)[] = []
  private closeCbs: (() => void)[] = []
  private refusalCbs: ((e: ArmError) => void)[] = []
  private beat: ReturnType<typeof setInterval> | undefined
  private closed = false

  constructor(private transport: Transport, private ackTimeoutMs = 1500, heartbeatMs = 50) {
    transport.onData((bytes) => this.receive(bytes))
    transport.onClose(() => this.handleClose())
    // Keeps the arm's 200 ms watchdog fed whenever the arm is ready and we are in control.
    this.beat = setInterval(() => {
      const s = this.state
      if (s && s.homing === m.HomingState.ready && s.controlSource === m.ControlSource.ble) void this.send(m.MSG.heartbeat, m.encodeHeartbeat({}))
    }, heartbeatMs)
  }

  /** Connect: say hello, check the versions match, and wait for the first state. */
  static async open(transport: Transport, ackTimeoutMs?: number): Promise<ArmLink> {
    const link = new ArmLink(transport, ackTimeoutMs)
    try {
      await link.command(m.MSG.hello, m.encodeHello({ protocol_version: m.PROTOCOL_VERSION }))
    } catch (e) {
      const theirs = link.info?.protocolVersion
      link.close()
      if (theirs !== undefined && theirs !== m.PROTOCOL_VERSION) {
        throw new ArmError(`Protocol mismatch: the arm speaks v${theirs}, this page v${m.PROTOCOL_VERSION}.`, theirs < m.PROTOCOL_VERSION ? "Update the arm's firmware." : 'Reload this page to get the latest version.')
      }
      throw e
    }
    await link.firstState()
    return link
  }

  get name() {
    return this.transport.name
  }
  onState(cb: (s: ArmState) => void) {
    this.stateCbs.push(cb)
  }
  onClose(cb: () => void) {
    this.closeCbs.push(cb)
  }
  /** Called when the arm refuses a streamed command (targets) that nobody was waiting on. */
  onRefusal(cb: (e: ArmError) => void) {
    this.refusalCbs.push(cb)
  }

  home() {
    return this.command(m.MSG.home, m.encodeHome({}))
  }
  stop() {
    return this.command(m.MSG.stop, m.encodeStop({}))
  }
  clearFault() {
    return this.command(m.MSG.clear_fault, m.encodeClearFault({}))
  }
  /** Fire-and-forget: used 30 times a second, so a refusal is reported through onRefusal instead. */
  sendTargets(joints: number[]) {
    return this.send(m.MSG.targets, m.encodeTargets({ joints }))
  }

  close() {
    this.transport.close()
    this.handleClose()
  }

  // ---------------------------------------------------------------- internals
  private send(type: number, payload: Uint8Array, seq = this.nextSeq()): number {
    void this.transport.send(encodeFrame(type, seq, payload))
    return seq
  }

  private nextSeq() {
    this.seq = (this.seq + 1) & 0xff
    return this.seq
  }

  private command(type: number, payload: Uint8Array): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new ArmError('Not connected.', 'Connect to the arm first.'))
      const seq = this.nextSeq()
      const key = `${type}:${seq}`
      const timer = setTimeout(() => {
        this.pending.delete(key)
        reject(new ArmError('The arm did not answer.', 'Move closer to the arm, or reconnect.'))
      }, this.ackTimeoutMs)
      // Registered before sending, so even an instant reply is matched.
      this.pending.set(key, { resolve, reject, timer })
      this.send(type, payload, seq)
    })
  }

  private firstState(timeoutMs = 3000): Promise<void> {
    if (this.state) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new ArmError('The arm connected but sent no data.', 'Reconnect, or restart the arm.')), timeoutMs)
      this.stateCbs.push(function once() {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  private receive(bytes: Uint8Array) {
    for (const f of this.parser.feed(bytes)) {
      try {
        if (f.type === m.MSG.state) {
          const s = m.decodeState(f.payload)
          this.state = { tMs: s.t_ms, homing: s.homing_state, controlSource: s.control_source, faults: s.faults, measured: s.measured, target: s.target }
          this.stateCbs.forEach((cb) => cb(this.state!))
        } else if (f.type === m.MSG.hello_ack) {
          const h = m.decodeHelloAck(f.payload)
          this.info = { protocolVersion: h.protocol_version, firmware: `${h.fw_major}.${h.fw_minor}.${h.fw_patch}`, capabilities: h.capabilities }
        } else if (f.type === m.MSG.ack) {
          this.handleAck(m.decodeAck(f.payload))
        }
      } catch {
        // A message we cannot read is ignored; the next one carries on.
      }
    }
  }

  private handleAck(a: m.Ack) {
    const key = `${a.ref_type}:${a.ref_seq}`
    const p = this.pending.get(key)
    const error = a.status === m.Status.ok ? null : new ArmError(...(REFUSALS[a.status] ?? [`The arm refused the command (code ${a.status}).`, '']))
    if (p) {
      clearTimeout(p.timer)
      this.pending.delete(key)
      if (error) p.reject(error)
      else p.resolve()
    } else if (error && a.ref_type === m.MSG.targets) {
      this.refusalCbs.forEach((cb) => cb(error))
    }
  }

  private handleClose() {
    if (this.closed) return
    this.closed = true
    clearInterval(this.beat)
    for (const p of this.pending.values()) {
      clearTimeout(p.timer)
      p.reject(new ArmError('The connection was lost.', 'Check the arm is on and in range, then reconnect.'))
    }
    this.pending.clear()
    this.closeCbs.forEach((cb) => cb())
  }
}
