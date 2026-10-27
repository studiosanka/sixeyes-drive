# Appendix: how it works

## The pieces

```
phone movement ─► clutch ─► inverse kinematics ─► joint targets ─► ArmLink ─► Bluetooth ─► arm
                                                                       ▲
                          Record / Replay ─────────────────────────────┘ (replay replaces the clutch)
```

| Folder | Job |
|---|---|
| `src/vendor/` | Copies of the shared protocol code and arm maths (see below). Do not edit |
| `src/ble/` | `Transport` (Bluetooth or simulator) and `ArmLink` (handshake, commands, state, heartbeat) |
| `src/sim/` | The practice arm: a TypeScript twin of the simulator in `sixeyes-host` |
| `src/teleop/` | Clutch mapping, `Teleop` (clutch + inverse kinematics), phone capability check |
| `src/xr/` | WebXR phone tracking |
| `src/motions/` | Recorder, player, JSON sharing, storage (IndexedDB) |
| `src/app.ts` | The brain: decides what to send 30 times a second. No DOM, so it is fully testable |
| `src/main.ts`, `src/ui/` | The screen |

## Shared code (vendor)

`src/vendor/` holds copies from two sibling repos so this repo builds on its own:

- `sixeyes-host/protocol/` → message definitions and the frame codec (COBS + CRC-16)
- `sixeyes_description/export/js/` → the arm's shape and the kinematics maths

Refresh with `pnpm sync` (needs the sibling repos next to this one); `pnpm sync:check` fails if the copies are stale. Change the originals, never the copies.

## The clutch

While **Hold to move** is pressed, the phone's movement since the press is added to where the gripper was at the press (like lifting a mouse). Two details:

- **Forward is where the phone points when you press**, so you can stand anywhere. Hold the phone like a pointer, not flat and not pointing straight down (then it reuses the last heading).
- Rotations are copied the same way: turn the phone 30° and the gripper turns 30°. The arm has 5 joints, so position wins over orientation (see `sixeyes_description`).

## Safety rules the page follows

1. No motion before Home; Record, Replay and the clutch are disabled until the arm says Ready.
2. The page sends targets 30 times a second while moving, plus a heartbeat every 50 ms while ready. The arm stops by itself if it hears nothing for 200 ms, so a dropped connection stops the arm.
3. **Stop** is never blocked: it clears everything and tells the arm, and the arm's own watchdog backs it up.
4. Leaving the page (switching apps, locking the screen) sends Stop.
5. Replay first glides slowly to the motion's start pose, never jumps; it clamps to the same joint limits as live driving and cannot start while recording or driving.
6. Imported motion files are validated and clamped; names are shown as text, never as HTML.
7. The arm enforces its own limits and speeds. The page's limits are placeholders from the arm model.

## Bluetooth

One GATT service, two characteristics (UUIDs in the protocol): the phone writes to `rx`, the arm notifies on `tx`. BLE is a byte stream here: frames are split into 20-byte writes, and incoming notifications go into the same frame parser as USB, so the connection's MTU only affects speed.

## Motion files

`*.sixeyes-motion.json`: `{ version, name, createdAt, samples: [{ t, joints: [5 angles in radians, gripper 0..100] }] }`, about 30 samples a second.
