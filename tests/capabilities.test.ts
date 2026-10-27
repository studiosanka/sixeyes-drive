import { describe, expect, it } from 'vitest'
import { checkPhone } from '../src/teleop/capabilities.ts'

const xr = (ok: boolean) => ({ isSessionSupported: async () => ok })

describe('checkPhone', () => {
  it('passes on a capable Android phone', async () => {
    expect(await checkPhone({ isSecureContext: true, navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130', bluetooth: {}, xr: xr(true) } })).toEqual([])
  })
  it('explains iPhones and stops there', async () => {
    const p = await checkPhone({ isSecureContext: true, navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' } })
    expect(p.map((x) => x.id)).toEqual(['ios'])
    expect(p[0].advice).toMatch(/Android/)
  })
  it('flags a phone without ARCore', async () => {
    const p = await checkPhone({ isSecureContext: true, navigator: { userAgent: 'Android', bluetooth: {}, xr: xr(false) } })
    expect(p.map((x) => x.id)).toEqual(['no-xr'])
  })
  it('flags a desktop browser with no Bluetooth or AR', async () => {
    const p = await checkPhone({ isSecureContext: true, navigator: { userAgent: 'Firefox' } })
    expect(p.map((x) => x.id)).toEqual(['no-bluetooth', 'no-xr'])
  })
  it('flags an insecure page', async () => {
    const p = await checkPhone({ isSecureContext: false, navigator: { userAgent: 'Android', bluetooth: {}, xr: xr(true) } })
    expect(p.map((x) => x.id)).toEqual(['insecure'])
  })
  it('survives xr throwing', async () => {
    const throwing = { isSessionSupported: async () => { throw new Error('nope') } }
    const p = await checkPhone({ isSecureContext: true, navigator: { userAgent: 'Android', bluetooth: {}, xr: throwing } })
    expect(p.map((x) => x.id)).toEqual(['no-xr'])
  })
})
