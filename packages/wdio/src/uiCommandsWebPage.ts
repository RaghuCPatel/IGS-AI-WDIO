/**
 * The page commands for a desktop browser session (most also work in a web view). `UICommands`
 * inherits them; page objects call them as `UICommands.generic*()`.
 */
import * as fs from "node:fs";
import * as path from "node:path";

import { waitTimeout } from "@igs/mobile-core/timeouts";
import { browser } from "@wdio/globals";

import { UICommandsActions } from "./uiCommandsActions";
import {
  describeElement,
  toElement,
  onElement,
  commandStep,
  type UIElement,
} from "./uiCommandsSupport";

/** What `genericSwitchToWindow` waits for: a window whose title or URL matches. */
export type WindowMatch = {
  title?: string | RegExp;
  url?: string | RegExp;
  /** How long to wait for the window to open, in ms (default: the `standard` wait tier, 10 s). */
  timeout?: number;
};

/** Whether `value` matches `want` (exact string, or RegExp). */
const matchesText = (value: string, want: string | RegExp): boolean =>
  typeof want === "string" ? value === want : want.test(value);

export class UICommandsWebPage extends UICommandsActions {
  // ── Web pages (desktop browser; most also work in a web view) ──────────────────────────────

  /**
   * Open a URL. A path (`/login`) is resolved against the config's `baseUrl`; a full URL is opened
   * as it is. Waits only for the page load the browser reports: wait for the page's first element
   * after it (§8.0).
   */
  static async genericOpenUrl(url: string, description?: string): Promise<void> {
    await commandStep(
      "Open URL",
      undefined,
      description,
      async () => {
        await browser.url(url);
      },
      { input: url },
    );
  }

  /** Reload the current page. */
  static async genericRefresh(description?: string): Promise<void> {
    await commandStep("Refresh", undefined, description, async () => {
      await browser.refresh();
    });
  }

  /** The current page's URL. */
  static async genericGetUrl(description?: string): Promise<string> {
    return commandStep("Get URL", undefined, description, async () => browser.getUrl(), {
      output: true,
    });
  }

  /** The current page's title. */
  static async genericGetTitle(description?: string): Promise<string> {
    return commandStep("Get Title", undefined, description, async () => browser.getTitle(), {
      output: true,
    });
  }

  /** An element's attribute (`href`, `aria-expanded`, …); `null` when the element has none. */
  static async genericGetAttribute(
    el: UIElement,
    name: string,
    description?: string,
  ): Promise<string | null> {
    return commandStep(
      "Get Attribute",
      describeElement(el),
      description,
      async () =>
        onElement("Get Attribute", el, description, (element) => element.getAttribute(name)),
      { input: name, output: true },
    );
  }

  /** Select the `<select>` option whose visible text is `text`. */
  static async genericSelectByVisibleText(
    el: UIElement,
    text: string,
    description?: string,
  ): Promise<void> {
    await commandStep(
      "Select By Visible Text",
      describeElement(el),
      description,
      async () => {
        await onElement("Select By Visible Text", el, description, (element) =>
          element.selectByVisibleText(text),
        );
      },
      { input: text },
    );
  }

  /**
   * Put a local file into a file `<input>` (the path is resolved from the working directory).
   * Throws when the file does not exist, before the browser is touched.
   */
  static async genericUploadFile(
    el: UIElement,
    filePath: string,
    description?: string,
  ): Promise<void> {
    const absolute = path.resolve(filePath);
    await commandStep(
      "Upload File",
      describeElement(el),
      description,
      async () => {
        if (!fs.existsSync(absolute)) throw new Error(`genericUploadFile: no file at ${absolute}`);
        await onElement("Upload File", el, description, (element) => element.setValue(absolute));
      },
      { input: path.basename(absolute) },
    );
  }

  /** Drag an element and drop it on another. */
  static async genericDragAndDrop(
    source: UIElement,
    target: UIElement,
    description?: string,
  ): Promise<void> {
    await commandStep(
      "Drag And Drop",
      describeElement(source),
      description,
      async () => {
        const to = await toElement(target);
        await onElement("Drag And Drop", source, description, (element) => element.dragAndDrop(to));
      },
      { input: describeElement(target) },
    );
  }

  /**
   * Switch to the browser window / tab whose title or URL matches (exact string or RegExp),
   * waiting up to `match.timeout` (default: the `standard` wait tier, 10 s) for it to open. Throws when none matches.
   */
  static async genericSwitchToWindow(match: WindowMatch, description?: string): Promise<void> {
    const { title, url, timeout = waitTimeout("standard") } = match;
    if (title === undefined && url === undefined) {
      throw new Error("genericSwitchToWindow: give a title or a url to match");
    }
    const target = [title && `title ${String(title)}`, url && `url ${String(url)}`]
      .filter(Boolean)
      .join(", ");
    await commandStep(
      "Switch To Window",
      target,
      description,
      async () => {
        const fits = async (): Promise<boolean> =>
          (title === undefined || matchesText(await browser.getTitle(), title)) &&
          (url === undefined || matchesText(await browser.getUrl(), url));
        await browser.waitUntil(
          async () => {
            for (const handle of await browser.getWindowHandles()) {
              await browser.switchToWindow(handle);
              if (await fits()) return true;
            }
            return false;
          },
          { timeout, timeoutMsg: `No window matching ${target} within ${timeout}ms` },
        );
      },
      // The target is a title / URL match, not an element's selector.
      { locator: false },
    );
  }

  /** Switch into an `<iframe>` (the element that holds it). */
  static async genericSwitchToFrame(frame: UIElement, description?: string): Promise<void> {
    await commandStep("Switch To Frame", describeElement(frame), description, async () => {
      await browser.switchFrame(await toElement(frame));
    });
  }

  /** Leave every frame: back to the page's top-level document. */
  static async genericSwitchToMainDocument(description?: string): Promise<void> {
    await commandStep("Switch To Main Document", undefined, description, async () => {
      await browser.switchFrame(null);
    });
  }
}
