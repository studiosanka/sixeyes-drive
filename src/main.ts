import './styles.css'
import { App, TICK_HZ, type View } from './app.ts'
import { openStore } from './motions/store.ts'
import { checkPhone } from './teleop/capabilities.ts'
import { XrTracker } from './xr/session.ts'
import { TrackingProbe } from './xr/probe.ts'
import { PracticePad } from './ui/pad.ts'
import { GripperThumb, arcPoint, arcPosition, type Hand } from './ui/arc.ts'
import { Fault, HomingState, JOINTS } from './vendor/protocol/messages.ts'

const HOMING_LABEL: Record<number, string> = { [HomingState.unhomed]: 'Not homed', [HomingState.homing]: 'Homing…', [HomingState.ready]: 'Ready', [HomingState.fault]: 'Fault' }
const FAULT_LABEL: [number, string][] = [[Fault.hw_estop, 'E-stop pressed'], [Fault.watchdog, 'Lost contact (watchdog)'], [Fault.joint_limit, 'At a joint limit'], [Fault.stall, 'Joint stalled'], [Fault.bus_lost, 'A joint board stopped answering'], [Fault.homing_failed, 'Homing failed']]
const deg = (r: number) => ((r * 180) / Math.PI).toFixed(1)
const seconds = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

const root = document.getElementById('app')!
root.innerHTML = `
  <header>
    <h1>SixEyes Drive</h1>
    <span id="chip" class="chip">Not connected</span>
  </header>
  <p id="notice" class="notice" role="status" aria-live="polite" hidden></p>

  <section id="connect-panel">
    <div id="problems"></div>
    <button id="connect" class="primary">Connect to the arm (Bluetooth)</button>
    <button id="practice">Practice mode (no arm needed)</button>
    <p class="muted small">Practice mode works on any device. It uses a pretend arm.</p>
    <button id="xr-test">Test phone tracking (no arm needed)</button>
    <p class="muted small">Checks that this phone can follow its own movement. Needs Android, Chrome and ARCore.</p>
    <details class="pairing">
      <summary>First time with this arm?</summary>
      <p class="small">The arm only accepts a new phone for <b>one minute after you switch it on</b>, or after you <b>hold the BOOT button on the Base board for 3 seconds</b>. Do one of those, then tap Connect and choose the arm (it shows up as <b>SixEyes-</b> and four letters or numbers). Android will ask you to pair: accept. After that, this phone can reconnect any time.</p>
    </details>
  </section>

  <section id="xr-panel" hidden>
    <h2>Phone tracking test</h2>
    <p id="xr-status" class="xr-status">Starting…</p>
    <table class="xr-table"><tbody>
      <tr><th>Left / right</th><td id="xr-x">0.0 cm</td></tr>
      <tr><th>Up / down</th><td id="xr-y">0.0 cm</td></tr>
      <tr><th>Forward / back</th><td id="xr-z">0.0 cm</td></tr>
      <tr><th>Updates per second</th><td id="xr-fps">0</td></tr>
    </tbody></table>
    <p class="small muted">Hold the phone still: the numbers should stay steady. Move it 20 cm forward: one number should change by about 20. Bring it back: they should return near zero.</p>
    <div class="row"><button id="xr-reset">Set zero here</button><button id="xr-end" class="danger">End test</button></div>
  </section>

  <section id="drive-panel" hidden>
    <div class="row">
      <button id="home" class="big">Home</button>
      <button id="stop" class="big danger">Stop</button>
    </div>
    <button id="track" class="wide" hidden>Start phone tracking</button>
    <div id="practice-hand" hidden>
      <div id="pad" class="pad" aria-label="Pretend phone movement: forward, back, left, right"><span class="pad-dot"></span></div>
      <label class="small muted">Height <input id="height" type="range" min="-1" max="1" step="0.01" value="0" /></label>
      <p class="small muted">Drag in the box to move the pretend phone. Hold <b>Hold to move</b> (or the space bar) to drive.</p>
    </div>
    <div id="clutch" class="thumbzone" role="button" tabindex="0" aria-disabled="true" aria-label="Hold to move. Slide your thumb up the arc to open the gripper and down to close it.">
      <svg id="arc" aria-hidden="true"><path id="arc-track" class="arc-track" /><path id="arc-fill" class="arc-fill" /><circle id="arc-dot" class="arc-dot" r="14" /></svg>
      <div class="zone-text"><b>Hold to move</b><span>Slide up to open the gripper, down to close it</span></div>
      <div id="grip-read" class="grip-read">0%</div>
    </div>
    <p id="xr-pos" class="small muted xr-pos" hidden>Phone moved: 0.0, 0.0, 0.0 cm</p>
    <p id="reach" class="small warn" hidden>Out of reach: the arm is going as close as it can.</p>
    <label class="small muted hand">Thumb <select id="hand"><option value="right">Right hand</option><option value="left">Left hand</option></select></label>
  </section>

  <section id="motion-panel" hidden>
    <h2>Record &amp; Replay</h2>
    <div class="row">
      <input id="name" type="text" maxlength="60" placeholder="Name this motion" aria-label="Motion name" />
      <button id="record">Record</button>
    </div>
    <ul id="motions" class="motions"></ul>
    <div class="row small">
      <label>Speed
        <select id="speed"><option value="0.25">0.25×</option><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>1×</option></select>
      </label>
      <label><input id="loop" type="checkbox" /> Loop</label>
      <label class="file">Import <input id="import" type="file" accept=".json,application/json" hidden /></label>
    </div>
    <p id="persist" class="muted small" hidden>Motions are not being saved on this browser (private mode?). Export them to keep them.</p>
  </section>

  <details id="details" hidden>
    <summary>Details</summary>
    <table id="table"><thead><tr><th>Joint</th><th>Now</th><th>Target</th></tr></thead><tbody></tbody></table>
    <p id="facts" class="small muted"></p>
  </details>
  <footer class="small muted">The arm stops by itself if it loses contact for a fraction of a second. Keep clear of it while it moves.</footer>
`

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const el = {
  chip: $('chip'), notice: $('notice'), problems: $('problems'), connectPanel: $('connect-panel'), drivePanel: $('drive-panel'), motionPanel: $('motion-panel'),
  connect: $<HTMLButtonElement>('connect'), practice: $<HTMLButtonElement>('practice'), home: $<HTMLButtonElement>('home'), stop: $<HTMLButtonElement>('stop'),
  track: $<HTMLButtonElement>('track'), practiceHand: $('practice-hand'), xrTest: $<HTMLButtonElement>('xr-test'), xrPanel: $('xr-panel'), xrStatus: $('xr-status'), xrReset: $<HTMLButtonElement>('xr-reset'), xrEnd: $<HTMLButtonElement>('xr-end'), clutch: $('clutch'), xrPos: $('xr-pos'), gripRead: $('grip-read'), hand: $<HTMLSelectElement>('hand'), reach: $('reach'),
  name: $<HTMLInputElement>('name'), record: $<HTMLButtonElement>('record'),
  motions: $('motions'), speed: $<HTMLSelectElement>('speed'), loop: $<HTMLInputElement>('loop'), import: $<HTMLInputElement>('import'), persist: $('persist'),
  details: $('details'), tbody: document.querySelector('#table tbody') as HTMLElement, facts: $('facts'),
}

