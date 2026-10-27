# sixeyes-drive

Drive a [SixEyes](https://github.com/studiosanka/sixeyes) robot arm by moving your phone.

Open this page in Chrome on an Android phone, connect to the arm over Bluetooth, hold the big button and move the phone: the gripper follows your hand. You can also record a movement and replay it, with no computer and no code.

> **Work in progress.** Everything works with the built-in practice arm. It has **not been tried on a real phone or a real arm yet.** The arm's firmware speaks Bluetooth (it is written and passes its automated checks), but nobody has run it together with this page on a real arm.

## Try it now (no arm, no phone)

You need [Node.js](https://nodejs.org) 20 or newer and [pnpm](https://pnpm.io).

```
pnpm install
pnpm dev
```

Open the address it prints, press **Practice mode**, press **Home**, then drag in the box and hold **Hold to move** (or the space bar).

## What you need for a real arm

- An **Android phone** with **Chrome** and Google's **ARCore** (many budget phones do not have it; the page checks and tells you).
- The arm's Base board powered on, with working Bluetooth firmware.
- iPhones cannot do this (Apple blocks Bluetooth and AR tracking in the browser).

## The buttons

| Button | What it does |
|---|---|
| **Home** | The arm finds its zero position. Nothing moves until you do this |
| **Hold to move** | While held, the gripper follows your phone. Let go to reposition your hand |
| **Open / Close gripper** | Hold to open or close |
| **Record** | Records your movement. Press again to save it |
| **Replay** | Plays a saved motion back, slowly to the start pose first |
| **Stop** | Stops the arm at once and holds position |

## Status

| Part | State |
|---|---|
| Page, practice arm, Record & Replay | ✅ works, 54 tests |
| Bluetooth connection | 🚧 written, not tried on a real arm |
| Phone tracking (WebXR) | 🚧 written, not tried on a real phone |
| Save a motion on the arm itself | ⬜ not in this page yet (the firmware can store motions) |
| List of tested phones | ⬜ empty ([docs/tested-phones.md](docs/tested-phones.md)) |

## More

[How it works](docs/appendix/appendix-how-it-works.md) · [Testing on a real phone](docs/appendix/appendix-testing-on-a-phone.md) · [Putting it on the website](docs/appendix/appendix-website.md) · [Contributing](CONTRIBUTING.md) · Licence: Apache-2.0

Built by [Studio Sanka](https://github.com/studiosanka). Developed with AI assistance from [Claude](https://www.anthropic.com/claude) (Anthropic); the designs, decisions and review are by the Studio Sanka team.
