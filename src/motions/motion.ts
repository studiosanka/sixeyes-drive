// Record & Replay: a motion is a list of timed joint targets. Everything here is plain logic with no
// browser or Bluetooth in it, so it is easy to test.
import { LIMITS } from '../limits.ts'

export const MOTION_VERSION = 1
/** Recorded 30 times a second: smooth enough to replay, small enough to share. */
export const RECORD_HZ = 30

export interface Sample {
  /** Seconds since the recording started. */
  t: number
  /** Five angles (radians) and the gripper (0..100). */
  joints: number[]
}
export interface Motion {
  version: typeof MOTION_VERSION
  name: string
  createdAt: string
  samples: Sample[]
}

/** Keep joint targets inside the same limits live driving uses. */
export const clampJoints = (j: number[]) => j.map((v, i) => Math.min(Math.max(v, LIMITS[i][0]), LIMITS[i][1]))

export class Recorder {
  private samples: Sample[] = []
  private t0: number | null = null
  private lastT = -Infinity

  get count() {
    return this.samples.length
  }
  get seconds() {
    return this.samples.length ? this.samples[this.samples.length - 1].t : 0
  }

  /** Add the current targets. `now` is in seconds from any clock; samples closer than 1/RECORD_HZ are skipped. */
  add(now: number, joints: number[]) {
    this.t0 ??= now
    const t = now - this.t0
    if (t - this.lastT < 1 / RECORD_HZ - 1e-9) return
    this.lastT = t
    this.samples.push({ t, joints: joints.slice() })
  }

  finish(name: string, now = new Date()): Motion {
    return { version: MOTION_VERSION, name, createdAt: now.toISOString(), samples: this.samples }
  }
}

export type PlayerPhase = 'approach' | 'play' | 'done'
export interface PlayerOptions {
  /** 0.25 to 1. */
  speed: number
  loop: boolean
}

/** Slow speeds used to reach the starting pose before replay: radians/s for angles, units/s for the gripper. */
const APPROACH_SPEED = [0.3, 0.3, 0.3, 0.4, 0.5, 30]
const MIN_APPROACH_SECONDS = 0.5

export class Player {
  phase: PlayerPhase = 'approach'
  private playhead = 0
  private from: number[]
  private approachTime = 0
  private approachElapsed = 0
  readonly options: PlayerOptions

  /** @param current where the arm is now (measured joints); replay glides from there to the motion's first pose. */
  constructor(private motion: Motion, current: number[], options: Partial<PlayerOptions> = {}) {
    if (motion.samples.length < 2) throw new Error('This motion is empty.')
    this.options = { speed: Math.min(Math.max(options.speed ?? 1, 0.25), 1), loop: options.loop ?? false }
    this.from = current.slice()
    this.beginApproach(current)
  }

  get duration() {
    return this.motion.samples[this.motion.samples.length - 1].t
  }
  /** 0..1 through the motion (only meaningful while playing). */
  get progress() {
    return Math.min(this.playhead / this.duration, 1)
  }

  private beginApproach(from: number[]) {
    this.from = from.slice()
    const start = this.motion.samples[0].joints
    this.approachTime = Math.max(MIN_APPROACH_SECONDS, ...start.map((v, i) => Math.abs(v - from[i]) / APPROACH_SPEED[i]))
    this.approachElapsed = 0
    this.phase = 'approach'
  }

  /** Advance by `dt` real seconds and return the joint targets for now (always inside the joint limits). */
  tick(dt: number): number[] {
    const samples = this.motion.samples
    if (this.phase === 'approach') {
      this.approachElapsed += dt
      const k = Math.min(this.approachElapsed / this.approachTime, 1)
      const ease = (1 - Math.cos(Math.PI * k)) / 2 // starts and ends gently
      const out = this.from.map((v, i) => v + (samples[0].joints[i] - v) * ease)
      if (k >= 1) {
        this.phase = 'play'
        this.playhead = 0
      }
      return clampJoints(out)
    }
    if (this.phase === 'done') return clampJoints(samples[samples.length - 1].joints)

    this.playhead += dt * this.options.speed
    if (this.playhead >= this.duration) {
      if (this.options.loop) {
        this.beginApproach(samples[samples.length - 1].joints)
        return clampJoints(samples[samples.length - 1].joints)
      }
      this.phase = 'done'
      return clampJoints(samples[samples.length - 1].joints)
    }
    return clampJoints(this.valueAt(this.playhead))
  }

  private valueAt(t: number): number[] {
    const s = this.motion.samples
    let lo = 0
    let hi = s.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (s[mid].t <= t) lo = mid
      else hi = mid
    }
    const span = s[hi].t - s[lo].t
    const k = span > 0 ? (t - s[lo].t) / span : 0
    return s[lo].joints.map((v, i) => v + (s[hi].joints[i] - v) * k)
  }
}

// ---------------------------------------------------------------- sharing as JSON
export const exportMotion = (m: Motion) => JSON.stringify(m)

/** Reads a motion file. Throws an Error with a plain-words message if the file is not a usable motion. */
export function parseMotion(text: string): Motion {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('That file is not a motion (it is not valid JSON).')
  }
  const d = data as Partial<Motion>
  if (!d || d.version !== MOTION_VERSION) throw new Error(`That motion is from a different version (expected ${MOTION_VERSION}).`)
  if (typeof d.name !== 'string' || !d.name.trim()) throw new Error('That motion has no name.')
  if (!Array.isArray(d.samples) || d.samples.length < 2) throw new Error('That motion has no movement in it.')
  let last = -1
  for (const s of d.samples) {
    const ok = s && typeof s.t === 'number' && Number.isFinite(s.t) && Array.isArray(s.joints) && s.joints.length === LIMITS.length && s.joints.every((v) => typeof v === 'number' && Number.isFinite(v))
    if (!ok) throw new Error('That motion has a damaged sample (wrong shape or not a number).')
    if (s.t < last) throw new Error('That motion has samples out of order.')
    last = s.t
  }
  return { version: MOTION_VERSION, name: d.name.trim().slice(0, 60), createdAt: typeof d.createdAt === 'string' ? d.createdAt : new Date().toISOString(), samples: d.samples.map((s) => ({ t: s.t, joints: clampJoints(s.joints) })) }
}
