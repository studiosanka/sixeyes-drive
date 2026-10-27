# Appendix: putting the controller on the Studio Sanka website

The ready-to-copy files and a tested step-by-step are in [`website-integration/`](../../website-integration/) and in `HANDOVER_WEBSITE_DRIVE.md` (in the SixEyes organisation folder). Nothing has been applied to the website itself.

## Shape

- The controller is built to static files and served at **`/drive/app/`** (the Vite `base` in `vite.config.ts` is set for this; do not change it without changing the website).
- The website has a normal Astro page at **`/drive`**: a friendly intro, which phones work, and a button to `/drive/app/`.
- At deploy time the website copies a build of this repo into `public/drive/app/` (`sync-drive.mjs`), the same way it copies the SixEyes guides. The copy is committed, so the site builds offline.

## Publishing a build

`git tag v0.1.0 && git push origin v0.1.0`. The release workflow runs the tests, builds, and attaches `sixeyes-drive-dist.tar.gz` to a GitHub release. The website downloads that file.

## Rules that keep it working

- Keep the output path-compatible: asset URLs must start with `/drive/app/`. The sync script refuses a build that does not.
- No backend and no third-party requests, matching the website's no-tracking stance.
- Pin a release tag on Vercel (`DRIVE_TAG`) if you want deploys that do not change by themselves.
