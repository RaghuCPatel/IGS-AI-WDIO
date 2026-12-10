/**
 * Types for self-healing locators on mobile (WebdriverIO / Appium). Runner-neutral: the runner
 * layer (the wdio package) reads the screen's page source, builds the evidence and verifies the
 * proposal against the live screen.
 *
 * @module @igs/mobile-core/healing
 */

/**
 * What happens when a locator fails.
 * - `off` — nothing; the original failure is thrown (the default).
 * - `suggest` — ask for a replacement, record it as evidence, and still fail the test.
 * - `heal` — use a verified replacement for this one call and continue, flagged as healed.
 *   Local runs only: in CI it is downgraded to `suggest` (see {@link effectiveHealingMode}).
 */
export type SelfHealingMode = "off" | "suggest" | "heal";

/**
 * The locator strategies a proposal may use. Each maps to one WebdriverIO selector (master prompt
 * §6.3): an accessibility id, an Android resource id or UiSelector, an iOS predicate or class
 * chain, a visible-text match, or an XPath.
 */
export const HEAL_STRATEGIES = [
  "accessibilityId",
  "resourceId",
  "text",
  "predicate",
  "classChain",
  "uiSelector",
  "xpath",
] as const;

/** One of {@link HEAL_STRATEGIES}. */
export type HealStrategy = (typeof HEAL_STRATEGIES)[number];

/** The platform of the session whose screen is being healed. */
export type HealPlatform = "android" | "ios";

/**
 * A structural-only snapshot of one element on the screen — no typed values (an Android
 * `EditText`'s `text` and an iOS field's `value` are never collected), no storage.
 */
export interface HealingCandidateElement {
  /** The Android class (`android.widget.Button`) or iOS type (`XCUIElementTypeButton`). */
  type: string;
  /** Android `resource-id`. */
  resourceId?: string;
  /** Android `content-desc` / iOS `name`: what `~id` matches. */
  accessibilityId?: string;
  /** Visible text (Android `text`, iOS `label`), truncated. */
  text?: string;
  /** Android `hint` / iOS placeholder. */
  hint?: string;
  clickable?: boolean;
  enabled?: boolean;
  checked?: boolean;
  /** The type of the parent element, for structural reasoning. */
  parent?: string;
  /** Screen bounding box in pixels, for positional reasoning. */
  box?: { x: number; y: number; width: number; height: number };
}

/** What is sent to the healer. Built by the runner layer, sanitized by {@link sanitizeEvidence}. */
export interface HealingEvidence {
  platform: HealPlatform;
  /** Where the app is: the Android package and activity, or the iOS bundle id and nav-bar title. */
  screen: string;
  /** The step's description, e.g. "Click - Save button". */
  failedDescription: string;
  /** The selector that failed, as WebdriverIO prints it. */
  failedLocator: string;
  candidates: HealingCandidateElement[];
}

/** A proposed replacement locator, before it has been verified against the screen. */
export interface HealResult {
  strategy: HealStrategy;
  /**
   * The strategy's value: the accessibility id, the resource id, the exact visible text, an iOS
   * predicate or class chain, a UiSelector expression, or an XPath.
   */
  value: string;
  reasoning: string;
}

/** Token counts reported by a backend. */
export interface HealerUsage {
  input_units: number;
  output_units: number;
}

/** What a backend receives: a system prompt, the evidence as text, and the reply's JSON schema. */
export interface HealerRequest {
  system: string;
  user: string;
  schema: Record<string, unknown>;
}

/** A backend's raw reply. Parsing and validation are shared, not per backend. */
export interface HealerReply {
  text: string;
  usage: HealerUsage | null;
}

/**
 * An AI backend. Implementations: `createAnthropicHealer`
 * (`@igs/mobile-core/healing/anthropic`); a Bedrock backend is planned for the move to
 * AWS. Tests pass a fake.
 */
export interface HealerBackend {
  /** Short name recorded in logs, e.g. "anthropic". */
  readonly name: string;
  /** Model id — also the key into the usage tracker's rate table. */
  readonly model: string;
  complete(request: HealerRequest): Promise<HealerReply>;
}