const pad = new PracticePad($('pad'), $<HTMLInputElement>('height'))
const xr = new XrTracker()
const store = await openStore()
const app = new App(store)

// ---------------------------------------------------------------- capability check
void checkPhone().then((p) => {
  el.problems.replaceChildren(
    ...p.map((x) => {
      const d = document.createElement('div')
      d.className = 'problem'
      const b = document.createElement('b')
      b.textContent = x.title
      const t = document.createElement('p')
      t.textContent = x.advice
      d.append(b, t)
      return d
    }),
  )
  el.connect.disabled = p.some((x) => x.id === 'insecure' || x.id === 'ios' || x.id === 'no-bluetooth')
})

// ---------------------------------------------------------------- buttons
const livePos = new TrackingProbe()
const currentPose = () => (app.view().practice ? pad.pose() : xr.latest)
const pressClutch = () => {
  const pose = currentPose()
  if (!pose) return app.notify('Start phone tracking first.', 'Tap "Start phone tracking", then hold the phone like a pointer.')
  livePos.reset(pose) // the readout shows how far the phone has moved since this press
  app.pressClutch(pose)
}
function showNotice(text: string, hint: string) {
  el.notice.hidden = false
  el.notice.replaceChildren(document.createTextNode(text), ...(hint ? [document.createElement('br'), Object.assign(document.createElement('span'), { className: 'muted', textContent: hint })] : []))
}

