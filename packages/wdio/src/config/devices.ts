/**
 * Connected-device detection for local runs: `adb` for Android, libimobiledevice for iOS.
 * Every shell call goes through an injectable runner, so the factory and its tests never need a
 * real device.
 */
import { execSync } from "node:child_process";

import { log } from "@igs/mobile-core/log";

import type { Platform } from "../platform";

/** Runs a shell command and returns its stdout; throws when the command fails. */
export type CommandRunner = (command: string) => string;

/** One device a local run can target. */
export type DetectedDevice = {
  platform: Platform;
  /** Device serial (Android) or UDID (iOS); empty for an env-var fallback with no UDID set. */
  udid: string;
  /** OS version, e.g. "14" or "17.4"; "unknown" when it couldn't be read. */
  version: string;
  /** Hardware model, e.g. "Pixel 7" or "iPhone15,2". */
  model: string;
  /** Stable label: `Device_<n>` for Android, `iOS_Device_<n>` for iOS. */
  name: string;
  /** True when no device was found and the entry comes from env vars (CI / manual override). */
  fromEnv: boolean;
};

/** Default runner: `execSync` with UTF-8 output and stderr discarded. */
export const runCommand: CommandRunner = (command) =>
  execSync(command, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/** Run `command`, returning its trimmed output, or `fallback` when it fails. */
function tryRun(run: CommandRunner, command: string, fallback: string): string {
  try {
    return run(command).trim() || fallback;
  } catch {
    return fallback;
  }
}

/** Serials of fully authorised Android devices in `adb devices` output (not "unauthorized"/"offline"). */
export function parseAdbDevices(output: string): string[] {
  return output
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((cols) => cols.length >= 2 && cols[1] === "device")
    .map((cols) => cols[0]);
}

/** UDIDs in `idevice_id -l` output, one per line. */
export function parseIdeviceIds(output: string): string[] {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Connected Android devices, with OS version and model read through adb. With none (or no adb),
 * returns one entry from `DEVICE_UDID` / `ANDROID_VERSION` / `DEVICE_NAME`, as the original
 * config did, so a CI run can name its device explicitly.
 */
export function detectAndroidDevices(
  run: CommandRunner = runCommand,
  env: NodeJS.ProcessEnv = process.env,
): DetectedDevice[] {
  const serials = (() => {
    try {
      return parseAdbDevices(run("adb devices"));
    } catch {
      return [];
    }
  })();
  if (serials.length === 0) {
    log.warn("No authorised Android device found via adb; falling back to DEVICE_* env vars");
    const label = env.DEVICE_NAME || "Android Device";
    return [
      {
        platform: "android",
        udid: env.DEVICE_UDID || "",
        version: env.ANDROID_VERSION || "",
        model: label,
        name: label,
        fromEnv: true,
      },
    ];
  }
  return serials.map((udid, index) => {
    const device: DetectedDevice = {
      platform: "android",
      udid,
      version: tryRun(run, `adb -s ${udid} shell getprop ro.build.version.release`, "unknown"),
      model: tryRun(run, `adb -s ${udid} shell getprop ro.product.model`, `Device_${index + 1}`),
      name: `Device_${index + 1}`,
      fromEnv: false,
    };
    log.info(`Detected ${device.name}: ${device.model} | ${udid} | Android ${device.version}`);
    return device;
  });
}

/**
 * Connected iOS devices via `idevice_id` / `ideviceinfo`. With none (or no libimobiledevice),
 * returns one entry from `IOS_DEVICE_UDID` / `IOS_VERSION` / `IOS_DEVICE_NAME`.
 */
export function detectIosDevices(
  run: CommandRunner = runCommand,
  env: NodeJS.ProcessEnv = process.env,
): DetectedDevice[] {
  const udids = (() => {
    try {
      return parseIdeviceIds(run("idevice_id -l"));
    } catch {
      return [];
    }
  })();
  if (udids.length === 0) {
    log.warn("No iOS device found via idevice_id; falling back to IOS_DEVICE_* env vars");
    const label = env.IOS_DEVICE_NAME || "iOS Device";
    return [
      {
        platform: "ios",
        udid: env.IOS_DEVICE_UDID || "",
        version: env.IOS_VERSION || "",
        model: label,
        name: label,
        fromEnv: true,
      },
    ];
  }
  return udids.map((udid, index) => {
    const device: DetectedDevice = {
      platform: "ios",
      udid,
      version: tryRun(run, `ideviceinfo -u ${udid} -k ProductVersion`, "unknown"),
      model: tryRun(run, `ideviceinfo -u ${udid} -k ProductType`, `iOS_Device_${index + 1}`),
      name: `iOS_Device_${index + 1}`,
      fromEnv: false,
    };
    log.info(`Detected ${device.name}: ${device.model} | ${udid} | iOS ${device.version}`);
    return device;
  });
}

/** Which platforms a run targets. */
export type PlatformSelection = Platform | "both";

/**
 * The platform(s) to run on: `PLATFORM` (android / ios / both) when set, otherwise whatever is
 * connected (`adb devices`, `idevice_id -l`); android when nothing is.
 */
export function resolvePlatform(
  run: CommandRunner = runCommand,
  env: NodeJS.ProcessEnv = process.env,
): PlatformSelection {
  const forced = env.PLATFORM;
  if (forced === "android" || forced === "ios" || forced === "both") return forced;
  if (forced) throw new Error(`PLATFORM must be android, ios or both (got "${forced}")`);
  const hasAndroid = (() => {
    try {
      return parseAdbDevices(run("adb devices")).length > 0;
    } catch {
      return false;
    }
  })();
  const hasIos = (() => {
    try {
      return parseIdeviceIds(run("idevice_id -l")).length > 0;
    } catch {
      return false;
    }
  })();
  if (hasAndroid && hasIos) return "both";
  if (hasIos) return "ios";
  if (!hasAndroid) log.warn("No device detected; defaulting to android (check the USB connection)");
  return "android";
}
