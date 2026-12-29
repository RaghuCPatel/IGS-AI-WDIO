/**
 * Element recovery hook (IGS review CW-032, mirrors web-common's `locatorRecovery`): what
 * `UICommands` does when an action or a read can't find its element. With nothing registered (the
 * default), the original "not found" error is thrown, unchanged. `@igs/mobile-healing/wdio`
 * registers self-healing here when a repo imports it, so this package carries no AI code and no AI
 * SDK.
 *
 * Kept on a process-wide key, not a module variable: a process may load more than one copy of this
 * package's build — every copy must see the one handler.
 */

/**
 * Called when a step's element is missing. Returns the element to retry the step with, or null to
 * let the original error stand. It may throw; the original error then stands.
 */
export type ElementRecovery = (
  failedLocator: string,
  step: string,
) => Promise<WebdriverIO.Element | null>;

const RECOVERY_KEY = Symbol.for("@igs/mobile-wdio/elementRecovery");
const sharedState = globalThis as unknown as Record<symbol, ElementRecovery | undefined>;

/**
 * Sets (or, with undefined, clears) the element recovery. Called by the healing package; a repo
 * rarely calls it directly.
 * @param recovery - the handler, or undefined for none
 */
export function setElementRecovery(recovery: ElementRecovery | undefined): void {
  sharedState[RECOVERY_KEY] = recovery;
}

/**
 * The registered element recovery, if any.
 * @returns the handler, or undefined
 */
export function getElementRecovery(): ElementRecovery | undefined {
  return sharedState[RECOVERY_KEY];
}

/**
 * True for the error WebdriverIO raises when a locator finds nothing ("element wasn't found",
 * "no such element"). A found element that can't be used (not interactable, disabled) is not a
 * locator problem, so it is never recovered.
 * @param error - the error an action or read threw
 * @returns whether the element was missing
 */
export function isMissingElementError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /wasn't found|was not found|no such element|NoSuchElement|could not be located/i.test(
    text,
  );
}