el.connect.onclick = () => void app.connectBle()
el.practice.onclick = () => void app.connectPractice()
el.home.onclick = () => void (app.view().homing === HomingState.fault ? app.clearFault() : app.home())
el.stop.onclick = () => void app.stop()

// ---------------------------------------------------------------- tracking test (no arm needed)
const probe = new TrackingProbe()
let testing = false
let lastProbe = 0
let lastPos = 0
const setTesting = (on: boolean) => {
  testing = on
  render(app.view())
}
el.xrTest.onclick = async () => {
  const blocking = (await checkPhone()).filter((p) => p.id === 'insecure' || p.id === 'ios' || p.id === 'no-xr')
  if (blocking.length) return app.notify(blocking[0].title, blocking[0].advice)
  try {
    probe.reset(null)
    await xr.start(root, () => setTesting(false))
    setTesting(true)
  } catch (e) {
    app.notify('Could not start phone tracking.', String((e as Error)?.message ?? e))
  }
}
el.xrReset.onclick = () => probe.reset(xr.latest)
el.xrEnd.onclick = () => xr.stop()
function drawProbe() {
  const r = probe.read(xr.latest, xr.frames, performance.now())
  const [x, y, z] = r.cm
  $('xr-x').textContent = `${x.toFixed(1)} cm`
  $('xr-y').textContent = `${y.toFixed(1)} cm`
  $('xr-z').textContent = `${z.toFixed(1)} cm`
  $('xr-fps').textContent = r.fps.toFixed(0)
  el.xrStatus.textContent = xr.error ? `Error: ${xr.error}` : r.tracking ? 'Tracking OK' : 'Tracking lost: point the camera at something with detail and light'
  el.xrStatus.dataset.state = r.tracking ? 'ok' : 'lost'
}
el.track.onclick = () =>
  void xr.start(root, () => render(app.view())).then(() => render(app.view())).catch((e) => app.notify('Could not start phone tracking.', String(e?.message ?? e)))

// The thumb zone is "Hold to move" and the gripper at once. Pointer capture keeps the touch alive if the thumb slides off it.
const thumb = new GripperThumb()
let thumbDown = false
const zoneDisabled = () => el.clutch.getAttribute('aria-disabled') === 'true'
const thumbAt = (e: PointerEvent) => {
  const r = el.clutch.getBoundingClientRect()
  return arcPosition(e.clientX - r.left, e.clientY - r.top, r.width, r.height, hand)
}
el.clutch.addEventListener('pointerdown', (e) => {
  if (zoneDisabled() || thumbDown) return
  thumbDown = true
  capture(el.clutch, e)
  pressClutch()
  thumb.down(thumbAt(e), app.view().gripper)
})
el.clutch.addEventListener('pointermove', (e) => {
  if (!thumbDown) return
  const goal = thumb.move(thumbAt(e), app.view().gripper)
  if (goal !== null) app.setGripperGoal(goal)
})
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
  el.clutch.addEventListener(ev, () => {
    if (!thumbDown) return
    thumbDown = false
    thumb.up()
    app.setGripperGoal(null)
    app.releaseClutch()
  })
el.clutch.addEventListener('contextmenu', (e) => e.preventDefault())
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat && app.view().practice && (e.target as HTMLElement).tagName !== 'INPUT') {
    e.preventDefault()
    pressClutch()
  }
})
window.addEventListener('keyup', (e) => e.code === 'Space' && app.releaseClutch())

/** Keeps a press alive if the finger slides off the button. Harmless if the browser refuses. */
const capture = (target: HTMLElement, e: PointerEvent) => {
  try {
    target.setPointerCapture(e.pointerId)
  } catch {
    /* not an active touch (for example a test event) */
  }
}

