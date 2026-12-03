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
      requiredFeatures: ['local'], // nothing else is asked for: no hit-test, planes, anchors or light estimation
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root: overlay },
    })
    // WebXR needs something to draw on. We only want the pose, so the cheapest possible surface: no antialiasing, no depth or
    // stencil buffer, low-power GPU, and a very small framebuffer that is simply filled with a flat dark colour. That colour is
    // opaque, so it also covers the camera feed: the person never sees the room, and nothing but the pose is used.
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl', { xrCompatible: true, antialias: false, depth: false, stencil: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: false }) as WebGLRenderingContext
    await session.updateRenderState({ baseLayer: new (window as any).XRWebGLLayer(session, gl, { antialias: false, depth: false, stencil: false, alpha: false, framebufferScaleFactor: 0.25 }) })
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
      gl.clearColor(0.09, 0.08, 0.06, 1) // flat dark, opaque: hides the camera view
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    session.requestAnimationFrame(frame)
  }

  stop() {
    void this.session?.end()
  }
}
