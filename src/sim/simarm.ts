// A pretend arm that follows the rules in sixeyes-host/protocol/PROTOCOL.md, for practice mode and tests.
// A TypeScript twin of sixeyes-host's sim.py (phone side only). Time is virtual: call tick(dt).
//
// Limits and speeds come from the arm model (placeholders until the CAD is final).
import { encodeFrame, FrameParser } from '../vendor/protocol/codec.ts'
import * as m from '../vendor/protocol/messages.ts'
import type { Transport } from '../ble/transport.ts'

import { JOINT_COUNT, LIMITS, MAX_SPEED } from '../limits.ts'

const HOMING_SECONDS_PER_JOINT = 0.4
const CAPS = m.Capability.homing | m.Capability.ble | m.Capability.echo_targets | m.Capability.hw_estop

export interface SimOptions {
  stateHz?: number
  protocolVersion?: number
}

export class SimArm {
  t = 0
  homing: number = m.HomingState.unhomed
  faults = 0
  measured: number[] = new Array(JOINT_COUNT).fill(0)
  target: number[] = new Array(JOINT_COUNT).fill(0)
  private parser = new FrameParser()
  private out: number[] = []
  private seq = 0
  private nextState = 0
  private homingElapsed = 0
  private lastFeed: number | null = null
  private hello = false
  private estop = false
  private readonly stateHz: number
  private readonly protocolVersion: number

  constructor(opts: SimOptions = {}) {
    this.stateHz = opts.stateHz ?? 20
    this.protocolVersion = opts.protocolVersion ?? m.PROTOCOL_VERSION
  }

  write(bytes: Uint8Array) {
    for (const f of this.parser.feed(bytes)) this.handle(f.type, f.seq, f.payload)
  }

  read(): Uint8Array {
    const data = Uint8Array.from(this.out)
    this.out = []
    return data
  }

  pressEstop() {
    this.estop = true
    this.faults |= m.Fault.hw_estop
    this.homing = m.HomingState.fault
    this.target = [...this.measured]
  }
  releaseEstop() {
    this.estop = false
    this.faults &= ~m.Fault.hw_estop
  }

  private send(type: number, payload: Uint8Array) {
    this.seq = (this.seq + 1) & 0xff
    this.out.push(...encodeFrame(type, this.seq, payload))
  }

  private ack(type: number, seq: number, status: number) {
    this.send(m.MSG.ack, m.encodeAck({ ref_type: type, ref_seq: seq, status }))
  }

  private moving() {
    return this.homing === m.HomingState.homing || this.measured.some((v, i) => Math.abs(v - this.target[i]) > 1e-3)
  }

  private feed() {
    this.lastFeed = this.t
    this.faults &= ~m.Fault.watchdog
  }

  private handle(type: number, seq: number, payload: Uint8Array) {
    const S = m.Status
    let status: number = S.ok
    try {
      switch (type) {
        case m.MSG.hello: {
          const h = m.decodeHello(payload)
          this.send(m.MSG.hello_ack, m.encodeHelloAck({ protocol_version: this.protocolVersion, fw_major: 0, fw_minor: 1, fw_patch: 0, capabilities: CAPS }))
          if (h.protocol_version !== this.protocolVersion) status = S.bad_version
          else this.hello = true
          break
        }
        case m.MSG.set_control_source: {
          const { source } = m.decodeSetControlSource(payload)
          // The phone is the only source in this simulator, so asking for usb just fails safely.
          status = source === m.ControlSource.ble ? S.ok : this.moving() ? S.busy : S.not_in_control
          break
        }
        case m.MSG.home:
          if (this.homing === m.HomingState.fault) status = S.faulted
          else if (this.homing === m.HomingState.homing) status = S.busy
          else {
            this.homing = m.HomingState.homing
            this.homingElapsed = 0
            this.target = [...this.measured]
          }
          break
        case m.MSG.targets: {
          const { joints } = m.decodeTargets(payload)
          if (this.homing === m.HomingState.fault) status = S.faulted
          else if (this.homing !== m.HomingState.ready) status = S.not_homed
          else if (!joints.every(Number.isFinite)) status = S.bad_args
          else {
            let clamped = false
            this.target = joints.map((v, i) => {
              const c = Math.min(Math.max(v, LIMITS[i][0]), LIMITS[i][1])
              clamped ||= c !== v
              return c
            })
            this.faults = clamped ? this.faults | m.Fault.joint_limit : this.faults & ~m.Fault.joint_limit
            this.feed()
          }
          break
        }
        case m.MSG.heartbeat:
          m.decodeHeartbeat(payload)
          this.feed()
          break
        case m.MSG.stop:
          this.target = [...this.measured]
          if (this.homing === m.HomingState.homing) this.homing = m.HomingState.unhomed
          break
        case m.MSG.clear_fault:
          if (this.estop) status = S.faulted
          else {
            this.faults = 0
            this.homing = m.HomingState.unhomed
            this.lastFeed = null
          }
          break
        default:
          status = S.unsupported
      }
    } catch {
      status = S.bad_args
    }
    this.ack(type, seq, status)
  }

