/**
 * Self-healing locators for mobile — the runner-neutral half: settings and the CI guard, evidence
 * sanitizing, the prompt and reply validation, the proposal cache, the heal log, and usage
 * tracking of every AI call. The runner layer (the wdio package) reads the screen and verifies
 * proposals. AI backends live on their own subpaths (e.g.
 * `@igs/mobile-core/healing/anthropic`) so this entry point loads no AI SDK.
 *
 * @module @igs/mobile-core/healing
 */
export * from "./types";
export * from "./prompt";
export * from "./sanitize";
export * from "./settings";
export * from "./store";
export * from "./propose";
