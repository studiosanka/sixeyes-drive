// The vendored copies must still agree with their sources of truth.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { forwardKinematics } from '../src/vendor/kinematics/kinematics.ts'

const vectors = JSON.parse(readFileSync(new URL('../src/vendor/kinematics/fk_vectors.json', import.meta.url), 'utf8')).samples as { q: number[]; position: number[] }[]

describe('vendored code', () => {
  it('forward kinematics still matches the URDF-derived sample poses', () => {
    for (const s of vectors) forwardKinematics(s.q).position.forEach((v, i) => expect(Math.abs(v - s.position[i])).toBeLessThan(1e-6))
  })
})
