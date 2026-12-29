/**
 * Claude Code session import — feeds agent sessions into the usage log.
 *
 * Claude Code saves every session as a JSON Lines transcript under
 * `<config dir>/projects/<project slug>/<session id>.jsonl` (subagents under
 * `<session id>/subagents/*.jsonl`). Each assistant message carries the API's exact token usage.
 * This module reads those transcripts, works out which skill each message belongs to, and writes
 * one usage record per (session, skill, model, git branch) through the normal recorder — so the
 * existing summary, CLI and dashboard show cost by skill, by model, by run and by branch.
 *
 * - **Skill attribution.** A session is split where a known skill starts: a `/skill-name` command
 *   or a `Skill` tool call. Messages before the first skill go under {@link NO_SKILL}. A skill run
 *   lasts until the next skill starts — Claude Code records no end. Subagent messages go to the
 *   skill that was running when they were sent. Only names in `skillNames` count, so built-in
 *   commands (`/model`, `/clear`) and other tools' skills never start a run.
 * - **Exact numbers only.** Tokens come from the transcript's `usage`; nothing is estimated. A
 *   message repeated across lines (one line per content block) is counted once, by message id,
 *   with the largest value seen for each field. Fast mode or a non-standard service tier is
 *   recorded under its own model key (`<model>:fast`), so it is never priced at standard rates.
 * - **Idempotent, with the log as the only record.** Every record lists the messages it sums in
 *   `sources`, each with its running token totals. A re-run reads those back and imports only
 *   what is new: a new message, or the growth of one imported while still being written. Each
 *   line is self-contained, so a crash part-way through leaves nothing to reconcile, and deleting
 *   the log re-imports everything. A lock file stops two imports running at once.
 *
 * - **Who and how long.** Every record carries `user` — `--user`, else the repo's
 *   `git config user.email`, else the OS user name — since a transcript lives in that person's own
 *   Claude Code folder. `active_ms` is worked out over the whole session's timeline, continuing from
 *   the session's last message already in the log: each gap between two consecutive messages, if
 *   it is at most {@link ACTIVE_GAP_MS}, is credited once, to the record holding the later message
 *   (so models working at the same time, or a later import, never count a gap twice or lose it).
 *   Both are estimates of who and how long, not exact.
 *
 * Not covered: background calls Claude Code makes outside the transcript (e.g. session titles),
 * server-side tool fees (web search), and other agents (Copilot has no per-session token data).
 *
 * The code lives in ./claudeCode/ (CW-020: files under 500 lines): model (constants and types),
 * locate (transcript folders, skills), session (messages, skills, active time) and import. This
 * entry keeps every name it exported before.
 *
 * @module @igs/mobile-usage
 */
export * from "./claudeCode/model";
export * from "./claudeCode/locate";
export * from "./claudeCode/session";
export * from "./claudeCode/import";
