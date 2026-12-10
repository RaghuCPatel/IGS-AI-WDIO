// A PATTERN to copy: one Mocha spec per feature, business-function calls and assertions only,
// no selectors. Each it() title starts with its test case ID and carries the app tag.
import { step } from "@wdio/allure-reporter";

import {
  getUserCredential,
  resolveTestData,
} from "../../../../../utilities/config/resolveTestData";
import { resetAppUnderTest } from "../../../../../utilities/utils/AppHelper";
import {
  assertTextEqualsDirectly,
  assertToMatch,
} from "../../../../../utilities/web/assertCommands";
import { executeSampleAppSignIn } from "../../../businessFunction/signInBusinessFunction/sampleAppSignIn";
import scenarioData from "../../../data/signIn/signin-scenarios.json";

describe("SAMPLE-1 · Sign in", () => {
  beforeEach(async () => {
    await resetAppUnderTest();
  });

  it("[SAMPLE-1-TC01]: Verify that signing in with a wrong password shows the sign-in error @SampleApp @P1", async () => {
    const raw = scenarioData.scenarios.find((s) => s.id === "SAMPLE-1-TC01");
    if (!raw) throw new Error("Scenario SAMPLE-1-TC01 not found");
    const scenario = await resolveTestData(raw, "SAMPLE-1-TC01");
    const expected = scenario.expect;

    await step("Steps 1–3 — Enter the email, enter a wrong password, tap SIGN IN", async () => {
      const result = await executeSampleAppSignIn({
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
