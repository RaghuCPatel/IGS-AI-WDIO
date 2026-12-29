/**
 * Evidence sanitizing — applied to every snapshot before it leaves the machine.
 *
 * @module @igs/mobile-healing
 */
import { maskSecrets } from "@igs/mobile-core/log";
import type { HealingCandidateElement, HealingEvidence } from "./types";

/** A function that masks sensitive text (e.g. subject or record IDs). */
export type Redactor = (text: string) => string;

const EMAIL = /[^\s@<>()"',;]+@[^\s@<>()"',;]+\.[A-Za-z]{2,}/g;
const LONG_NUMBER = /\d{4,}/g;

/**
 * The default redactor: masks secrets (a Bearer token, a JWT, a `password=…` style pair, as the
 * logger does), email addresses and runs of 4+ digits (IDs, dates, phone numbers). It cannot know
 * person or site names: a repo adds those via `configureSelfHealing({ redact })`, which runs
 * before this one.
 */
export const defaultRedactor: Redactor = (text) =>
  // Secrets first: masking the digits inside a token would stop the token from matching.
  maskSecrets(text)
    .replace(EMAIL, "[email]")
    .replace(LONG_NUMBER, (d) => "#".repeat(d.length));

const TEXT_FIELDS = [
  "resourceId",
  "accessibilityId",
  "text",
  "hint",
] as const satisfies readonly (keyof HealingCandidateElement)[];

/**
 * Returns a copy of `evidence` with every free-text field passed through `redact`: the screen, the
 * step description, the failed selector (it can embed test data) and each candidate's id, text and
 * hint. The healer is grounded against this sanitized copy, so a redacted id still matches itself.
 */
export function sanitizeEvidence(
  evidence: HealingEvidence,
  redact: Redactor = defaultRedactor,
): HealingEvidence {
  return {
    platform: evidence.platform,
    screen: redact(evidence.screen),
    failedDescription: redact(evidence.failedDescription),
    failedLocator: redact(evidence.failedLocator),
    candidates: evidence.candidates.map((c) => {
      const out: HealingCandidateElement = { ...c };
      for (const field of TEXT_FIELDS) {
        const value = out[field];
        if (typeof value === "string") out[field] = redact(value);
      }
      return out;
    }),
  };
}
