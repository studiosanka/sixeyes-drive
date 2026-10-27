// Practice-mode "hand": a touch pad (forward/back and left/right) plus a height slider stand in for
// moving the phone, so the page can be tried on any device. It feeds the same clutch logic as real AR.
import type { PhonePose } from '../teleop/clutch.ts'

const RANGE = 0.15 // metres of "phone movement" from one edge of the pad to the other side

export class PracticePad {
  private x = 0 // -1 left .. 1 right
  private forward = 0 // -1 back .. 1 forward
  private height = 0 // -1 low .. 1 high
  private readonly dot: HTMLElement

  constructor(readonly element: HTMLElement, slider: HTMLInputElement) {
    this.dot = element.querySelector('.pad-dot') as HTMLElement
    const move = (e: PointerEvent) => {
      const r = element.getBoundingClientRect()
      this.x = Math.min(Math.max(((e.clientX - r.left) / r.width) * 2 - 1, -1), 1)
      this.forward = Math.min(Math.max(1 - ((e.clientY - r.top) / r.height) * 2, -1), 1)
      this.draw()
    }
    element.addEventListener('pointerdown', (e) => {
      try {
        element.setPointerCapture(e.pointerId)
      } catch {
        /* not an active touch */
      }
      move(e)
    })
    element.addEventListener('pointermove', (e) => {
      if (e.buttons || element.hasPointerCapture(e.pointerId)) move(e)
    })
    slider.addEventListener('input', () => (this.height = Number(slider.value)))
    this.draw()
  }

  private draw() {
    this.dot.style.left = `${(this.x + 1) * 50}%`
    this.dot.style.top = `${(1 - this.forward) * 50}%`
  }

  /** Where the pretend phone is. WebXR axes: x right, y up, -z forward. */
  pose(): PhonePose {
    return { position: [this.x * RANGE, 1 + this.height * RANGE, -this.forward * RANGE], orientation: [0, 0, 0, 1] }
  }
}
