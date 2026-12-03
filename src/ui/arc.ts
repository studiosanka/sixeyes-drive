// The thumb arc: one touch zone that is both "Hold to move" and the gripper.
// The zone's pivot is the bottom corner under the thumb (bottom-right for the right hand). Sliding the thumb
// round the pivot from the bottom-left (closed) up to the top-right (open) sets the gripper in proportion.
// Only the angle round the pivot matters, so the thumb does not have to follow the drawn arc exactly.
export type Hand = 'right' | 'left'

/** Fraction of the full arc the gripper moves per fraction the thumb moves: >1 means less sliding is needed. */
export const ARC_GAIN = 1.4
/** Touches closer to the pivot than this (px) have no steady angle, so they are ignored. */
const DEAD_RADIUS = 24

/** Where the thumb is along the arc, 0 (bottom-left, closed) to 1 (straight up, open). Null in the dead spot. */
export function arcPosition(x: number, y: number, width: number, height: number, hand: Hand): number | null {
  const across = hand === 'right' ? width - x : x // distance from the pivot, sideways toward the inside
  const up = height - y
  if (Math.hypot(across, up) < DEAD_RADIUS) return null
  const angle = Math.atan2(Math.max(up, 0), Math.max(across, 0)) // 0 .. pi/2
  return angle / (Math.PI / 2)
}

/** Where to draw a point `t` (0..1) along the arc of the given radius. */
export function arcPoint(t: number, width: number, height: number, radius: number, hand: Hand): { x: number; y: number } {
  const angle = t * (Math.PI / 2)
  const dx = radius * Math.cos(angle)
  return { x: hand === 'right' ? width - dx : dx, y: height - radius * Math.sin(angle) }
}

/**
 * Relative control, like the clutch: the first touch never moves the gripper. From then on the gripper follows
 * how far the thumb has slid. Lift and slide again to go further (like lifting a mouse).
 */
export class GripperThumb {
  private start: { t: number; gripper: number } | null = null

  constructor(private max = 100) {}

  /** Thumb down. `gripper` is the opening right now. */
  down(t: number | null, gripper: number) {
    this.start = t === null ? null : { t, gripper }
  }
  /** Thumb moved. Returns the opening to ask for, or null to keep what we have. */
  move(t: number | null, gripper: number): number | null {
    if (t === null) return null
    if (!this.start) {
      this.start = { t, gripper }
      return null
    }
    const goal = this.start.gripper + (t - this.start.t) * ARC_GAIN * this.max
    return Math.min(Math.max(goal, 0), this.max)
  }
  up() {
    this.start = null
  }
}
