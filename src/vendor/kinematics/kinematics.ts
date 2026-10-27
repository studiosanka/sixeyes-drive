// Forward kinematics, Jacobian and inverse kinematics for the SixEyes arm, in the browser or Node.
// The arm's shape comes from chain.ts, which is generated from config/arm.yaml, so this file never
// needs editing when the CAD numbers change.
//
// The arm has 5 joints, so it cannot reach every position AND orientation. solveIK puts position
// first and uses whatever freedom is left to get the orientation as close as it can.
import { CHAIN } from './chain.ts'

export type Vec3 = [number, number, number]
/** 3x3 rotation matrix, row-major. */
export type Mat3 = number[]
export interface Pose {
  position: Vec3
  rotation: Mat3
}

export const JOINT_NAMES: string[] = CHAIN.jointNames
export const JOINT_LIMITS: [number, number][] = CHAIN.joints.map((j) => [j.lower, j.upper])
const N = CHAIN.joints.length

type Matrix = number[][]

// ---------- small matrix helpers (4x4 row-major flat arrays, and plain 2D arrays for the solver)
function mul4(a: number[], b: number[]): number[] {
  const out = new Array(16).fill(0)
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) out[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j]
  return out
}

function rotation4(axis: number[], angle: number): number[] {
  const len = Math.hypot(axis[0], axis[1], axis[2])
  const [x, y, z] = [axis[0] / len, axis[1] / len, axis[2] / len]
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const t = 1 - c
  return [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0,
    0, 0, 0, 1,
  ]
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const norm = (v: number[]) => Math.hypot(...v)

const matMul = (a: Matrix, b: Matrix): Matrix => a.map((row) => b[0].map((_, j) => row.reduce((s, v, k) => s + v * b[k][j], 0)))
const transpose = (a: Matrix): Matrix => a[0].map((_, j) => a.map((row) => row[j]))
const matVec = (a: Matrix, v: number[]): number[] => a.map((row) => row.reduce((s, x, k) => s + x * v[k], 0))
const identityN = (n: number): Matrix => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)))

/** Inverse of a small square matrix by Gauss-Jordan elimination. */
function inverse(m: Matrix): Matrix {
  const n = m.length
  const a = m.map((row, i) => [...row, ...identityN(n)[i]])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r
    ;[a[col], a[pivot]] = [a[pivot], a[col]]
    const p = a[col][col]
    if (Math.abs(p) < 1e-12) throw new Error('singular matrix')
    for (let j = 0; j < 2 * n; j++) a[col][j] /= p
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = a[r][col]
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[col][j]
    }
  }
  return a.map((row) => row.slice(n))
}

/** Damped pseudo-inverse: Aᵀ (A Aᵀ + λ² I)⁻¹. The damping keeps it stable near singular poses. */
function pinv(a: Matrix, lambda: number): Matrix {
  const at = transpose(a)
  const aat = matMul(a, at)
  for (let i = 0; i < aat.length; i++) aat[i][i] += lambda * lambda
  return matMul(at, inverse(aat))
}

// ---------- forward kinematics
interface Frames {
  axes: Vec3[] // each joint's axis in the world
  origins: Vec3[] // each joint's position in the world
  tool: number[] // 4x4 pose of the tool
}

function frames(q: number[]): Frames {
  if (q.length !== N) throw new Error(`expected ${N} joint angles, got ${q.length}`)
  let t = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const axes: Vec3[] = []
  const origins: Vec3[] = []
  CHAIN.joints.forEach((j, i) => {
    t = mul4(t, j.origin)
    axes.push([
      t[0] * j.axis[0] + t[1] * j.axis[1] + t[2] * j.axis[2],
      t[4] * j.axis[0] + t[5] * j.axis[1] + t[6] * j.axis[2],
      t[8] * j.axis[0] + t[9] * j.axis[1] + t[10] * j.axis[2],
    ])
    origins.push([t[3], t[7], t[11]])
    t = mul4(t, rotation4(j.axis, q[i]))
  })
  return { axes, origins, tool: mul4(t, CHAIN.tool) }
}

const poseOf = (t: number[]): Pose => ({
  position: [t[3], t[7], t[11]],
  rotation: [t[0], t[1], t[2], t[4], t[5], t[6], t[8], t[9], t[10]],
})

/** Where the tool (the point between the fingertips) is, for joint angles `q` in radians. */
export function forwardKinematics(q: number[]): Pose {
  return poseOf(frames(q).tool)
}

