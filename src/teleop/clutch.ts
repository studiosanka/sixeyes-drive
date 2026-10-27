// "Hold to move": while the clutch is held, moving the phone moves the gripper by the same amount.
// Nothing happens while it is not held, so you can reposition your hand freely (like lifting a mouse).
//
// Coordinates: WebXR is x right, y up, -z forward. The arm is x forward, y left, z up.
import type { Mat3, Pose, Vec3 } from '../vendor/kinematics/kinematics.ts'

/** Phone orientation as a unit quaternion (x, y, z, w), as WebXR reports it. */
export type Quat = [number, number, number, number]
export interface PhonePose {
  position: Vec3
  orientation: Quat
}

export const xrToArm = (v: Vec3): Vec3 => [-v[2], -v[0], v[1]]

export function quatToMat3([x, y, z, w]: Quat): Mat3 {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ]
}

export const mat3Mul = (a: Mat3, b: Mat3): Mat3 => {
  const out = new Array(9).fill(0)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) out[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j]
  return out
}
export const mat3T = (a: Mat3): Mat3 => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]]
const mat3Vec = (a: Mat3, v: Vec3): Vec3 => [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2]]
const rotZ = (a: number): Mat3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1]

/** The phone's rotation expressed in arm axes: M R Mᵀ, where M swaps the axis conventions. */
function phoneRotationInArm(q: Quat): Mat3 {
  const M: Mat3 = [0, 0, -1, -1, 0, 0, 0, 1, 0] // xrToArm as a matrix
  return mat3Mul(mat3Mul(M, quatToMat3(q)), mat3T(M))
}

/** The direction the phone is pointing, as an angle around the vertical axis (0 = arm forward). Null if it points almost straight up or down. */
function heading(R: Mat3): number | null {
  const fx = R[0] // the phone points along its own -z, which is the first axis once expressed in arm axes
  const fy = R[3]
  return Math.hypot(fx, fy) < 0.3 ? null : Math.atan2(fy, fx)
}

export class ClutchMapper {
  private p0: Vec3 = [0, 0, 0]
  private R0: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
  private tool0: Pose = { position: [0, 0, 0], rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1] }
  private yaw0 = 0
  private lastYaw = 0

  /** @param scale how far the gripper moves per metre the phone moves (1 = same distance). */
  constructor(public scale = 1) {}

  /** Call when the clutch is pressed: remembers where the phone and the gripper are right now. */
  start(phone: PhonePose, tool: Pose) {
    this.p0 = xrToArm(phone.position)
    this.R0 = phoneRotationInArm(phone.orientation)
    this.tool0 = tool
    this.yaw0 = heading(this.R0) ?? this.lastYaw // pointing straight down: reuse the last heading
    this.lastYaw = this.yaw0
  }

  /** The gripper pose that matches the phone's current pose. */
  update(phone: PhonePose): Pose {
    const align = rotZ(-this.yaw0) // so "the way the phone points when you pressed" means "arm forward"
    const dp = xrToArm(phone.position).map((v, i) => v - this.p0[i]) as Vec3
    const d = mat3Vec(align, dp)
    const position: Vec3 = [this.tool0.position[0] + d[0] * this.scale, this.tool0.position[1] + d[1] * this.scale, this.tool0.position[2] + d[2] * this.scale]
    const R = phoneRotationInArm(phone.orientation)
    const worldDelta = mat3Mul(R, mat3T(this.R0)) // how the phone has turned since the press
    const delta = mat3Mul(mat3Mul(align, worldDelta), mat3T(align))
    return { position, rotation: mat3Mul(delta, this.tool0.rotation) }
  }
}
