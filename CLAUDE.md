# CLAUDE.md — thin shim

**This is a pointer, not a source of truth.** The binding rules live in [`AGENTS.md`](AGENTS.md)
(rendered from the kit) and, for the shared framework, [`packages/AGENTS.md`](packages/AGENTS.md).
Never let a rule live only here.

@AGENTS.md

**Web project.** `web/` is a second test project (web apps in a desktop browser) with its own
rules: [`web/CLAUDE.md`](web/CLAUDE.md), `web/AGENTS.md`, `web/tech-stack.md`. For work under
`web/` those replace the mobile rules above; start that session in `web/`.

## Start every session here

1. **Read [`STATUS.md`](STATUS.md) first** — what is done, what is next, the open decisions.
2. **Update `STATUS.md`** with every change so the next session can resume from it.
3. **A change under `packages/`** follows [`packages/AGENTS.md`](packages/AGENTS.md): check it
   against the test project, and run `npx sync-kit` after a kit change.
