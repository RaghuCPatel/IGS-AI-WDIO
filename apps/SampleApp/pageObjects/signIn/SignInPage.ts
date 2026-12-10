// apps/SampleApp/pageObjects/signIn/SignInPage.ts
// A PATTERN to copy, not real locators: every locator below is a placeholder. Replace each with
// the one the live app shows (master prompt §6 — Discovery First) and drop its "not grounded" note.
import { getPlatform } from "../../../../utilities/utils/PlatformHelper";
import { UICommands } from "../../../../utilities/web/uiCommands";

const LOCATORS = {
  android: {
    emailInput: "~Email input", // not grounded: placeholder
    passwordInput: "~Password input", // not grounded: placeholder
    signInButton: "~SIGN IN", // not grounded: placeholder
    heading: '//*[@text="Sign In"]', // not grounded: placeholder
    errorBanner: '//*[starts-with(@text, "Unable to sign in")]', // not grounded: placeholder
  },
  ios: {
    emailInput: "~Email input", // not grounded: placeholder
    passwordInput: "~Password input", // not grounded: placeholder
    signInButton: "~SIGN IN", // not grounded: placeholder
    heading: '-ios predicate string:type == "XCUIElementTypeStaticText" AND name == "Sign In"', // not grounded: placeholder
    errorBanner: '-ios predicate string:name BEGINSWITH "Unable to sign in"', // not grounded: placeholder
  },
};

export class SignInPage {
  private L = LOCATORS[getPlatform()];

  // Getters over the resolved-per-platform locator strings, NOT cached elements.
  get emailInput() {
    return $(this.L.emailInput);
  }
  get passwordInput() {
    return $(this.L.passwordInput);
  }
  get signInButton() {
    return $(this.L.signInButton);
  }
  get heading() {
    return $(this.L.heading);
  }
  get errorBanner() {
    return $(this.L.errorBanner);
  }

  /**
   * Waits for the Sign In screen (its Email field) to be displayed.
   * @author IGS QA
   * @created 2026-11-20
   * @param timeout - Longest wait for the Sign In screen, in ms
   */
  async waitForSignInScreen(timeout: number): Promise<void> {
    await UICommands.genericWaitForDisplayed(
      this.emailInput,
      timeout,
      "Wait for the Sign In screen",
    );
  }

  /**
   * Taps the Email field and types the email one character at a time.
   * @author IGS QA
   * @created 2026-11-20
   * @param email - The email to type
   */
  async typeEmail(email: string): Promise<void> {
    await UICommands.genericClick(this.emailInput, "Tap the Email field");
    await UICommands.genericTypeSequentially(this.emailInput, email, "Type the email");
  }

  /**
   * Taps the Password field and types the password one character at a time (masked in the report).
   * @author IGS QA
   * @created 2026-11-20
   * @param password - The password to type
   */
  async typePassword(password: string): Promise<void> {
    await UICommands.genericClick(this.passwordInput, "Tap the Password field");
    await UICommands.genericTypeSequentially(this.passwordInput, password, "Type the password", {
      sensitive: true,
    });
  }

  /**
   * Taps the SIGN IN button.
   * @author IGS QA
   * @created 2026-11-20
   */
  async tapSignIn(): Promise<void> {
    await UICommands.genericClick(this.signInButton, "Tap SIGN IN");
  }

  /**
   * Reads the Sign In screen's heading.
   * @author IGS QA
   * @created 2026-11-20
   * @returns the heading text, trimmed
   */
  async getHeading(): Promise<string> {
    return (await UICommands.genericGetText(this.heading, "Read the Sign In heading")).trim();
  }

  /**
   * Reads the sign-in error banner when it is shown within the given time.
   * @author IGS QA
   * @created 2026-11-20
   * @param timeout - Longest wait for the banner, in ms
   * @returns the banner text, trimmed; "" when it is not shown in time
   */
  async readErrorBanner(timeout: number): Promise<string> {
    return (await UICommands.genericIsDisplayedWithin(
      this.errorBanner,
      timeout,
      "Sign-in error banner shown?",
    ))
      ? (await UICommands.genericGetText(this.errorBanner, "Read the sign-in error banner")).trim()
      : "";
  }
}

export default new SignInPage();
