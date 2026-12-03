// Tracks the phone's position and orientation with WebXR (augmented reality) while the page is open.
// NOT TESTED on a real phone yet: it needs Android, Chrome and ARCore. See docs/appendix/appendix-testing-on-a-phone.md.
import type { PhonePose } from '../teleop/clutch.ts'

/* eslint-disable @typescript-eslint/no-explicit-any */

export class XrTracker {
  private session: any = null
  latest: PhonePose | null = null
  /** Frames received, and whether the last one had a pose (false = tracking lost). Used by the tracking test. */
  frames = 0
  tracking = false
  /** Set if the frame loop threw, so the page can show it instead of freezing silently. */
  error: string | null = null

  get active() {
    return !!this.session
  }

  /** Must be called from a tap. `overlay` is the page element that stays visible on top of the camera view. */
  async start(overlay: HTMLElement, onEnd: () => void) {
    const xr = (navigator as any).xr
    const session = await xr.requestSession('immersive-ar', {
      requiredFeatures: ['local'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root: overlay },
    })
    // WebXR needs something to draw on, even though we draw nothing: the camera feed is the background.
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl', { xrCompatible: true }) as WebGLRenderingContext
    await session.updateRenderState({ baseLayer: new (window as any).XRWebGLLayer(session, gl) })
    const space = await session.requestReferenceSpace('local')
    this.session = session
    session.addEventListener('end', () => {
      this.session = null
      this.latest = null
      this.tracking = false
      onEnd()
    })
    const frame = (_t: number, f: any) => {
      try {
        draw(f)
      } catch (e) {
        this.error = String((e as Error)?.message ?? e)
      }
      session.requestAnimationFrame(frame) // keep going even after a bad frame
    }
    const draw = (f: any) => {
      const viewer = f.getViewerPose(space)
      this.frames++
      this.tracking = !!viewer
      if (viewer) {
        const { position: p, orientation: o } = viewer.transform
        this.latest = { position: [p.x, p.y, p.z], orientation: [o.x, o.y, o.z, o.w] }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, session.renderState.baseLayer.framebuffer)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    session.requestAnimationFrame(frame)
  }

  stop() {
    void this.session?.end()
  }
}
