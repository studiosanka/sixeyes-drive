// App: the brain of the page. It owns the arm connection and decides, 30 times a second, what to send.
// No DOM in here, so the whole thing can be tested with the simulated arm and a fake clock.
import { ArmError, ArmLink, type ArmState } from './ble/session.ts'
import { BleTransport, type Transport } from './ble/transport.ts'
import { Player, Recorder, clampJoints, exportMotion, parseMotion, type Motion, type PlayerPhase } from './motions/motion.ts'
import type { MotionStore } from './motions/store.ts'
import { SimTransport } from './sim/simarm.ts'
import type { PhonePose } from './teleop/clutch.ts'
import { Teleop } from './teleop/teleop.ts'
import { Fault, HomingState } from './vendor/protocol/messages.ts'

export const TICK_HZ = 30

/** Shown when the arm cannot be reached over Bluetooth: the most likely cause is pairing. */
export const PAIRING_HINT =
  'A new phone can only pair in the first minute after you switch the arm on, or after you hold the BOOT button on the Base board for 3 seconds. Switch the arm off and on, then try again straight away.'

export interface Notice {
  text: string
  hint: string
}

export interface View {
  connected: boolean
  practice: boolean
  deviceName: string
  firmware: string
  homing: number
  faults: number
  measured: number[]
  target: number[]
  clutch: boolean
  /** The gripper opening we are asking for, 0 (closed) to 100 (open). */
  gripper: number
  outOfReach: boolean
  recording: boolean
  recordSeconds: number
  replay: { name: string; phase: PlayerPhase; progress: number } | null
  motions: Motion[]
  motionsPersist: boolean
  notice: Notice | null
}

export class App {
  private link: ArmLink | null = null
  private practice = false
  private teleop = new Teleop()
  private recorder: Recorder | null = null
  private player: { p: Player; name: string } | null = null
  private gripperDir: -1 | 0 | 1 = 0
  private motions: Motion[] = []
  private notice: Notice | null = null
  private listeners: (() => void)[] = []
  private clock = 0
  replaySpeed = 1
  replayLoop = false

  constructor(private store: MotionStore) {}

  onChange(cb: () => void) {
    this.listeners.push(cb)
  }
  private changed() {
    this.listeners.forEach((cb) => cb())
  }

  async init() {
    this.motions = await this.store.list()
    this.changed()
  }

  view(): View {
    const s = this.link?.state
    return {
      connected: !!this.link,
      practice: this.practice,
      deviceName: this.link?.name ?? '',
      firmware: this.link?.info?.firmware ?? '',
      homing: s?.homing ?? HomingState.unhomed,
      faults: s?.faults ?? 0,
      measured: s?.measured ?? new Array(6).fill(0),
      target: s?.target ?? new Array(6).fill(0),
      clutch: this.teleop.clutchHeld,
      gripper: this.teleop.gripper,
      outOfReach: this.teleop.outOfReach,
      recording: !!this.recorder,
      recordSeconds: this.recorder?.seconds ?? 0,
      replay: this.player ? { name: this.player.name, phase: this.player.p.phase, progress: this.player.p.progress } : null,
      motions: this.motions,
      motionsPersist: this.store.persistent,
      notice: this.notice,
    }
  }

  private say(e: unknown) {
    this.notice = e instanceof ArmError ? { text: e.message, hint: e.hint } : { text: e instanceof Error ? e.message : String(e), hint: '' }
    this.changed()
  }
  /** Show a message from the page itself (not from the arm). */
  notify(text: string, hint = '') {
    this.notice = { text, hint }
    this.changed()
  }
  clearNotice() {
    this.notice = null
    this.changed()
  }

  // ---------------------------------------------------------------- connecting
  async connectBle() {
    await this.connect(() => BleTransport.connect(), false)
  }
  async connectPractice(transport: Transport = new SimTransport({ auto: true, speed: 3 })) {
    await this.connectTransport(transport, true)
  }
  /** Connect over any transport (tests use this). `practice` false means a real arm, so pairing advice applies. */
  async connectTransport(transport: Transport, practice = false) {
    await this.connect(async () => transport, practice)
  }

  private async connect(make: () => Promise<Transport>, practice: boolean) {
    this.disconnect()
    try {
      const transport = await make()
      const link = await ArmLink.open(transport)
      this.link = link
      this.practice = practice
      link.onState((s) => this.onState(s))
      link.onClose(() => this.onClosed(link))
      link.onRefusal((e) => this.say(e))
      this.syncTeleop()
      this.notice = null
      this.changed()
    } catch (e) {
      // The user closing the device picker is not an error worth shouting about.
      if (e instanceof Error && e.name === 'NotFoundError') return
      if (practice) return this.say(e)
      // A real arm that does not answer, or refuses the connection, is most often a pairing problem.
      if (e instanceof ArmError && /did not answer|no data/.test(e.message)) this.notice = { text: e.message, hint: PAIRING_HINT }
      else if (!(e instanceof ArmError)) this.notice = { text: 'Could not connect to the arm.', hint: `${PAIRING_HINT} (${e instanceof Error ? e.message : String(e)})` }
      else this.notice = { text: e.message, hint: e.hint }
      this.changed()
    }
  }

  disconnect() {
    this.link?.close()
  }

  private onClosed(link: ArmLink) {
    if (this.link !== link) return
    const hadMotion = !!this.player || this.teleop.clutchHeld
    this.link = null
    this.player = null
    this.recorder = null
    this.teleop.releaseClutch()
    this.gripperDir = 0
    this.teleop.setGripperGoal(null)
    this.notice = { text: 'The connection was lost.', hint: hadMotion ? 'The arm stops by itself when the connection drops. Reconnect, then press Home if needed.' : 'Reconnect when you are ready.' }
    this.changed()
  }