// Which thumb: right by default. Remembered on this phone only.
let hand: Hand = 'right'
try {
  if (localStorage.getItem('sixeyes-drive-hand') === 'left') hand = 'left'
} catch {
  /* storage blocked: stay with the default */
}
el.hand.value = hand
el.hand.onchange = () => {
  hand = el.hand.value === 'left' ? 'left' : 'right'
  try {
    localStorage.setItem('sixeyes-drive-hand', hand)
  } catch {
    /* not remembered */
  }
  drawArc(app.view().gripper)
}

/** Draws the arc for the current hand and zone size, with the gripper's opening marked on it. */
function drawArc(gripper: number) {
  const w = el.clutch.clientWidth
  const h = el.clutch.clientHeight
  if (!w || !h) return
  const radius = Math.min(w, h) * 0.8
  $('arc').setAttribute('viewBox', `0 0 ${w} ${h}`)
  const t = Math.min(Math.max(gripper / 100, 0), 1)
  const path = (to: number) => {
    const a = arcPoint(0, w, h, radius, hand)
    const b = arcPoint(to, w, h, radius, hand)
    return `M ${a.x} ${a.y} A ${radius} ${radius} 0 0 ${hand === 'right' ? 1 : 0} ${b.x} ${b.y}`
  }
  $('arc-track').setAttribute('d', path(1))
  $('arc-fill').setAttribute('d', t > 0 ? path(t) : '')
  const dot = arcPoint(t, w, h, radius, hand)
  $('arc-dot').setAttribute('cx', String(dot.x))
  $('arc-dot').setAttribute('cy', String(dot.y))
  el.gripRead.textContent = `${Math.round(gripper)}%`
  el.gripRead.style.left = hand === 'right' ? '1rem' : 'auto'
  el.gripRead.style.right = hand === 'right' ? 'auto' : '1rem'
}
window.addEventListener('resize', () => drawArc(app.view().gripper))

el.record.onclick = () => {
  if (app.view().recording) {
    void app.stopRecord(el.name.value).then(() => (el.name.value = ''))
  } else app.startRecord()
}
el.speed.onchange = () => (app.replaySpeed = Number(el.speed.value))
el.loop.onchange = () => (app.replayLoop = el.loop.checked)
el.import.onchange = async () => {
  const file = el.import.files?.[0]
  if (file) await app.importMotion(await file.text())
  el.import.value = ''
}

// Safety: leaving the page or switching apps stops the arm.
document.addEventListener('visibilitychange', () => document.hidden && app.view().connected && void app.stop())

// ---------------------------------------------------------------- drawing
let motionsKey = ''
function render(v: View) {
  const ready = v.homing === HomingState.ready
  const replaying = !!v.replay
  el.chip.textContent = !v.connected ? 'Not connected' : `${v.practice ? 'Practice' : v.deviceName} · ${HOMING_LABEL[v.homing]}`
  el.chip.dataset.state = !v.connected ? 'off' : v.homing === HomingState.fault ? 'fault' : ready ? 'ready' : 'wait'

  el.notice.hidden = !v.notice
  if (v.notice) showNotice(v.notice.text, v.notice.hint)

  el.connectPanel.hidden = v.connected || testing
  el.xrPanel.hidden = !testing
  el.drivePanel.hidden = !v.connected
  const lite = xr.active // while tracking, skip the joint table: less to redraw (Record and Replay stay available)
  el.motionPanel.hidden = !v.connected
  el.details.hidden = !v.connected || lite
  el.xrPos.hidden = !(v.connected && lite)

  el.home.textContent = v.homing === HomingState.fault ? 'Clear fault' : v.homing === HomingState.homing ? 'Homing…' : ready ? 'Home again' : 'Home'
  el.home.disabled = v.homing === HomingState.homing || replaying
  el.track.hidden = v.practice || xr.active
  el.practiceHand.hidden = !v.practice
  el.clutch.setAttribute('aria-disabled', String(!ready || replaying))
  el.clutch.classList.toggle('held', v.clutch)
  drawArc(v.gripper)
  el.reach.hidden = !(v.clutch && v.outOfReach)

  el.record.textContent = v.recording ? `Stop recording (${seconds(v.recordSeconds)})` : 'Record'
  el.record.classList.toggle('danger', v.recording)
  el.record.disabled = !v.recording && (!ready || replaying)
  el.persist.hidden = v.motionsPersist

  const key = JSON.stringify([v.motions.map((m) => m.name), ready, v.recording, replaying, v.replay?.name])
  if (key !== motionsKey) {
    motionsKey = key
    el.motions.replaceChildren(...v.motions.map((m) => motionRow(m.name, m.samples[m.samples.length - 1].t, ready && !v.recording && !replaying, v.replay?.name === m.name)))
    if (!v.motions.length) el.motions.append(Object.assign(document.createElement('li'), { className: 'muted small', textContent: 'No motions yet. Press Record, drive, then stop.' }))
  }
  const bar = el.motions.querySelector<HTMLElement>('.progress')
  if (bar && v.replay) bar.style.width = `${Math.round(v.replay.progress * 100)}%`

  if (lite) return
  el.tbody.replaceChildren(
    ...JOINTS.map((j, i) => {
      const tr = document.createElement('tr')
      const grip = j === 'gripper'
      tr.append(...[j.replace('_', ' '), grip ? `${v.measured[i].toFixed(0)}%` : `${deg(v.measured[i])}°`, grip ? `${v.target[i].toFixed(0)}%` : `${deg(v.target[i])}°`].map((t) => Object.assign(document.createElement('td'), { textContent: t })))
      return tr
    }),
  )
  const faults = FAULT_LABEL.filter(([bit]) => v.faults & bit).map(([, label]) => label)
  el.facts.textContent = `Firmware ${v.firmware || '?'} · ${faults.length ? 'Warnings: ' + faults.join(', ') : 'No warnings'}`
}

