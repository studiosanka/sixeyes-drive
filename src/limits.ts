// Joint limits for the six values the arm takes: five angles (radians) then the gripper (0..100).
// They come from the arm model (placeholders until the CAD is final); the arm clamps to its own limits too.
import { CHAIN } from './vendor/kinematics/chain.ts'
import { GRIPPER_MAX, JOINTS } from './vendor/protocol/messages.ts'

export const JOINT_COUNT = JOINTS.length
export const LIMITS: [number, number][] = [...CHAIN.joints.map((j) => [j.lower, j.upper] as [number, number]), [0, GRIPPER_MAX]]
export const MAX_SPEED: number[] = [...CHAIN.joints.map((j) => j.velocity), 200]
