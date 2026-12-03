// Teleop turns phone movement into joint targets: clutch mapping, then inverse kinematics.
import { forwardKinematics, JOINT_LIMITS, solveIK } from '../vendor/kinematics/kinematics.ts'
import { ClutchMapper, type PhonePose } from './clutch.ts'

export const GRIPPER_MAX = 100
/** How fast the Open/Close buttons move the gripper, in protocol units per second. */
export const GRIPPER_SPEED = 80
/** Fastest the gripper follows a thumb position, in protocol units per second (a flick cannot slam the jaw). */
export const GRIPPER_SLEW = 300
const ARM_JOINTS = 5
const OUT_OF_REACH_M = 0.005

export class Teleop {
  /** The five arm angles we last asked for (radians). */
  q: number[] = new Array(ARM_JOINTS).fill(0)
  gripper = 0
  /** True if the last pose asked for a point the arm cannot reach (it moved as close as it could). */
  outOfReach = false
  /** Where the thumb wants the gripper (0..GRIPPER_MAX), or null when the thumb is off the arc. */
  gripperGoal: number | null = null
  private mapper: ClutchMapper
  private held = false

  constructor(scale = 1) {
    this.mapper = new ClutchMapper(scale)
  }

  get clutchHeld() {
    return this.held
  }
  setScale(scale: number) {
    this.mapper.scale = scale
  }

  /** Follow the arm's real joints while the clutch is not held, so the next press starts from where the arm is. */
  syncFrom(measured: number[]) {
    this.q = measured.slice(0, ARM_JOINTS)
    this.gripper = measured[ARM_JOINTS]
  }

  pressClutch(phone: PhonePose) {
    this.held = true
    this.mapper.start(phone, forwardKinematics(this.q))
  }
  releaseClutch() {
    this.held = false
  }

  /** New phone pose while the clutch is held. Returns the six joint targets to send (five radians plus the gripper). */
  update(phone: PhonePose): number[] {
    if (this.held) {
      const target = this.mapper.update(phone)
      // Warm-started every frame, so a few iterations are plenty. "Out of reach" means more than 5 mm short.
      const r = solveIK(target, this.q, { orientationWeight: 0.3, tolerance: 1e-3, maxIterations: 30 })
      this.q = r.q
      this.outOfReach = r.positionError > OUT_OF_REACH_M
    }
    return this.targets()
  }

  moveGripper(direction: -1 | 0 | 1, dt: number) {
    this.gripper = Math.min(Math.max(this.gripper + direction * GRIPPER_SPEED * dt, 0), GRIPPER_MAX)
  }

  setGripperGoal(goal: number | null) {
    this.gripperGoal = goal === null ? null : Math.min(Math.max(goal, 0), GRIPPER_MAX)
  }
  /** Moves the gripper toward the thumb's goal, at most GRIPPER_SLEW per second. True while a goal is set. */
  stepGripper(dt: number): boolean {
    if (this.gripperGoal === null) return false
    const step = GRIPPER_SLEW * dt
    this.gripper += Math.min(Math.max(this.gripperGoal - this.gripper, -step), step)
    return true
  }

  targets(): number[] {
    return [...this.q.map((v, i) => Math.min(Math.max(v, JOINT_LIMITS[i][0]), JOINT_LIMITS[i][1])), this.gripper]
  }
}
