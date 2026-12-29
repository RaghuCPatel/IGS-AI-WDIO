/**
 * `npm run ios:wda` — starts the WebDriverAgent already installed on a connected iPhone / iPad
 * and prints the IOS_WDA_URL to put in `.env`.
 *
 * Why: on newer macOS / Xcode the device is reached through Xcode's CoreDevice tunnel, not
 * usbmux, so Appium cannot find the device or forward the WDA port by itself (its own tunnel
 * needs admin rights). Xcode's `devicectl` can still launch WDA, and WDA answers on the tunnel
 * address — Appium then attaches to it through `appium:webDriverAgentUrl` (config/ios.capabilities.ts).
 *
 * Device: IOS_DEVICE_UDID when set, otherwise the only connected physical device.
 * WDA app:  IOS_WDA_BUNDLE_ID when set (e.g. com.example.WebDriverAgentRunner.xctrunner),
 *           otherwise the one installed app whose bundle id ends in "WebDriverAgentRunner.xctrunner".
 * Run it again after the device reconnects or restarts: the tunnel address can change.
 */
import "dotenv/config";

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { log } from "@igs/mobile-core/log";

const WDA_PORT = 8100;
const STATUS_TIMEOUT_MS = 60000;
const STATUS_POLL_MS = 2000;

type DevicectlDevice = {
  identifier: string;
  connectionProperties?: { tunnelIPAddress?: string; tunnelState?: string };
  hardwareProperties?: { udid?: string; reality?: string };
  deviceProperties?: { name?: string; osVersionNumber?: string };
};
type DevicectlApp = { bundleIdentifier?: string };

/** Runs `xcrun devicectl … --json-output <file>` and returns the parsed `result`. */
function devicectl<T>(args: string[]): T {
  const dir = mkdtempSync(join(tmpdir(), "devicectl-"));
  const out = join(dir, "out.json");
  try {
    execFileSync("xcrun", ["devicectl", ...args, "--json-output", out], { stdio: "ignore" });
    return (JSON.parse(readFileSync(out, "utf8")) as { result: T }).result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function pickDevice(): DevicectlDevice {
  const physical = devicectl<{ devices: DevicectlDevice[] }>(["list", "devices"]).devices.filter(
    (d) => d.hardwareProperties?.reality === "physical",
  );
  const wanted = process.env.IOS_DEVICE_UDID;
  const device = wanted
    ? physical.find((d) => d.hardwareProperties?.udid?.toLowerCase() === wanted.toLowerCase())
    : physical.length === 1
      ? physical[0]
      : undefined;
  if (!device) {
    throw new Error(
      wanted
        ? `No connected device with IOS_DEVICE_UDID=${wanted}.`
        : `Expected one connected iOS device, found ${physical.length}: set IOS_DEVICE_UDID.`,
    );
  }
  return device;
}

function pickWdaBundleId(deviceId: string): string {
  if (process.env.IOS_WDA_BUNDLE_ID) return process.env.IOS_WDA_BUNDLE_ID;
  const apps = devicectl<{ apps: DevicectlApp[] }>([
    "device",
    "info",
    "apps",
    "--device",
    deviceId,
  ]).apps;
  const wda = apps
    .map((a) => a.bundleIdentifier ?? "")
    .filter((id) => id.endsWith("WebDriverAgentRunner.xctrunner"));
  if (wda.length !== 1) {
    throw new Error(
      `Expected one WebDriverAgent on the device, found ${wda.length}: set IOS_WDA_BUNDLE_ID.`,
    );
  }
  return wda[0];
}

/** Polls WDA's /status until it answers or the time is up. */
async function waitForWda(url: string): Promise<boolean> {
  const deadline = Date.now() + STATUS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/status`, { signal: AbortSignal.timeout(STATUS_POLL_MS) });
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, STATUS_POLL_MS));
  }
  return false;
}

const device = pickDevice();
const tunnelIp = device.connectionProperties?.tunnelIPAddress;
if (!tunnelIp || device.connectionProperties?.tunnelState !== "connected") {
  throw new Error(
    "The device has no connected CoreDevice tunnel: unlock it, trust this Mac and open Xcode's Devices window once.",
  );
}
const bundleId = pickWdaBundleId(device.identifier);
execFileSync(
  "xcrun",
  [
    "devicectl",
    "device",
    "process",
    "launch",
    "--device",
    device.identifier,
    "--terminate-existing",
    "--environment-variables",
    JSON.stringify({ USE_PORT: String(WDA_PORT) }),
    bundleId,
  ],
  { stdio: "ignore" },
);

const url = `http://[${tunnelIp}]:${WDA_PORT}`;
if (!(await waitForWda(url))) {
  throw new Error(`WebDriverAgent (${bundleId}) did not answer at ${url}/status.`);
}
log.info(
  `WebDriverAgent is running on ${device.deviceProperties?.name ?? "the device"} ` +
    `(iOS ${device.deviceProperties?.osVersionNumber ?? "?"}).`,
);
log.info(`Set in .env:  IOS_WDA_URL=${url}`);
