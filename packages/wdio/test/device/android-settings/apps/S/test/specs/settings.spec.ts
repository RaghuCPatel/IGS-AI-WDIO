import { assertToBe } from "@igs/mobile-wdio";
import { step } from "@wdio/allure-reporter";

import {
  executeSOpenMissingScreen,
  executeSOpenSettings,
  executeSTypePin,
} from "../../businessFunction/settings";

describe("S - Settings", () => {
  it("[ST-9-TC01]: Reads the Settings title", async () => {
    await step("Step 1 — Open Settings and read its title", async () => {
      const out = await executeSOpenSettings();
      await assertToBe(out.title, "Settings", "Settings title");
    });
  });

  it("[ST-9-TC02]: Opens a screen that is not there", async () => {
    await step("Step 1 — Open the missing screen", async () => {
      await executeSOpenMissingScreen();
    });
  });

  it("[ST-9-TC03]: Title check fails", async () => {
    const read = await executeSOpenSettings();
    await step("Step 2 — Check the title", async () => {
      await assertToBe(read.title, "Dashboard", "Dashboard title");
    });
  });

  it("[ST-9-TC04]: Types a PIN into a native password field", async () => {
    await step("Step 1 — Type the PIN", async () => {
      await executeSTypePin("482913");
    });
  });
});
