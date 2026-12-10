/**
 * Self-healing locators for mobile — the WebdriverIO half. `UICommands` calls {@link healElement}
 * when an action or read can't find its element; waits, assertions and state checks never heal.
 * Configure once per repo with `configureSelfHealing` (re-exported here from
 * `@igs/mobile-core/healing`); until then healing is off.
 */
export {
  buildHealedSelector,
  HEAL_SUGGESTION_TAG,
  HEAL_VERIFY_TIMEOUT_MS,
  healElement,
  isMissingElementError,
  SELF_HEALED_TAG,
  verifyHealedSelector,
} from "./heal";
export { collectHealingEvidence, MAX_HEAL_CANDIDATES, rankCandidates } from "./evidence";
export { MAX_TEXT_LENGTH, parsePageSource, toCandidate } from "./pageSource";
export type { SourceNode } from "./pageSource";
// Named, not `export *`: with code splitting, esbuild drops a star re-export of an external.
export {
  configureSelfHealing,
  effectiveHealingMode,
  getSelfHealingSettings,
  resetSelfHealing,
} from "@igs/mobile-core/healing";
export type { HealerBackend, SelfHealingMode, SelfHealingSettings } from "@igs/mobile-core/healing";
