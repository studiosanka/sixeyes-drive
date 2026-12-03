// The tracking test: turns phone poses into numbers a person can check (distance moved, frame rate, lost or not).
import type { PhonePose } from '../teleop/clutch.ts'

export interface ProbeReading {
  /** Centimetres from the zero point: x right, y up, z toward you (WebXR axes). */
  cm: [number, number, number]
  fps: number
  tracking: boolean
}

export class TrackingProbe {
  private zero: PhonePose['position'] | null = null
  private mark = { time: 0, frames: 0 }
  private fps = 0

  /** Make the current spot the zero point. */
  reset(pose: PhonePose | null) {
    this.zero = pose ? [...pose.position] : null
  }

  /** Call every so often with the newest pose (null while lost), the tracker's frame count and a clock in ms. */
  read(pose: PhonePose | null, frames: number, now: number): ProbeReading {
    if (now - this.mark.time >= 500) {
      if (this.mark.time) this.fps = ((frames - this.mark.frames) * 1000) / (now - this.mark.time)
      this.mark = { time: now, frames }
    }
    if (pose && !this.zero) this.zero = [...pose.position]
    const z = this.zero
    const cm: [number, number, number] = pose && z ? [(pose.position[0] - z[0]) * 100, (pose.position[1] - z[1]) * 100, (pose.position[2] - z[2]) * 100] : [0, 0, 0]
    return { cm, fps: this.fps, tracking: !!pose }
  }
}