function motionRow(name: string, length: number, canPlay: boolean, playing: boolean) {
  const li = document.createElement('li')
  const label = document.createElement('span')
  label.className = 'motion-name'
  label.textContent = `${name} · ${length.toFixed(1)} s`
  const play = Object.assign(document.createElement('button'), { textContent: playing ? 'Playing…' : 'Replay', disabled: !canPlay })
  play.onclick = () => app.replay(name)
  const share = Object.assign(document.createElement('button'), { textContent: 'Export' })
  share.onclick = () => {
    const text = app.exportMotion(name)
    if (!text) return
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: `${name.replace(/[^\w-]+/g, '_')}.sixeyes-motion.json` })
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const del = Object.assign(document.createElement('button'), { textContent: 'Delete', disabled: playing })
  del.onclick = () => confirm(`Delete "${name}"?`) && void app.deleteMotion(name)
  li.append(label, play, share, del)
  if (playing) li.append(Object.assign(document.createElement('div'), { className: 'bar', innerHTML: '<div class="progress"></div>' }))
  return li
}

// Redrawing the page is the main cost over the AR view on a weak phone, so while tracking it is limited to 10 times a second
// (the arm itself is still driven at 30 Hz, separately).
let queued = false
let lastRender = 0
const AR_RENDER_MS = 100
app.onChange(() => {
  if (queued) return
  queued = true
  const draw = () => {
    queued = false
    lastRender = performance.now()
    render(app.view())
  }
  const wait = xr.active ? Math.max(0, AR_RENDER_MS - (performance.now() - lastRender)) : 0
  if (wait > 0) setTimeout(() => requestAnimationFrame(draw), wait)
  else requestAnimationFrame(draw)
})

// ---------------------------------------------------------------- the 30 Hz loop
let last = performance.now()
setInterval(() => {
  const now = performance.now()
  const dt = Math.min((now - last) / 1000, 0.2)
  last = now
  const pose = currentPose()
  if (pose) app.updatePose(pose)
  app.tick(dt)
  if (xr.active && !testing && now - lastPos >= 250) {
    lastPos = now
    const [x, y, z] = livePos.read(xr.latest, xr.frames, now).cm
    el.xrPos.textContent = xr.latest ? `Phone moved: ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)} cm (right, up, toward you)` : 'Tracking lost: point the camera at something with detail and light'
  }
  if (testing && now - lastProbe >= 250) {
    lastProbe = now
    drawProbe() // slowly: redrawing text over the camera view 30 times a second can stall a mid-range phone
  }
}, 1000 / TICK_HZ)

await app.init()
render(app.view())
