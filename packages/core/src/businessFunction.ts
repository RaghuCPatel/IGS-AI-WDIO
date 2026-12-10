/**
 * Business Function result contract — the No-False-Pass rule as a type
 * (master prompt §7.2.1; audit check C1.1).
 *
 * A Business Function returns the ACTUAL values it read from the UI (toast text, field values,
 * counts, DOM state) plus a human-readable `message`. It never returns a manufactured verdict:
 * the test decides pass/fail by asserting on the real values.
 *
 * @example
 * export type LoginOutput = BFOutput<{
 *   landingHeading: string;        // actual heading text after login
 *   validationMessage: string;     // actual validation text ("" when none)
 *   isLoginScreenVisible: boolean; // actual DOM state, read with isVisible()
 * }>;
 *
 * // ✗ does not compile — a success flag is a verdict, not a UI value:
 * export type BadOutput = BFOutput<{ success: boolean }>;
 */

/** Fields a Business Function output must never carry: they are verdicts, not UI values. */
export type BFVerdictField = "success";

/**
 * Resolves to `unknown` (no extra constraint) when `T` has no verdict field; otherwise to a
 * shape whose `success` type is an explanatory string, so the compiler error states the rule.
 */
export type NoVerdictField<T> = BFVerdictField extends keyof T
  ? {
      success: "No-False-Pass (C1.1): return the actual UI values the test asserts on, not a success flag";
    }
  : unknown;

/** Business Function output: the actual UI values `T`, plus a human-readable `message`. */
export type BFOutput<T extends object & NoVerdictField<T>> = T & {
  /** What the Business Function did, for the test report — descriptive context, never a verdict. */
  message: string;
};