/** 3 rows of position, then 3 rows of orientation (angular velocity), one column per joint. */
export function jacobian(q: number[]): Matrix {
  const f = frames(q)
  const p = poseOf(f.tool).position
  const rows: Matrix = Array.from({ length: 6 }, () => new Array(N).fill(0))
  for (let i = 0; i < N; i++) {
    const lin = cross(f.axes[i], sub(p, f.origins[i]))
    for (let r = 0; r < 3; r++) {
      rows[r][i] = lin[r]
      rows[3 + r][i] = f.axes[i][r]
    }
  }
  return rows
}

// ---------- inverse kinematics
export interface IkOptions {
  maxIterations?: number
  /** Position error in metres at which we call it solved. */
  tolerance?: number
  damping?: number
  /** 0 ignores orientation; 1 asks for the full orientation (never at the cost of position). */
  orientationWeight?: number
  /** Largest joint change per iteration, radians. Keeps motion smooth. */
  maxStep?: number
}
export interface IkResult {
  q: number[]
  /** Distance from the wanted position, metres. */
  positionError: number
  /** Angle from the wanted orientation, radians (0 if none was asked for). Accurate up to 90°, then it under-reports. */
  orientationError: number
  converged: boolean
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/**
 * Find joint angles that put the tool at `target.position` (metres) and, as far as the 5 joints allow,
 * at `target.rotation`. Start from the current angles `qStart` so the answer is the nearest one.
 */
export function solveIK(target: { position: Vec3; rotation?: Mat3 }, qStart: number[], options: IkOptions = {}): IkResult {
  const { maxIterations = 100, tolerance = 1e-4, damping = 0.05, orientationWeight = 0.5, maxStep = 0.3 } = options
  const useRotation = target.rotation !== undefined && orientationWeight > 0
  const q = qStart.map((v, i) => clamp(v, JOINT_LIMITS[i][0], JOINT_LIMITS[i][1]))
  const wanted = target.rotation

  const errors = () => {
    const pose = forwardKinematics(q)
    const ep = sub(target.position, pose.position)
    let eo: Vec3 = [0, 0, 0]
    if (wanted) {
      const R = pose.rotation
      for (let c = 0; c < 3; c++) {
        const cur: Vec3 = [R[c], R[3 + c], R[6 + c]]
        const want: Vec3 = [wanted[c], wanted[3 + c], wanted[6 + c]]
        const x = cross(cur, want)
        eo = [eo[0] + 0.5 * x[0], eo[1] + 0.5 * x[1], eo[2] + 0.5 * x[2]]
      }
    }
    return { ep, eo }
  }

  const iterate = (iterations: number, withRotation: boolean) => {
    for (let it = 0; it < iterations; it++) {
      const { ep, eo } = errors()
      const J = jacobian(q)
      const Jp = J.slice(0, 3)
      const JpInv = pinv(Jp, damping)
      let dq = matVec(JpInv, ep)
      if (withRotation) {
        // Orientation only uses the freedom position leaves over (the nullspace of Jp).
        const Jo = J.slice(3, 6)
        const JpInvJp = matMul(pinv(Jp, 0.005), Jp) // nearly exact projector, so orientation cannot leak into position
        const nullspace = identityN(N).map((row, i) => row.map((v, j) => v - JpInvJp[i][j]))
        const JoN = matMul(Jo, nullspace)
        const Jodq = matVec(Jo, dq)
        const residual = eo.map((v, i) => orientationWeight * v - Jodq[i])
        // Heavier damping and a smaller step cap for the secondary task: it must never fight the position task.
        const extra = matVec(pinv(JoN, Math.max(damping, 0.3)), residual)
        const extraNorm = norm(extra)
        const extraScale = extraNorm > maxStep / 3 ? maxStep / 3 / extraNorm : 1
        dq = dq.map((v, i) => v + extra[i] * extraScale)
      }
      const step = norm(dq)
      if (step < 1e-9) break
      const scale = step > maxStep ? maxStep / step : 1
      for (let i = 0; i < N; i++) q[i] = clamp(q[i] + dq[i] * scale, JOINT_LIMITS[i][0], JOINT_LIMITS[i][1])
      if (norm(ep) < tolerance && (!withRotation || step * scale < 1e-6)) break
    }
  }

  iterate(maxIterations, useRotation)
  // Position always wins: if chasing the orientation left us off target, finish with a position-only pass.
  if (useRotation && norm(errors().ep) >= tolerance) iterate(30, false)

  const { ep, eo } = errors()
  return { q, positionError: norm(ep), orientationError: wanted ? 2 * Math.asin(Math.min(1, norm(eo))) : 0, converged: norm(ep) < tolerance }
}

// ---------- gripper
/** The protocol's gripper value (0..100) as finger travel in metres. */
export const gripperToMetres = (units: number) => (clamp(units, 0, CHAIN.gripper.unitsMax) / CHAIN.gripper.unitsMax) * CHAIN.gripper.strokeM
