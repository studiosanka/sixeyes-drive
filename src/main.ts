import './styles.css'
import { App, TICK_HZ, type View } from './app.ts'
import { openStore } from './motions/store.ts'
import { checkPhone } from './teleop/capabilities.ts'
import { XrTracker } from './xr/session.ts'
import { PracticePad } from './ui/pad.ts'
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
    <details class="pairing">
      <summary>First time with this arm?</summary>
      <p class="small">The arm only accepts a new phone for <b>one minute after you switch it on</b>, or after you <b>hold the BOOT button on the Base board for 3 seconds</b>. Do one of those, then tap Connect and choose the arm (it shows up as <b>SixEyes-</b> and four letters or numbers). Android will ask you to pair: accept. After that, this phone can reconnect any time.</p>
    </details>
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
    <button id="clutch" class="clutch" disabled>Hold to move</button>
    <p id="reach" class="small warn" hidden>Out of reach: the arm is going as close as it can.</p>
    <div class="row">
      <button id="open" class="grip" disabled>Open gripper</button>
      <button id="close" class="grip" disabled>Close gripper</button>
    </div>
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
  track: $<HTMLButtonElement>('track'), practiceHand: $('practice-hand'), clutch: $<HTMLButtonElement>('clutch'), reach: $('reach'),
  open: $<HTMLButtonElement>('open'), close: $<HTMLButtonElement>('close'), name: $<HTMLInputElement>('name'), record: $<HTMLButtonElement>('record'),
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
const currentPose = () => (app.view().practice ? pad.pose() : xr.latest)
const pressClutch = () => {
  const pose = currentPose()
  if (!pose) return app.notify('Start phone tracking first.', 'Tap "Start phone tracking", then hold the phone like a pointer.')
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
el.track.onclick = () =>
  void xr.start(root, () => render(app.view())).then(() => render(app.view())).catch((e) => app.notify('Could not start phone tracking.', String(e?.message ?? e)))

// Hold-to-move: pointer capture keeps the press alive even if the finger slides off the button.
el.clutch.addEventListener('pointerdown', (e) => {
  capture(el.clutch, e)
  pressClutch()
})
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.clutch.addEventListener(ev, () => app.releaseClutch())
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
const hold = (button: HTMLButtonElement, dir: 1 | -1) => {
  button.addEventListener('pointerdown', (e) => {
    capture(button, e)
    app.setGripper(dir)
  })
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(ev, () => app.setGripper(0))
}
hold(el.open, 1)
hold(el.close, -1)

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

  el.connectPanel.hidden = v.connected
  el.drivePanel.hidden = !v.connected
  el.motionPanel.hidden = !v.connected
  el.details.hidden = !v.connected

  el.home.textContent = v.homing === HomingState.fault ? 'Clear fault' : v.homing === HomingState.homing ? 'Homing…' : ready ? 'Home again' : 'Home'
  el.home.disabled = v.homing === HomingState.homing || replaying
  el.track.hidden = v.practice || xr.active
  el.practiceHand.hidden = !v.practice
  el.clutch.disabled = !ready || replaying
  el.clutch.classList.toggle('held', v.clutch)
  el.reach.hidden = !(v.clutch && v.outOfReach)
  el.open.disabled = el.close.disabled = !ready || replaying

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

let queued = false
app.onChange(() => {
  if (queued) return
  queued = true
  requestAnimationFrame(() => {
    queued = false
    render(app.view())
  })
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
}, 1000 / TICK_HZ)

await app.init()
render(app.view())
