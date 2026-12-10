import { browser } from "@wdio/globals";

/** The two mobile platforms a session can run on. */
export type Platform = "android" | "ios";

/**
 * Returns the platform of the currently running session.
 * Page objects call this in their constructor to pick the right locators.
 *
 * Usage in a page object constructor:
 *   const platform = getPlatform();
 *   this.someLocator = LOCATORS[platform].someLocator;
 */
export function getPlatform(): Platform {
  const caps = browser.capabilities as Record<string, unknown>;
  const name = (caps.platformName as string | undefined) ?? "";
  return name.toLowerCase() === "ios" ? "ios" : "android";
}

/**
 * True when the session is a desktop browser (a web app run, no Appium). `getPlatform()` is for
 * device sessions only: in a desktop browser it reads "android", so web code checks this first.
 */
export function isWebSession(): boolean {
  return !browser.isMobile;
}