  private onState(s: ArmState) {
    // A fault or an un-homing ends whatever we were doing.
    if (s.homing !== HomingState.ready && (this.player || this.recorder)) {
      this.player = null
      this.recorder = null
      this.notice = { text: 'The arm stopped.', hint: s.faults & Fault.hw_estop ? 'The e-stop button is pressed. Release it, then clear the fault and press Home.' : 'Press Home to start again.' }
    }
    if (!this.teleop.clutchHeld && !this.player) this.syncTeleop()
    this.changed()
  }

  private syncTeleop() {
    const s = this.link?.state
    if (s) this.teleop.syncFrom(s.target)
  }

  // ---------------------------------------------------------------- buttons
  async home() {
    await this.act(() => this.link!.home())
  }

  /** Software e-stop. Never waits and never fails loudly: it must always work. */
  async stop() {
    this.player = null
    if (this.recorder) this.notice = { text: 'Recording stopped and thrown away.', hint: 'Press Record to try again.' }
    this.recorder = null
    this.teleop.releaseClutch()
    this.gripperDir = 0
    this.teleop.setGripperGoal(null)
    try {
      await this.link?.stop()
    } catch {
      /* the arm's own watchdog still stops it */
    }
    this.syncTeleop()
    this.changed()
  }

  async clearFault() {
    await this.act(() => this.link!.clearFault())
  }

  private async act(fn: () => Promise<void>) {
    try {
      await fn()
      this.notice = null
    } catch (e) {
      this.say(e)
    }
    this.changed()
  }

  private ready() {
    return this.link?.state?.homing === HomingState.ready
  }

  pressClutch(pose: PhonePose) {
    if (!this.ready()) return this.say(new ArmError('The arm is not homed yet.', 'Press Home first.'))
    if (this.player) return
    this.syncTeleop()
    this.teleop.pressClutch(pose)
    this.changed()
  }
  releaseClutch() {
    this.teleop.releaseClutch()
    this.changed()
  }
  /** Feed the newest phone pose in. Sends nothing by itself: tick() does the sending. */
  updatePose(pose: PhonePose) {
    if (this.teleop.clutchHeld) this.teleop.update(pose)
  }
  /** -1 closing, +1 opening, 0 released. */
  setGripper(dir: -1 | 0 | 1) {
    if (dir !== 0 && (!this.ready() || this.player)) return
    this.gripperDir = dir
  }

  /** Where the thumb wants the gripper (0..100), or null when the thumb lifts. The gripper follows smoothly. */
  setGripperGoal(goal: number | null) {
    if (goal !== null && (!this.ready() || this.player)) return
    this.teleop.setGripperGoal(goal)
    this.changed()
  }

  // ---------------------------------------------------------------- record & replay
  startRecord() {
    if (!this.ready()) return this.say(new ArmError('The arm is not homed yet.', 'Press Home first.'))
    if (this.player) return
    this.recorder = new Recorder()
    this.notice = null
    this.changed()
  }

  async stopRecord(name: string) {
    const rec = this.recorder
    this.recorder = null
    if (!rec) return
    try {
      const motion = rec.finish(name.trim() || `Motion ${this.motions.length + 1}`)
      if (motion.samples.length < 2) throw new Error('That recording was too short to keep.')
      await this.store.save(motion)
      this.motions = await this.store.list()
    } catch (e) {
      this.say(e)
    }
    this.changed()
  }

  replay(name: string) {
    const motion = this.motions.find((m) => m.name === name)
    const s = this.link?.state
    if (!motion || !s) return
    if (!this.ready()) return this.say(new ArmError('The arm is not homed yet.', 'Press Home first.'))
    if (this.recorder || this.teleop.clutchHeld) return
    this.teleop.setGripperGoal(null)
    try {
      this.player = { p: new Player(motion, s.measured, { speed: this.replaySpeed, loop: this.replayLoop }), name }
      this.notice = null
    } catch (e) {
      this.say(e)
    }
    this.changed()
  }

  async deleteMotion(name: string) {
    await this.store.remove(name)
    this.motions = await this.store.list()
    this.changed()
  }

  exportMotion(name: string): string | null {
    const m = this.motions.find((x) => x.name === name)
    return m ? exportMotion(m) : null
  }

  async importMotion(text: string) {
    try {
      const m = parseMotion(text)
      await this.store.save(m)
      this.motions = await this.store.list()
      this.notice = null
    } catch (e) {
      this.say(e)
    }
    this.changed()
  }

  // ---------------------------------------------------------------- the 30 Hz heartbeat of the page
  /** Call TICK_HZ times a second with the seconds since the last call. */
  tick(dt: number) {
    this.clock += dt
    const link = this.link
    const s = link?.state
    if (!link || !s || s.homing !== HomingState.ready) return

    let commanded: number[] | null = null
    if (this.player) {
      commanded = this.player.p.tick(dt)
      if (this.player.p.phase === 'done') {
        this.player = null
        this.syncTeleop()
        this.notice = { text: 'Replay finished.', hint: '' }
      }
    } else {
      this.teleop.moveGripper(this.gripperDir, dt)
      const thumb = this.teleop.stepGripper(dt)
      if (this.teleop.clutchHeld || this.gripperDir !== 0 || thumb) commanded = this.teleop.targets()
    }

    if (commanded) {
      commanded = clampJoints(commanded)
      link.sendTargets(commanded)
    }
    // While recording, a held-still arm is still part of the motion.
    this.recorder?.add(this.clock, commanded ?? s.target)
    if (commanded || this.recorder) this.changed()
  }
}
