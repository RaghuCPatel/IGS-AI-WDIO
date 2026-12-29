/**
 * Self-healing locators for mobile — the WebdriverIO half (decision A13). Importing this entry
 * registers {@link healElement} as the `UICommands` element recovery (`setElementRecovery`, IGS
 * review CW-032): an action or read that can't find its element gets a heal attempt; waits,
 * assertions and state checks never heal. Configure once per repo with `configureSelfHealing`
 * (re-exported here); until then healing is off.
 * Imported as `@igs/mobile-healing/wdio`, e.g. from the repo's WebdriverIO config.
 */
import { setElementRecovery } from "@igs/mobile-wdio";

import { healElement } from "./heal";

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
// Named, not `export *`: esbuild drops a star re-export of an external (this package's own main entry).
export {
  configureSelfHealing,
  effectiveHealingMode,
  getSelfHealingSettings,
  resetSelfHealing,
} from "@igs/mobile-healing";
export type { HealerBackend, SelfHealingMode, SelfHealingSettings } from "@igs/mobile-healing";

/** Registers {@link healElement} as the `UICommands` element recovery (idempotent). */
export function registerSelfHealing(): void {
  setElementRecovery(healElement);
}

registerSelfHealing();
