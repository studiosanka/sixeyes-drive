import { describe, expect, it } from 'vitest'
import { TrackingProbe } from '../src/xr/probe.ts'
import type { PhonePose } from '../src/teleop/clutch.ts'

const at = (x: number, y: number, z: number): PhonePose => ({ position: [x, y, z], orientation: [0, 0, 0, 1] })

describe('tracking probe', () => {
  it('measures centimetres from the first pose and from a reset', () => {
    const p = new TrackingProbe()
    expect(p.read(at(1, 1, 1), 0, 0).cm).toEqual([0, 0, 0])
    const r = p.read(at(1, 1.1, 0.8), 0, 10)
    expect(r.cm[0]).toBeCloseTo(0)
    expect(r.cm[1]).toBeCloseTo(10)
    expect(r.cm[2]).toBeCloseTo(-20)
    p.reset(at(1, 1.1, 0.8))
    expect(p.read(at(1, 1.1, 0.8), 0, 20).cm[2]).toBeCloseTo(0)
  })
  it('reports the frame rate and lost tracking', () => {
    const p = new TrackingProbe()
    p.read(at(0, 0, 0), 0, 1000)
    const r = p.read(at(0, 0, 0), 30, 1500)
    expect(r.fps).toBeCloseTo(60)
    expect(r.tracking).toBe(true)
    expect(p.read(null, 40, 1600).tracking).toBe(false)
  })
})
