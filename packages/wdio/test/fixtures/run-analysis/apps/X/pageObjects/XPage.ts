import * as path from "node:path";
import { pathToFileURL } from "node:url";

import { getPlatform, UICommands } from "@igs/mobile-wdio";
import { $, browser } from "@wdio/globals";

// Platform-keyed, as the app repos' Page Objects are; a desktop Chrome session reads "android".
const LOCATORS = {
  android: {
    heading: "h1", // EI1
    launch: "button=LAUNCH", // EI2
    email: "#email", // EI3
    password: "#pw", // EI4
  },
  ios: {
    heading: "h1", // EI1
    launch: "button=LAUNCH", // EI2
    email: "#email", // EI3
    password: "#pw", // EI4
  },
};

class XPage {
  private get L() {
    return LOCATORS[getPlatform()];
  }

  async open(): Promise<void> {
    await browser.url(pathToFileURL(path.join(process.env.RUN_ANALYSIS_FIXTURE!, "app.html")).href);
  }

  async clickLaunch(): Promise<void> {
    await UICommands.genericClick($(this.L.launch), "Launch the app");
  }

  async getHeading(): Promise<string> {
    return UICommands.genericGetText($(this.L.heading), "Read the heading");
  }

  async signIn(email: string, password: string): Promise<void> {
    await UICommands.genericSetValue($(this.L.email), email, "Enter email");
    await UICommands.genericSetValue($(this.L.password), password, "Enter password");
    // No secret word in the name: masked because the field is type="password".
    await UICommands.genericSetValue($(this.L.password), password, "Field 2");
  }
}

export default new XPage();
