// A PATTERN to copy: one Mocha spec per feature, business-function calls and assertions only,
// no selectors. Each it() title starts with its test case ID and carries the app tag.
import { step } from "@wdio/allure-reporter";

import {
  getUserCredential,
  resolveTestData,
} from "../../../../../utilities/config/resolveTestData";
import { resetBrowserState } from "../../../../../utilities/utils/BrowserHelper";
import {
  assertTextEqualsDirectly,
  assertToMatch,
} from "../../../../../utilities/web/assertCommands";
import { executeSampleWebAppSignIn } from "../../../businessFunction/signInBusinessFunction/sampleWebAppSignIn";
import scenarioData from "../../../data/signIn/signin-scenarios.json";

describe("SAMPLEWEB-1 · Sign in", () => {
  beforeEach(async () => {
    await resetBrowserState();
  });

  it("[SAMPLEWEB-1-TC01]: Verify that signing in with a wrong password shows the sign-in error @SampleWebApp @P1", async () => {
    const raw = scenarioData.scenarios.find((s) => s.id === "SAMPLEWEB-1-TC01");
    if (!raw) throw new Error("Scenario SAMPLEWEB-1-TC01 not found");
    const scenario = await resolveTestData(raw, "SAMPLEWEB-1-TC01");
    const expected = scenario.expect;

    await step("Steps 1–3 — Enter the email, enter a wrong password, click Sign in", async () => {
      const result = await executeSampleWebAppSignIn({
        email: getUserCredential(scenario.account),
        password: scenario.wrongPassword,
      });
      await assertTextEqualsDirectly(
        result.headingBefore,
        expected.signInHeading,
        "Step 1: Sign In heading",
      );
      await assertToMatch(
        result.errorBanner,
        new RegExp(`^${expected.errorBannerPrefix}`),
        "Step 3: sign-in error banner shown",
      );
    });
  });
});
