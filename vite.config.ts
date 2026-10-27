import { defineConfig } from 'vite'

// The page is served at /drive/app/ on the Studio Sanka website (see docs/appendix/appendix-website.md).
// `base: './'` would also work, but an explicit path makes asset URLs obvious.
export default defineConfig({
  base: '/drive/app/',
  build: { target: 'es2022', sourcemap: false },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
})
