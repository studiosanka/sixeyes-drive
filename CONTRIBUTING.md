# Contributing

This repository is maintained by Studio Sanka members. We are not accepting pull requests or outside contributions at this time.

Found a bug, or have a question or idea? Please open an issue: https://github.com/studiosanka/sixeyes-drive/issues. We read everything, though we cannot promise a reply to every message.

Licence: Apache-2.0 (see `LICENSE`).

## For maintainers

- Never edit `src/vendor/`. Change `sixeyes-host` or `sixeyes_description`, then run `pnpm sync`.
- Before committing: `pnpm typecheck && pnpm test && pnpm build`.
- Keep the README to one screen and technical detail in `docs/appendix/`. Messages shown to users are short, plain words, with a "what to try" hint.
