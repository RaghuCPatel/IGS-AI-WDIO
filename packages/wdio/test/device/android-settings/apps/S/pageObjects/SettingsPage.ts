import { getPlatform, UICommands } from "@igs/mobile-wdio";
import { $, browser } from "@wdio/globals";

const SETTINGS = "com.android.settings";

// Platform-keyed, as the app repos' Page Objects are. Android Settings only: the iOS map keeps
// the shape and is never read (the device run is Android).
const LOCATORS = {
  android: {
    title: `android=new UiSelector().resourceId("${SETTINGS}:id/homepage_title")`, // EI1
    missing: "~settings_launch_missing", // EI2
    skipBiometrics: 'android=new UiSelector().text("Continue without face or fingerprint")', // EI3
    pinOption: 'android=new UiSelector().text("PIN")', // EI4
    pinEntry: `android=new UiSelector().resourceId("${SETTINGS}:id/password_entry")`, // EI5
  },
  ios: {
    title: "~homepage_title", // EI1
    missing: "~settings_launch_missing", // EI2
    skipBiometrics: "~skip_biometrics", // EI3
    pinOption: "~pin_option", // EI4
    pinEntry: "~password_entry", // EI5
  },
};

class SettingsPage {
  private get L() {
    return LOCATORS[getPlatform()];
  }

  /** Settings from its home screen (closed first, so every test starts in the same place). */
  async open(): Promise<void> {
    await browser.execute("mobile: terminateApp", { appId: SETTINGS });
    await browser.execute("mobile: activateApp", { appId: SETTINGS });
    await UICommands.genericWaitForDisplayed($(this.L.title), 15000, "Settings home");
  }

  async getTitle(): Promise<string> {
    return UICommands.genericGetText($(this.L.title), "Read the title");
  }

  async clickMissing(): Promise<void> {
    await UICommands.genericClick($(this.L.missing), "Open a screen that is not there");
  }

  /**
   * The "set a screen lock" PIN entry (a native password field). Opened by intent through
   * `mobile: shell` (Appium needs `--relaxed-security`); nothing is confirmed, so no lock is set.
   */
  async openPinEntry(): Promise<void> {
    await browser.execute("mobile: shell", {
      command: "am",
      args: ["start", "-a", "android.app.action.SET_NEW_PASSWORD"],
    });
    await UICommands.genericClick($(this.L.skipBiometrics), "Skip face and fingerprint");
    await UICommands.genericClick($(this.L.pinOption), "Choose a PIN");
    await UICommands.genericWaitForDisplayed($(this.L.pinEntry), 15000, "PIN entry");
  }

  async typeInPinField(pin: string): Promise<void> {
    // No secret word in the name: masked because the field is a password field.
    await UICommands.genericSetValue($(this.L.pinEntry), pin, "Field 2");
  }

  /** Leave without confirming anything. */
  async close(): Promise<void> {
    await browser.execute("mobile: terminateApp", { appId: SETTINGS });
  }
}

export default new SettingsPage();
