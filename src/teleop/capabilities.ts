// Can this phone drive the arm? Checked up front, with advice in plain words.
export interface Problem {
  id: 'insecure' | 'ios' | 'no-bluetooth' | 'no-xr'
  title: string
  advice: string
}

export interface Environment {
  isSecureContext?: boolean
  navigator?: {
    userAgent?: string
    bluetooth?: unknown
    xr?: { isSessionSupported(mode: string): Promise<boolean> }
  }
}

/** Empty list = good to go. Practice mode works on any device regardless. */
export async function checkPhone(env: Environment = globalThis as unknown as Environment): Promise<Problem[]> {
  const problems: Problem[] = []
  const nav = env.navigator ?? {}
  const ua = nav.userAgent ?? ''
  if (env.isSecureContext === false) {
    problems.push({ id: 'insecure', title: 'This page is not secure', advice: 'Open it with https:// (the Studio Sanka website does this). Bluetooth and motion tracking only work on secure pages.' })
  }
  if (/iPhone|iPad|iPod/.test(ua)) {
    problems.push({ id: 'ios', title: 'iPhones cannot drive the arm yet', advice: 'Apple does not allow Bluetooth or AR tracking in the browser. Use an Android phone with Chrome, or try Practice mode.' })
    return problems
  }
  if (!nav.bluetooth) {
    problems.push({ id: 'no-bluetooth', title: 'This browser cannot use Bluetooth', advice: 'Use Chrome on an Android phone, and make sure Bluetooth is on.' })
  }
  let xr = false
  try {
    xr = (await nav.xr?.isSessionSupported('immersive-ar')) ?? false
  } catch {
    xr = false
  }
  if (!xr) {
    problems.push({ id: 'no-xr', title: "This phone can't track its movement in AR", advice: 'Needs Android with Google Play Services for AR (ARCore) installed. Many budget phones are not supported. Check the list of tested phones in the guide.' })
  }
  return problems
}
