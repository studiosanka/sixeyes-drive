# Appendix: putting the controller on the Studio Sanka website

Nothing here has been applied to the website (it is a separate project). These are the steps to do later.

## Shape

- The controller is built to static files and served at **`/drive/app/`** (the Vite `base` is set for this).
- The website has a normal Astro page at **`/drive`**: a friendly intro, which phones work, the Android and Chrome requirement, and a button to `/drive/app/`.
- The website copies a build of this repo into `public/drive/app/` at deploy time, the same way `scripts/sync-sixeyes.mjs` copies the SixEyes guides.

## Steps

1. **Publish builds.** Tag a release in this repo (for example `v0.1.0`) and attach `dist.zip` (the output of `pnpm build`, zipped). A GitHub Action in this repo can do this on every tag.
2. **Add `scripts/sync-drive.mjs` to the website.** It downloads the latest release's `dist.zip`, unzips it into `public/drive/app/`, and (like the existing sync script) keeps the committed copy if GitHub is unreachable. Call it from the website's `build` script after `sync-sixeyes.mjs`:

   ```json
   "build": "node scripts/sync-sixeyes.mjs --soft && node scripts/sync-drive.mjs --soft && astro build"
   ```

3. **Add `src/pages/drive.astro`** (the intro page) with a link to `/drive/app/`, plus a nav entry. Copy the compatibility list from `docs/tested-phones.md`.
4. **Optional:** a Vercel Deploy Hook called from a GitHub Action here on each release, so the site rebuilds by itself.
5. **Home-page demo:** link a "Try it" button to `/drive/app/`. Practice mode works on any device, so visitors can try it without an arm.

## Things to know

- The app has no backend and makes no third-party requests, matching the website's no-tracking stance.
- Vercel serves `public/` files as they are, so `/drive/app/` needs no extra config.
- The page uses system fonts and its own small stylesheet. To match the site's look more closely, copy the colour variables from the site's `global.css` into `src/styles.css`.
- If the site's domain changes nothing here changes: the base path is relative to the domain.
