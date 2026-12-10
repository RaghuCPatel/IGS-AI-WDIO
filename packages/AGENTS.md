# packages/ — rules for the shared framework

`packages/` holds the shared mobile framework as npm workspaces: `core` (`@igs/mobile-core`),
`wdio` (`@igs/mobile-wdio`), `tooling` (`@igs/mobile-tooling`) and `process-kit`
(`@igs/mobile-kit`). The test project at the repo root uses them through `node_modules/@igs/`.
These rules add to the root [`AGENTS.md`](../AGENTS.md); they do not replace it.

## What belongs here

1. **Shared, not app-specific.** Code, config or process content belongs here when it is not
   tied to one app. One-app code stays under `apps/<App>/`, `config/` or `utilities/`.
2. **App-neutral content only.** No app names, bundle IDs, story IDs, environment URLs, users or
   catalogs in package code, skills or kit docs. App-specific values arrive through
   `framework.config.json`, the app config, the env, or `kb/`.
   (`packages/process-kit/test/render-examples.test.mjs` checks the kit renders.)
3. **Runner-neutral goes in `core`.** Anything importing `@wdio/*` or Appium goes in `wdio`;
   `core` must not import any test runner.

## Compatibility

4. **Keep public APIs.** Removing or renaming a public export is a **major** version (a **minor**
   one while the packages are 0.x).
5. **New rules are forward-only.** A new process/audit rule must not turn existing,
   previously-passing code red. Ship it as WARN or scoped to changed files first.
6. **Layout is configurable, never assumed.** The utilities folder, the spec folder, the
   master-prompt file name, the live-run command — all come from `framework.config.json`
   (schema: `process-kit/framework.config.schema.json`).
7. **Module output.** `core` and `tooling` ship CJS **and** ESM; `wdio` is ESM only, because
   `@wdio/globals` is ESM only.

## Process

8. **Check every change against the test project**, not just the package:
   `npm run build:packages && npm run typecheck:packages && npm run test:packages`, then
   `npx tsc --noEmit` and `npm run lint` at the root. After a kit change run `npx sync-kit` and
   commit the re-rendered files (`npx sync-kit --check` must be clean).
9. **Version + changelog.** Bump the package's version and add a [`CHANGELOG.md`](../CHANGELOG.md)
   entry; keep the root `package.json` pins in step.
10. **Hosted settings.** Any change to a workflow, a secret, a registry or a hosted link updates
    [`GITHUB-SETUP.md`](../GITHUB-SETUP.md) in the same change.
