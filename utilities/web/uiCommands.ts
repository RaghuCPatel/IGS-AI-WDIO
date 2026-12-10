import { createAnthropicHealer } from "@igs/mobile-core/healing/anthropic";
import { configureSelfHealing } from "@igs/mobile-wdio";

// Self-healing locators (decision A13): OFF by default. Turn it to "suggest" only after client /
// security approval to send a screen's page source to an outside AI for this product
// (tech-stack.md §9 #19 — open). In "suggest", when a step's element can't be found, a verified
// replacement is attached to the report and the step still fails. It needs ANTHROPIC_API_KEY;
// without one a heal just fails and the step fails with its own error. IGS_SELF_HEALING_MODE
// overrides per run (=suggest, or =heal locally — CI and the Device Farm host downgrade heal to
// suggest). Never commit mode "heal" (automation-review.sh C1.6).
configureSelfHealing({
  mode: "off",
  backend: createAnthropicHealer({ model: "claude-sonnet-5-5" }),
});
// Re-export shim: UICommands, the page-object action layer (master prompt §8), lives in the shared
// @igs/mobile-wdio package. Page objects import it from here; tests never do.
export {
  UICommands,
  captureGenericScreenshot,
  type SetValueOptions,
  type UIElement,
} from "@igs/mobile-wdio";
