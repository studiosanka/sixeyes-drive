# Website integration files

Ready-to-copy files for putting this controller on the Studio Sanka website at `/drive/app/`. Tested in a throwaway copy of the site; not applied to the real one.

| File | Copy to (in the website repo) |
|---|---|
| `sync-drive.mjs` | `scripts/sync-drive.mjs` |
| `drive.astro` | `src/pages/drive.astro` |
| `drive.json` | `src/data/drive.json` |

Then change the website's `build` script to `node scripts/sync-sixeyes.mjs --soft && node scripts/sync-drive.mjs --soft && astro build`, run `node scripts/sync-drive.mjs` once, and commit `public/drive/app/` and `src/data/drive.json`.

Full instructions, what was tested, and open questions: `HANDOVER_WEBSITE_DRIVE.md` (in the SixEyes organisation folder, next to the repos) and [../docs/appendix/appendix-website.md](../docs/appendix/appendix-website.md).

Publish a build for the website to download: `git tag v0.1.0 && git push origin v0.1.0` (see `.github/workflows/release.yml`).
