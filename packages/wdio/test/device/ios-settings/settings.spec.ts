import { assertToBe, getPlatform, UICommands } from "@igs/mobile-wdio";
import { $ } from "@wdio/globals";

// The General row is named "General" up to iOS 17 and by its identifier from iOS 18.
const GENERAL = '-ios predicate string:name == "com.apple.settings.general" OR name == "General"';
const ABOUT = '-ios predicate string:type == "XCUIElementTypeCell" AND label == "About"';

describe("iOS Settings", () => {
  it("[ST-9-TC11]: Opens General through UICommands", async () => {
    await assertToBe(getPlatform(), "ios", "platform");
    await UICommands.genericClick($(GENERAL), "Open General");
    await UICommands.genericWaitForDisplayed($(ABOUT), 15000, "About row");
  });
});
