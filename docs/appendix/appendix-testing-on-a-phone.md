# Appendix: testing on a real phone

Bluetooth and AR tracking could not be tried while this was written. This is the checklist for the first real test. Do it **without the arm powered** first, then with the arm.

## Getting the page onto the phone

Web Bluetooth and WebXR only work on secure (`https://` or `localhost`) pages.

- **USB cable (easiest):** turn on USB debugging on the phone, plug it in, run `pnpm dev` on the computer, then on the computer open `chrome://inspect/#devices`, click **Port forwarding**, add `5173 → localhost:5173`. On the phone open `http://localhost:5173`. `localhost` counts as secure.
- **Deployed:** the Studio Sanka website at `/drive/app/` is `https`, so it just works (see [appendix-website.md](appendix-website.md)).

## Checklist

Tick these off and record the phone model in [../tested-phones.md](../tested-phones.md).

1. **Capability check:** the page lists no problems on a good phone. On a phone without ARCore, "can't track its movement in AR" appears.
1b. **Test phone tracking** (connect screen, no arm needed): tapping it opens the camera view and shows live centimetres, updates per second and "Tracking OK". Hold still: steady numbers. Move 20 cm forward: one number changes by about 20. Cover the camera: "Tracking lost". Set zero here and End test work.
2. **Practice mode** works on the phone: touch pad, Hold to move, Record, Replay, Export, Import.
3. **Start phone tracking:** tapping it opens the camera view with the page still on top (dom-overlay) and the buttons still work. If the buttons vanish, the overlay did not attach (note the Chrome version).
4. **Clutch direction:** point the phone forward, hold **Hold to move**, push the phone forward 10 cm: the *practice* arm's gripper should go forward. Left, right, up and down likewise. Turn the phone and check the rotation matches. (Use the Details table to watch joint angles.)
5. **Tracking drift:** hold the phone still for 30 s with the clutch held; the target must not wander.
6. **Bluetooth, arm unpowered:** Connect should show the device picker and find nothing. Cancelling must not show an error.
7. **Bluetooth, arm powered (firmware work package 3 is written and passes its checks; this is its first test with a real phone):**
   - **pairing first:** a new phone can only pair in the first minute after the arm is switched on, or after holding the BOOT button on the Base board for 3 seconds. Check both ways, and check that a phone that was refused sees "The arm did not answer" with the pairing advice, and that a phone that paired before reconnects at any time;
   - the picker lists the arm (named `SixEyes-` plus four characters); connecting shows "Not homed";
   - Details shows the firmware version;
   - Home works; moving works; Stop stops;
   - switch the phone to airplane mode or walk out of range mid-move: the arm must stop within about 200 ms and the page must say the connection was lost;
   - **message sizes:** if connecting works but state is slow, check the arm's notification rate and MTU (see `FIRMWARE_HANDOFF.md`).
8. **Safety:** lock the screen or switch apps while holding the clutch: the arm must stop.
9. **Battery and heat:** 10 minutes of AR tracking; note battery drop and whether the phone throttles.

## If something fails

Turn on remote debugging (`chrome://inspect`) and copy the console output into an issue. Most failures will be one of: wrong GATT UUIDs between firmware and `sixeyes-host/protocol/messages.yaml`, the arm not answering `hello`, or a Chrome flag needed for WebXR on that phone.
