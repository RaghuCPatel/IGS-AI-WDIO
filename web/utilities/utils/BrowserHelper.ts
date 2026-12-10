import { browser } from "@wdio/globals";

import { UICommands } from "../web/uiCommands";

/**
 * Starts each test from a known browser state (master prompt §11): a fresh browser session — no
 * cookies, local or session storage, or extra tabs carried over from the previous test — then the
 * app's start page (`path`, resolved against the config's base URL). Call it in `beforeEach`,
 * before signing in.
 * @author IGS QA
 * @created 2026-12-08
 * @param path - The page to open after the reset (default "/", the base URL itself)
 */
export async function resetBrowserState(path = "/"): Promise<void> {
  await browser.reloadSession();
  await UICommands.genericOpenUrl(path, "Open the app's start page");
}
