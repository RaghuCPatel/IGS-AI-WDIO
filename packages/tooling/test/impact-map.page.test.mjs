// Browser test of the impact-map page (headless Chromium) on the 180-story synthetic app: every
// tab, the story map and its side panel, search and the Impact view, the knowledge tables, a
// filter, phone width 390 px with no sideways scroll, dark mode, and zero console errors.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { after, before, test } from "node:test";

// The mobile repos do not use Playwright, so it is not a dependency here: the test loads it when
// it is installed (npm install --no-save @playwright/test, then npx playwright install chromium)
// and is skipped otherwise. The page itself is plain HTML and JavaScript.
let chromium = null;
try {
  ({ chromium } = await import("@playwright/test"));
} catch {
  // not installed: every test below is skipped
}
const skip = chromium ? false : "@playwright/test is not installed";

import { generateSynthetic } from "./fixtures/impact-map/gen-synthetic.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..", "..");
const cli = path.join(here, "..", "scripts", "impact-map.mjs");

let dir;
let url;
let browser;

before(async () => {
  if (skip) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "im-"));
  const app = path.join(dir, "app");
  generateSynthetic(app, { webCommon: repoRoot, stories: 180 });
  const out = path.join(dir, "map.html");
  const r = spawnSync(process.execPath, [cli, "--app", app, "--common", repoRoot, "--out", out], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  url = pathToFileURL(out).href;
  // Playwright's own Chromium (CI installs it). PW_CHANNEL=chrome uses the installed Google Chrome
  // instead, for a machine without Playwright's browser download (CW-031).
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
});

after(async () => {
  await browser?.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

/** A page with console/page errors collected. */
async function open(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, ...options });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url);
  await page.waitForSelector("#st tbody tr");
  return { page, errors };
}

test("every tab works and the page logs no errors", { skip }, async () => {
  const { page, errors } = await open();
  try {
    // Overview: tiles and 100 of 180 story rows (the rest behind "Show more").
    assert.equal(await page.locator("#tiles .tile").count(), 8);
    assert.equal(await page.locator("#st tbody tr").count(), 100);
    assert.match(await page.textContent("#st-n"), /^180 shown$/);
    await page.selectOption("#st-f", "conf");
    assert.match(await page.textContent("#st-n"), /^\d+ shown$/);
    await page.selectOption("#st-f", "");

    // Story map: a story's chain in columns, wires drawn, a card opens its side panel.
    await page.click("#st tbody tr.click");
    await page.waitForSelector("#board .card");
    await page.waitForFunction(() => document.querySelectorAll("#wires path").length > 0);
    assert.equal(await page.locator("#board .bcol").count(), 9);
    await page.click("#board div.bcol:first-of-type .card");
    await page.waitForSelector("#sm-side #sm-impact");

    // Impact: search suggests, Enter opens an item, a chip moves along the chain.
    await page.click('nav button[data-tab="impact"]');
    await page.fill("#q", "genericSetValue");
    await page.waitForSelector("#sugg [role=option]");
    await page.press("#q", "Enter");
    await page.waitForSelector(".focus");
    const [code, tests] = await page.$$eval(".box .big", (els) =>
      els.map((e) => parseInt(e.textContent, 10)),
    );
    assert.ok(code > 100 && tests > 100, `affected code ${code}, tests ${tests}`);
    assert.match(await page.textContent("#cmd"), /^npx wdio run \.\/config\/wdio\.conf\.ts /);
    await page.click(".chain .chip");
    await page.waitForSelector(".focus");

    // Reusable code and Setup & knowledge.
    await page.click('nav button[data-tab="reuse"]');
    await page.waitForSelector("#ra tbody tr");
    assert.ok((await page.locator("#rw tbody tr").count()) > 0);
    await page.click('nav button[data-tab="knowledge"]');
    await page.waitForSelector("#kp tbody tr");
    assert.equal(await page.locator("#kp tbody tr").count(), 20);
    assert.ok((await page.locator("#kc tbody tr.click").count()) > 5);

    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("phone width 390 px: no sideways page scroll", { skip }, async () => {
  const { page, errors } = await open({ viewport: { width: 390, height: 844 } });
  try {
    for (const tab of ["overview", "impact", "reuse", "knowledge"]) {
      await page.click(`nav button[data-tab="${tab}"]`);
      if (tab === "impact") {
        await page.fill("#q", "EI1");
        await page.waitForSelector("#sugg [role=option]");
        await page.press("#q", "Enter");
        await page.waitForSelector(".focus");
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      assert.equal(overflow, false, `sideways scroll on ${tab}`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("dark mode loads without errors", { skip }, async () => {
  const { page, errors } = await open({ colorScheme: "dark" });
  try {
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert.equal(bg, "rgb(19, 19, 18)");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
