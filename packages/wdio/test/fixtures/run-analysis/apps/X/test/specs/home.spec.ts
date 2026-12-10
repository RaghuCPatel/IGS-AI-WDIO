import { assertToBe } from "@igs/mobile-wdio";
import { step } from "@wdio/allure-reporter";

import { executeXOpenApp, executeXReadHome, executeXSignIn } from "../../businessFunction/xHome";
import { assertHomeHeading } from "../xChecks";

describe("X - Home", () => {
  it("[ST-1-TC01]: Reads the heading", async () => {
    await step("Step 1 — Read the heading", async () => {
      const out = await executeXReadHome();
      await assertToBe(out.heading, "Home", "Home heading");
    });
  });

  it("[ST-1-TC02]: Launches the app", async () => {
    await step("Step 1 — Launch the app", async () => {
      await executeXOpenApp();
    });
  });

  it("[ST-1-TC03]: Plain assertion", async () => {
    const read = await executeXReadHome();
    await step("Step 2 — Check the heading", async () => {
      await assertToBe(read.heading, "Dashboard", "Dashboard heading");
    });
  });

  it("[ST-1-TC04]: Assertion in a helper", async () => {
    const home = await executeXReadHome();
    await step("Step 1 — Check the heading", async () => {
      await assertHomeHeading(home, "Dashboard");
    });
  });

  it("[ST-1-TC05]: Destructured, multi-line", async () => {
    const { heading } = await executeXReadHome();
    await step("Step 1 — Check the upper-case heading", async () => {
      await assertToBe(heading.toUpperCase(), "DASHBOARD", "Upper-case heading");
    });
  });

  it("[ST-1-TC06]: Signs in", async () => {
    await step("Step 1 — Sign in", async () => {
      await executeXSignIn({ email: "vfe.user@example.com", password: "S3cret-Passw0rd!" });
    });
  });

  // One BF call covers manual steps 1–2; its result is returned from the step and checked later.
  // The long step name makes Prettier break the call over lines, as in the app repos' specs.
  it("[ST-1-TC07]: Steps grouped, value returned from the step", async () => {
    const result = await step(
      "Steps 1–2 — Open the home page, read the heading and check it on open",
      async () => {
        const out = await executeXReadHome();
        await assertToBe(out.heading, "Home", "Heading on open");
        return out;
      },
    );
    await step("Step 3 — Check the heading again", async () => {
      await assertToBe(result.heading, "Dashboard", "Heading after open");
    });
  });

  it("[ST-1-TC08]: The step returns the BF call directly", async () => {
    const read = await step("Steps 1–2 — Read the home page", async () => {
      return await executeXReadHome();
    });
    await step("Step 3 — Check the heading", async () => {
      await assertToBe(read.heading, "Dashboard", "Heading from the direct return");
    });
  });

  // A Zephyr-style title (master prompt §7): the analyzer takes T2113 as the test case ID.
  it("T2113: Zephyr-style ID, assertion fails", async () => {
    const out = await executeXReadHome();
    await step("Step 1 — Check the heading", async () => {
      await assertToBe(out.heading, "Settings", "Settings heading");
    });
  });
});
