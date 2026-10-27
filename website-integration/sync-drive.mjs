// Copies a build of the SixEyes Drive controller into the website, so it is served at /drive/app/.
// Copy this file to the website's scripts/ folder. Same idea as sync-sixeyes.mjs: the result is COMMITTED,
// so the site still builds offline or when GitHub is unreachable.
//
//   node scripts/sync-drive.mjs                       download the latest release from GitHub
//   node scripts/sync-drive.mjs --tag v0.1.0          pin one release (repeatable deploys); or set DRIVE_TAG
//   node scripts/sync-drive.mjs --from ../sixeyes-drive   use a local checkout's dist/ (run `pnpm build` there first)
//   node scripts/sync-drive.mjs --archive file.tar.gz     use a downloaded sixeyes-drive-dist.tar.gz
//   add --soft to keep the committed copy (and exit 0) if anything fails; `pnpm build` uses this
//
// Writes:
//   public/drive/app/**        the controller (served as /drive/app/)
//   src/data/drive.json        which release it is, for the /drive intro page
//
// Optional: set GITHUB_TOKEN to avoid GitHub's low anonymous rate limit on shared build machines.
import { spawnSync } from 'node:child_process'
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = 'studiosanka/sixeyes-drive'
const ASSET = 'sixeyes-drive-dist.tar.gz'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'public/drive/app')
const dataFile = path.join(root, 'src/data/drive.json')

const args = process.argv.slice(2)
const soft = args.includes('--soft')
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const tag = opt('--tag') ?? process.env.DRIVE_TAG
const from = opt('--from')
const archive = opt('--archive')

const exists = (p) => stat(p).then(() => true, () => false)

async function github(url, accept = 'application/vnd.github+json') {
  const headers = { Accept: accept, 'User-Agent': 'studio-sanka-website' }
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const res = await fetch(url, { headers, redirect: 'follow' })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} from ${url}`)
  return res
}

/** Gets the controller's files into `dest` and returns what to record about them. */
async function fetchBuild(dest) {
  if (from) {
    const dist = path.resolve(root, from, 'dist')
    if (!(await exists(path.join(dist, 'index.html')))) throw new Error(`${dist}/index.html not found: run "pnpm build" in that repo first`)
    await cp(dist, dest, { recursive: true })
    return { tag: 'local', source: 'local checkout' }
  }
  // The archive always ends up at ../in.tar.gz (next to the staging folder), so tar only ever sees relative paths.
  // GNU tar (for example in Git Bash on Windows) reads "C:" in a path as a remote host and mangles backslashes.
  const staged = path.join(dest, '..', 'in.tar.gz')
  let info
  if (archive) {
    await copyFile(path.resolve(root, archive), staged)
    info = { tag: 'file', source: path.basename(archive) }
  } else {
    const release = await (await github(`https://api.github.com/repos/${REPO}/releases/${tag ? `tags/${tag}` : 'latest'}`)).json()
    const asset = release.assets?.find((a) => a.name === ASSET)
    if (!asset) throw new Error(`release ${release.tag_name} has no ${ASSET}`)
    await writeFile(staged, Buffer.from(await (await github(asset.url, 'application/octet-stream')).arrayBuffer()))
    info = { tag: release.tag_name, source: release.html_url, published: release.published_at }
  }
  // `tar` ships with Linux, macOS and Windows 10+.
  const r = spawnSync('tar', ['-xzf', '../in.tar.gz'], { cwd: dest, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`could not unpack the archive: ${r.stderr || r.error}`)
  return info
}

async function main() {
  const work = await mkdtemp(path.join(tmpdir(), 'drive-'))
  const staged = path.join(work, 'app')
  await mkdir(staged)
  try {
    const info = await fetchBuild(staged)
    // Never replace a working copy with something that is not the controller.
    if (!(await exists(path.join(staged, 'index.html')))) throw new Error('the download has no index.html')
    const html = await readFile(path.join(staged, 'index.html'), 'utf8')
    if (!html.includes('/drive/app/')) throw new Error('the build was not made for /drive/app/ (check `base` in the controller\'s vite.config.ts)')
    await rm(outDir, { recursive: true, force: true })
    await mkdir(path.dirname(outDir), { recursive: true })
    await cp(staged, outDir, { recursive: true })
    await mkdir(path.dirname(dataFile), { recursive: true })
    await writeFile(dataFile, JSON.stringify({ ...info, syncedAt: new Date().toISOString() }, null, 2) + '\n')
    const files = (await readdir(outDir, { recursive: true })).length
    console.log(`drive: ${info.tag} copied to public/drive/app (${files} entries)`)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

main().catch((e) => {
  if (soft) {
    console.warn(`drive: sync failed (${e.message}); keeping the committed copy`)
    return
  }
  console.error(`drive: ${e.message}`)
  process.exit(1)
})
