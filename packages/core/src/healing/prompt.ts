/**
 * The healer prompt, the reply schema, and reply parsing/validation — shared by every backend.
 *
 * @module @igs/mobile-core/healing
 */
import {
  HEAL_STRATEGIES,
  type HealerRequest,
  type HealingEvidence,
  type HealPlatform,
  type HealResult,
  type HealStrategy,
} from "./types";

/** System prompt sent with every heal request. */
export const HEAL_SYSTEM_PROMPT = `You repair broken WebdriverIO / Appium locators in an automated test suite for a native mobile app.

You receive a sanitized snapshot of the screen where a locator just failed: the platform
("android" or "ios"), where the app is, the test step's description, the selector that failed, and a
bounded list of candidate elements read from the screen's page source. Candidates carry only
structural attributes, short visible text and a bounding box. Text a person typed is never included.

Propose exactly one replacement locator for the element the step was trying to use.

Strategies (each maps to one WebdriverIO selector):
- accessibilityId: value is the candidate's accessibilityId (Android content-desc, iOS name); the
  selector is ~value. Works on both platforms.
- resourceId: Android only. value is the candidate's resourceId.
- text: value is the candidate's exact visible text.
- predicate: iOS only. value is a full NSPredicate string, e.g. label == "Save" AND type == "XCUIElementTypeButton".
- classChain: iOS only. value is a class chain, e.g. **/XCUIElementTypeButton[\`label == "Save"\`].
- uiSelector: Android only. value is a UiSelector expression, e.g. new UiSelector().className("android.widget.Button").text("Save").
- xpath: value is an XPath. Last resort: prefer one that uses an attribute or the text over a
  position, and use a position (an index) only when nothing else tells the elements apart.
Prefer, in order: accessibilityId, resourceId (Android), text, predicate / classChain / uiSelector, xpath.

Use only values present in the candidate list; never invent an id, attribute or text. Use only the
strategies that fit the platform. If no candidate plausibly matches the step, reply with strategy
"xpath", an empty value, and say why in reasoning.`;

/** JSON schema of the reply (structured outputs where the backend supports it). */
export const HEAL_RESULT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    strategy: { type: "string", enum: [...HEAL_STRATEGIES] },
    value: { type: "string" },
    reasoning: { type: "string" },
  },
  required: ["strategy", "value", "reasoning"],
  additionalProperties: false,
};

/** Builds the request a backend sends for this evidence. */
export function buildHealRequest(evidence: HealingEvidence): HealerRequest {
  return {
    system: HEAL_SYSTEM_PROMPT,
    user: JSON.stringify(evidence),
    schema: HEAL_RESULT_SCHEMA,
  };
}

/**
 * Parses and validates a backend's reply. Accepts bare JSON, a fenced block, or JSON surrounded
 * by prose (a backend without structured outputs may add them). Throws on anything invalid.
 */
export function parseHealReply(text: string): HealResult {
  const raw = extractJson(text);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("healer reply is not a JSON object");
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.value !== "string") throw new Error('healer reply has no string "value"');
  if (typeof r.strategy !== "string" || !HEAL_STRATEGIES.includes(r.strategy as HealStrategy)) {
    throw new Error(
      `healer reply has an unknown strategy "${String(r.strategy)}" — expected one of ${HEAL_STRATEGIES.join(", ")}`,
    );
  }
  return {
    strategy: r.strategy as HealStrategy,
    value: r.value.trim(),
    reasoning: typeof r.reasoning === "string" ? r.reasoning : "",
  };
}

/** True when the healer said no candidate matches (empty value). */
export function isNoCandidate(result: HealResult): boolean {
  return result.value === "";
}

/** The platforms a strategy works on. */
const STRATEGY_PLATFORMS: Record<HealStrategy, readonly HealPlatform[]> = {
  accessibilityId: ["android", "ios"],
  resourceId: ["android"],
  text: ["android", "ios"],
  predicate: ["ios"],
  classChain: ["ios"],
  uiSelector: ["android"],
  xpath: ["android", "ios"],
};

/**
 * True when the proposal fits the platform and uses a value that actually appears in the
 * evidence. The value is checked for `accessibilityId`, `resourceId` and `text`; a predicate, class
 * chain, UiSelector or XPath can't be matched against attributes, so the runner layer's "exactly
 * one displayed element" check is the final gate for all strategies.
 */
export function isGrounded(result: HealResult, evidence: HealingEvidence): boolean {
  if (!STRATEGY_PLATFORMS[result.strategy].includes(evidence.platform)) return false;
  const v = result.value;
  const c = evidence.candidates;
  switch (result.strategy) {
    case "accessibilityId":
      return c.some((x) => x.accessibilityId === v);
    case "resourceId":
      return c.some((x) => x.resourceId === v);
    case "text":
      return c.some((x) => x.text === v);
    case "predicate":
    case "classChain":
    case "uiSelector":
    case "xpath":
      return true;
  }
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fence = /```(?:json)?\s*\n([\s\S]*?)\n```/.exec(trimmed);
    if (fence?.[1]) {
      try {
        return JSON.parse(fence[1]);
      } catch {
        // fall through to the brace scan
      }
    }
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        // fall through to the error below
      }
    }
    throw new Error(`could not read JSON from the healer reply: ${trimmed.slice(0, 200)}`);
  }
}
