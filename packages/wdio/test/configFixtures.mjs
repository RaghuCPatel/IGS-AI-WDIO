// Fixtures for the createWdioConfig tests (config.test.mjs, config.options.test.mjs): a temporary
// spec tree, a fake shell, the factory's options and a launcher + worker pair. Moved out of
// config.test.mjs for its size (IGS review AR-165, AR165-029), unchanged.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createWdioConfig } from "../dist/index.js";

// ─── fixtures ────────────────────────────────────────────────────────────────

/** A temp repo with `apps/App/test/specs/<name>.spec.ts` files, each holding the given titles. */
export function makeRepo(specs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wdio-config-"));
  for (const [name, titles] of Object.entries(specs)) {
    const file = path.join(root, "apps", "App", "test", "specs", `${name}.spec.ts`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      `describe("x", () => {\n${titles.map((t) => `  it("${t}", async () => {});`).join("\n")}\n});\n`,
    );
  }
  // Must never be picked up: not under test/specs, and inside node_modules.
  fs.mkdirSync(path.join(root, "apps", "App", "other"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps", "App", "other", "stray.spec.ts"), "");
  fs.mkdirSync(path.join(root, "node_modules", "x", "apps"), { recursive: true });
  return root;
}

/** A shell stub: `adb devices` lists `android` serials, `idevice_id -l` lists `ios` UDIDs. */
export function fakeShell({ android = [], ios = [], extra = {} } = {}) {
  const calls = [];
  const run = (command) => {
    calls.push(command);
    if (command in extra) {
      const out = extra[command];
      if (out instanceof Error) throw out;
      return out;
    }
    if (command === "adb devices") {
      return `List of devices attached\n${android.map((s) => `${s}\tdevice`).join("\n")}\n`;
    }
    if (command === "idevice_id -l") return ios.join("\n");
    let m = /^adb -s (\S+) shell getprop ro.build.version.release$/.exec(command);
    if (m) return "14\n";
    m = /^adb -s (\S+) shell getprop ro.product.model$/.exec(command);
    if (m) return `Model-${m[1]}\n`;
    if (/ProductVersion$/.test(command)) return "17.4\n";
    if (/ProductType$/.test(command)) return "iPhone15,2\n";
    throw new Error(`command not found: ${command}`);
  };
  return { run, calls };
}

export const options = (rootDir, overrides = {}) => ({
  rootDir,
  specs: "apps/**/test/specs/**/*.spec.ts",
  testId: /\[TC\d+\]/,
  capabilities: {
    android: (d) => ({ "appium:udid": d.udid, "appium:app": "/app.apk" }),
    ios: (d) => ({ "appium:udid": d.udid, "appium:app": "/app.ipa" }),
    cloud: [
      { platformName: "Android", "appium:deviceName": "Galaxy", "appium:app": "bs://a" },
      { platformName: "iOS", "appium:deviceName": "iPhone", "appium:app": "bs://i" },
    ],
  },
  timeouts: { test: 360000, waitfor: 10000 },
  local: { appiumPort: 4723, freeStaleAppiumPort: false },
  ...overrides,
});

/** Launcher config, then (optionally) the config a worker for target `index` would build. */
export function launch(rootDir, env, shell, extraOptions = {}, argv = [], cwd = rootDir) {
  const ctx = { env: { ...env }, argv, run: shell.run, platform: "linux", cwd };
  const config = createWdioConfig(options(rootDir, extraOptions), ctx);
  const worker = (index) =>
    createWdioConfig(options(rootDir, extraOptions), {
      ...ctx,
      env: { ...ctx.env, WDIO_WORKER_ID: `${index}-0` },
      // A worker never detects again: any shell call would show up here.
      run: () => {
        throw new Error("worker ran a shell command");
      },
    });
  return { config, worker, env: ctx.env };
}
