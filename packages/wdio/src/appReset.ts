import { execSync } from "node:child_process";

import { log } from "@igs/mobile-core/log";
import { waitTimeout } from "@igs/mobile-core/timeouts";
import { browser } from "@wdio/globals";

import { getPlatform } from "./platform";

type AppiumBrowser = {
  terminateApp(bundleId: string): Promise<void>;
  activateApp(bundleId: string): Promise<void>;
  queryAppState(appId?: string, bundleId?: string): Promise<number>;
} & WebdriverIO.Browser;

/** Appium's app states (`queryAppState`). */
export const APP_STATE = {
  NOT_INSTALLED: 0,
  NOT_RUNNING: 1,
  BACKGROUND_SUSPENDED: 2,
  BACKGROUND: 3,
  FOREGROUND: 4,
} as const;

/** How often the app state is read while waiting: a cheap call, so the wait ends soon after the state. */
const RESET_POLL_MS = 250;

/** Where the session runs, for local iOS which build to reinstall, and when the app is ready. */
export type ResetAppOptions = {
  /** Cloud device farm (e.g. BrowserStack) instead of a local device. Default: false. */
  cloud?: boolean;
  /** Local iOS only: path of the .ipa reinstalled after the uninstall. Required there. */
  iosAppPath?: string;
  /**
   * The app's own "ready" signal, awaited after it is in the foreground: e.g. wait for the
   * sign-in screen's first field. It should wait (bounded) and throw when the app never gets there.
   */
  ready?: () => Promise<unknown>;
  /** Maximum time for each reset step in milliseconds (default: the `long` wait tier, 30 s; uninstall / install / launch on a slow device). */
  stepTimeoutMs?: number;
};

/**
 * Waits until the app's state satisfies `accept`, reading it every {@link RESET_POLL_MS}. A driver
 * that cannot report the state (the command is missing or refused) skips the wait: the caller's
 * next wait on the app's screen still holds the test back.
 */
async function waitForAppState(
  bundleId: string,
  accept: (state: number) => boolean,
  what: string,
  timeout: number,
): Promise<void> {
  const app = browser as AppiumBrowser;
  try {
    await app.queryAppState(bundleId, bundleId);
  } catch (error) {
    log.debug(
      `resetApp: the app state cannot be read (${(error as Error).message}); not waiting ${what}`,
    );
    return;
  }
  await browser.waitUntil(async () => accept(await app.queryAppState(bundleId, bundleId)), {
    timeout,
    interval: RESET_POLL_MS,
    timeoutMsg: `resetApp: ${bundleId} was not ${what} after ${timeout} ms`,
  });
}

/**
 * Platform-aware app reset: leaves the app freshly installed or with its data cleared, then
 * launched and in the foreground (and, with `ready`, ready to use).
 *
 * Android (local and cloud) : `mobile: clearApp` + `activateApp`
 * iOS local                 : `mobile: removeApp` + reinstall via `ideviceinstaller` + `mobile: launchApp`
 * iOS cloud                 : `terminateApp` + `activateApp` (no `ideviceinstaller` on a farm)
 *
 * Every step waits for the app state it needs (Appium's `queryAppState`: not running, not
 * installed, installed, in the foreground), never a fixed time (IGS review AR165-016: the five
 * fixed pauses cost 4–8 s per test). Each wait is bounded by `stepTimeoutMs` and ends as soon as
 * the state is reached.
 *
 * @param bundleId - iOS bundle ID or Android package of the app under test
 * @param options - cloud or local, the local iOS build, the app's ready signal, the step timeout
 */
export async function resetApp(bundleId: string, options: ResetAppOptions = {}): Promise<void> {
  const { cloud = false, iosAppPath, ready, stepTimeoutMs = waitTimeout("long") } = options;
  const caps = browser.capabilities as Record<string, unknown>;
  const app = browser as AppiumBrowser;

  if (getPlatform() === "ios") {
    if (cloud) {
      let stopped = true;
      try {
        await app.terminateApp(bundleId);
      } catch {
        stopped = false; // the app was not running
      }
      if (stopped) {
        await waitForAppState(
          bundleId,
          (s) => s <= APP_STATE.NOT_RUNNING,
          "stopped",
          stepTimeoutMs,
        );
      }
      await app.activateApp(bundleId);
    } else {
      if (!iosAppPath) {
        throw new Error(
          "resetApp: iosAppPath is required to reinstall the app on a local iOS device.",
        );
      }
      const udid = (caps.udid as string) || (caps["appium:udid"] as string) || "";

      await browser.execute("mobile: removeApp", { bundleId });
      await waitForAppState(
        bundleId,
        (s) => s === APP_STATE.NOT_INSTALLED,
        "uninstalled",
        stepTimeoutMs,
      );

      const udidFlag = udid ? `-u ${udid} ` : "";
      execSync(`ideviceinstaller ${udidFlag}-i "${iosAppPath}"`, { stdio: "pipe" });
      await waitForAppState(
        bundleId,
        (s) => s !== APP_STATE.NOT_INSTALLED,
        "installed",
        stepTimeoutMs,
      );

      await browser.execute("mobile: launchApp", { bundleId });
    }
  } else {
    // Use activateApp, not the `mobile:` launch variants, which BrowserStack blocks.
    await browser.execute("mobile: clearApp", { appId: bundleId });
    await waitForAppState(bundleId, (s) => s <= APP_STATE.NOT_RUNNING, "stopped", stepTimeoutMs);
    await app.activateApp(bundleId);
  }
  await waitForAppState(
    bundleId,
    (s) => s === APP_STATE.FOREGROUND,
    "in the foreground",
    stepTimeoutMs,
  );
  if (ready) await ready();
}
