// Copies the shared protocol and kinematics code from the sibling repos into src/vendor/.
//
//   pnpm sync           copy (overwrites)
//   pnpm sync:check     exit 1 if the copies are out of date (CI uses --check with the repos checked out next to this one)
//
// Why copies: this repo must build on its own, with no access to the others. The sources of truth are
//   sixeyes-host/protocol/        (messages, codec)      sixeyes_description/export/js/   (arm shape, maths)
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const parent = resolve(root, '..')
const check = process.argv.includes('--check')

const FILES = [
  ['sixeyes-host/protocol/ts/codec.ts', 'src/vendor/protocol/codec.ts'],
  ['sixeyes-host/protocol/generated/messages.ts', 'src/vendor/protocol/messages.ts'],
  ['sixeyes_description/export/js/chain.ts', 'src/vendor/kinematics/chain.ts'],
  ['sixeyes_description/export/js/kinematics.ts', 'src/vendor/kinematics/kinematics.ts'],
  ['sixeyes_description/export/js/fk_vectors.json', 'src/vendor/kinematics/fk_vectors.json'],
]

let stale = 0
for (const [from, to] of FILES) {
  const src = join(parent, from)
  const dst = join(root, to)
  if (!existsSync(src)) {
    console.error(`Missing ${from}: put sixeyes-host and sixeyes_description next to this repo.`)
    process.exit(2)
  }
  const same = existsSync(dst) && readFileSync(src, 'utf8').replace(/\r\n/g, '\n') === readFileSync(dst, 'utf8').replace(/\r\n/g, '\n')
  if (same) continue
  stale++
  if (check) console.error(`Out of date: ${to}`)
  else {
    mkdirSync(dirname(dst), { recursive: true })
    copyFileSync(src, dst)
    console.log(`Copied ${from} -> ${to}`)
  }
}
if (check && stale) process.exit(1)
console.log(stale && !check ? 'Done.' : 'Up to date.')