  tick(dt: number, speed = 1) {
    this.t += dt
    if (this.homing === m.HomingState.homing) {
      this.homingElapsed += dt * speed
      if (this.homingElapsed >= HOMING_SECONDS_PER_JOINT * JOINT_COUNT) {
        this.measured = new Array(JOINT_COUNT).fill(0)
        this.target = new Array(JOINT_COUNT).fill(0)
        this.homing = m.HomingState.ready
      }
    } else if (this.homing === m.HomingState.ready) {
      if (this.lastFeed !== null && this.t - this.lastFeed > m.WATCHDOG_MS / 1000) {
        this.target = [...this.measured] // stop where we are
        this.faults |= m.Fault.watchdog
        this.lastFeed = null
      }
      this.measured = this.measured.map((v, i) => {
        const step = MAX_SPEED[i] * dt * speed
        const d = this.target[i] - v
        return Math.abs(d) <= step ? this.target[i] : v + Math.sign(d) * step
      })
    }
    while (this.hello && this.t >= this.nextState) {
      this.nextState += 1 / this.stateHz
      this.send(m.MSG.state, m.encodeState({ t_ms: Math.floor(this.t * 1000), homing_state: this.homing, control_source: m.ControlSource.ble, faults: this.faults, measured: this.measured, target: this.target }))
    }
  }
}

/** Connects the page to a SimArm. In `auto` mode it runs in real time; otherwise call tick() yourself (tests). */
export class SimTransport implements Transport {
  readonly name = 'Practice arm'
  readonly arm: SimArm
  private dataCbs: ((b: Uint8Array) => void)[] = []
  private closeCbs: (() => void)[] = []
  private timer: ReturnType<typeof setInterval> | undefined
  private closed = false

  constructor(opts: SimOptions & { auto?: boolean; speed?: number } = {}) {
    this.arm = new SimArm(opts)
    this.speed = opts.speed ?? 1
    if (opts.auto) {
      let last = performance.now()
      this.timer = setInterval(() => {
        const now = performance.now()
        this.tick((now - last) / 1000)
        last = now
      }, 20)
    }
  }
  private speed: number

  tick(dt: number) {
    this.arm.tick(dt, this.speed)
    this.flush()
  }

  private flush() {
    const data = this.arm.read()
    if (data.length) this.dataCbs.forEach((cb) => cb(data))
  }

  async send(bytes: Uint8Array) {
    if (this.closed) return
    this.arm.write(bytes)
    this.flush()
  }
  onData(cb: (bytes: Uint8Array) => void) {
    this.dataCbs.push(cb)
  }
  onClose(cb: () => void) {
    this.closeCbs.push(cb)
  }
  close() {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    this.closeCbs.forEach((cb) => cb())
  }
}
