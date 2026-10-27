import { describe, expect, it } from 'vitest'
import { LIMITS } from '../src/limits.ts'
import { exportMotion, MOTION_VERSION, parseMotion, Player, Recorder, type Motion } from '../src/motions/motion.ts'
import { MemoryStore } from '../src/motions/store.ts'

const motion = (): Motion => ({
  version: MOTION_VERSION,
  name: 'wave',
  createdAt: '2026-10-27T00:00:00.000Z',
  samples: [0, 1, 2].map((t) => ({ t, joints: [t * 0.5, 0, 0, 0, 0, t * 20] })),
})
const zeros = () => [0, 0, 0, 0, 0, 0]

describe('Recorder', () => {
  it('keeps about 30 samples a second, whatever rate it is fed at', () => {
    const r = new Recorder()
    for (let i = 0; i <= 600; i++) r.add(10 + i / 300, zeros()) // fed at 300 Hz for 2 s
    const m = r.finish('x')
    expect(m.samples.length).toBeGreaterThan(55)
    expect(m.samples.length).toBeLessThan(65)
    expect(m.samples[0].t).toBe(0)
    expect(m.samples[m.samples.length - 1].t).toBeCloseTo(2, 1)
  })
})

describe('Player', () => {
  const run = (p: Player, seconds: number, dt = 1 / 30) => {
    let out: number[] = []
    for (let i = 0; i < Math.round(seconds / dt); i++) out = p.tick(dt)
    return out
  }

  it('first moves slowly to the starting pose, then plays', () => {
    const p = new Player(motion(), [1, 0, 0, 0, 0, 0])
    expect(p.phase).toBe('approach')
    const early = p.tick(0.1)
    expect(Math.abs(early[0] - 1)).toBeLessThan(0.05) // barely moved after 0.1 s
    run(p, 5)
    expect(p.phase).toBe('play')
  })

  it('never commands a big jump: the approach is slower than the arm can go', () => {
    const p = new Player(motion(), [2, 0, 0, 0, 0, 0])
    let prev = [2, 0, 0, 0, 0, 0]
    while (p.phase === 'approach') {
      const out = p.tick(1 / 30)
      expect(Math.abs(out[0] - prev[0]) * 30).toBeLessThan(0.7) // rad/s, below the 1.0 cap
      prev = out
    }
  })

  it('plays at recorded speed, and at half speed takes twice as long', () => {
    for (const [speed, seconds] of [[1, 2], [0.5, 4]] as const) {
      const p = new Player(motion(), zeros(), { speed })
      while (p.phase === 'approach') p.tick(1 / 30)
      let t = 0
      while (p.phase !== 'done' && t < 20) {
        p.tick(1 / 30)
        t += 1 / 30
      }
      expect(t).toBeGreaterThan(seconds - 0.2)
      expect(t).toBeLessThan(seconds + 0.2)
    }
  })

  it('clamps speed to 0.25..1', () => {
    expect(new Player(motion(), zeros(), { speed: 5 }).options.speed).toBe(1)
    expect(new Player(motion(), zeros(), { speed: 0.01 }).options.speed).toBe(0.25)
  })

  it('loops when asked, and ends when not', () => {
    const looping = new Player(motion(), zeros(), { loop: true })
    run(looping, 12)
    expect(looping.phase).not.toBe('done')
    const once = new Player(motion(), zeros())
    run(once, 12)
    expect(once.phase).toBe('done')
  })

  it('output is always inside the joint limits', () => {
    const wild = motion()
    wild.samples = [{ t: 0, joints: zeros() }, { t: 1, joints: LIMITS.map(([, hi]) => hi * 50) }] // way out of range
    const p = new Player(wild, zeros())
    for (let i = 0; i < 200; i++) p.tick(1 / 30).forEach((v, j) => expect(v).toBeLessThanOrEqual(LIMITS[j][1]))
  })

  it('refuses an empty motion', () => {
    expect(() => new Player({ ...motion(), samples: [] }, zeros())).toThrow(/empty/)
  })
})

describe('sharing motions as JSON', () => {
  it('round trips', () => {
    expect(parseMotion(exportMotion(motion()))).toEqual(motion())
  })
  it('gives plain-words errors for bad files', () => {
    expect(() => parseMotion('not json')).toThrow(/not valid JSON/)
    expect(() => parseMotion(JSON.stringify({ ...motion(), version: 9 }))).toThrow(/different version/)
    expect(() => parseMotion(JSON.stringify({ ...motion(), name: '' }))).toThrow(/no name/)
    expect(() => parseMotion(JSON.stringify({ ...motion(), samples: [] }))).toThrow(/no movement/)
    const bad = motion()
    bad.samples[1].joints = [1, 2, 3]
    expect(() => parseMotion(JSON.stringify(bad))).toThrow(/damaged/)
    const backwards = motion()
    backwards.samples[2].t = 0.5
    expect(() => parseMotion(JSON.stringify(backwards))).toThrow(/out of order/)
  })
  it('clamps values from an imported file to the joint limits', () => {
    const m = motion()
    m.samples[1].joints[0] = 99
    expect(parseMotion(JSON.stringify(m)).samples[1].joints[0]).toBe(LIMITS[0][1])
  })
})

describe('MemoryStore', () => {
  it('saves, lists newest first, and removes', async () => {
    const s = new MemoryStore()
    await s.save({ ...motion(), name: 'a', createdAt: '2026-01-01T00:00:00Z' })
    await s.save({ ...motion(), name: 'b', createdAt: '2026-02-01T00:00:00Z' })
    expect((await s.list()).map((m) => m.name)).toEqual(['b', 'a'])
    await s.remove('b')
    expect((await s.list()).map((m) => m.name)).toEqual(['a'])
  })
})
