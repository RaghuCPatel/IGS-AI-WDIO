/**
 * File helpers shared with `@igs/web-healing` (its heal log): an append-only JSON-lines
 * writer and a cross-process file lock. Internal to the web packages; not for app repos.
 * @module @igs/web-usage/internal
 */
export { appendJsonLine } from "./jsonl";
export { withFileLock } from "./lock";
