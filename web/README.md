# IGS Web Test Automation (WebdriverIO)

The web project of this repo: automated tests for a web app in a desktop browser (Chrome, Edge or
Firefox), on the same framework, skills and process as the mobile project at the repo root. Only
the runner config, the locator style and a few commands differ; the master prompt
(`WebdriverIO_Automation_Master_Prompt.md`, rendered for `platform: "web"`) is the standard.

## Set up

1. At the repo root: `npm ci` (one install for both projects; builds `packages/`).
2. Here: copy `.env.example` to `.env` and fill in `QA_BASE_URL` and the test account.
3. Open this folder (`web/`) in VS Code, or start Claude Code here, so `CLAUDE.md`, `AGENTS.md`
   and the skills of this folder apply.

## Running tests (from `web/`)

```bash
npx wdio run ./config/wdio.conf.ts                                   # every spec, headed Chrome
HEADLESS=true npx wdio run ./config/wdio.conf.ts                     # headless
BROWSER=chrome,firefox npx wdio run ./config/wdio.conf.ts            # each spec in both
TC_GREP="[SAMPLEWEB-1-TC01]" npx wdio run ./config/wdio.conf.ts --spec apps/SampleWebApp/test/specs/signIn/signin.spec.ts
npx igs-analyze-run --app SampleWebApp                               # run digest
```

PowerShell: `$env:HEADLESS="true"; npx wdio run ./config/wdio.conf.ts`. From the repo root the
same runs are `npm run web:test`, `web:test:headless`, `web:test:zephyr`.

## Gates (from `web/`)

`npx tsc --noEmit` · `npx eslint .` · `bash audit/scripts/automation-review.sh changed` ·
`npx igs-impact-map --app . --check-conventions` · `npx sync-kit --check`. The repo's pre-commit
hook runs this project's lint and audit gate for staged `web/` files.

## Layout

`apps/<App>/` (page objects, business functions, data, specs, `manifest.yaml`, test artifacts),
`utilities/` (catalog and resolver, shims over `@igs/mobile-wdio`, `BrowserHelper`), `config/`
(`wdio.conf.ts`). Commands, values and open items: [`tech-stack.md`](tech-stack.md). The skills,
`AGENTS.md`, `TASK-FORMAT.md`, `templates/`, `audit/` and the master prompt are rendered by
`npx sync-kit` — change them in `../packages/process-kit/kit/`, never here.
