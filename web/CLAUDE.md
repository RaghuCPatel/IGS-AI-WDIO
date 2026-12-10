# CLAUDE.md — thin shim (web project)

**This is a pointer, not a source of truth.** The binding rules for the web project live in
[`AGENTS.md`](AGENTS.md) (rendered from the kit with `platform: "web"`), and its commands and
values in [`tech-stack.md`](tech-stack.md). **For work under `web/` they replace the mobile
project's `AGENTS.md` at the repo root**, which Claude Code also loads from the parent folder:
where the two differ, this folder's files win. The shared framework follows
[`../packages/AGENTS.md`](../packages/AGENTS.md).

@AGENTS.md

## Start every session here

1. **Read the repo's [`../STATUS.md`](../STATUS.md) first** — what is done, what is next, the
   open decisions (the web project has its own section there).
2. **Run every command from `web/`** (`tech-stack.md` §2); the root `npm run web:*` scripts do the
   same from the repo root.
3. **A change under `../packages/`** follows `../packages/AGENTS.md`: check it against both test
   projects, and run `npx sync-kit` in both the repo root and `web/` after a kit change.
