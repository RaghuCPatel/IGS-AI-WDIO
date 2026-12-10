// apps/SampleWebApp/pageObjects/signIn/SignInPage.ts
// A PATTERN to copy, not real locators: every locator below is a placeholder. Replace each with
// the one the live app shows (master prompt §6 — Discovery First) and drop its "not grounded" note.
import { UICommands } from "../../../../utilities/web/uiCommands";

const LOCATORS = {
  emailInput: 'input[name="email"]', // not grounded: placeholder
  passwordInput: 'input[name="password"]', // not grounded: placeholder
  signInButton: '[data-testid="sign-in"]', // not grounded: placeholder
  heading: "h1", // not grounded: placeholder
  errorBanner: '[role="alert"]', // not grounded: placeholder
};

export class SignInPage {
  // Getters over the locator strings, NOT cached elements.
  get emailInput() {
    return $(LOCATORS.emailInput);
  }
  get passwordInput() {
    return $(LOCATORS.passwordInput);
  }
  get signInButton() {
    return $(LOCATORS.signInButton);
  }
  get heading() {
    return $(LOCATORS.heading);
  }
  get errorBanner() {
    return $(LOCATORS.errorBanner);
  }

  /**
   * Waits for the Sign In page (its Email field) to be displayed.
   * @author IGS QA
   * @created 2026-12-08
   * @param timeout - Longest wait for the Sign In page, in ms
   */
  async waitForSignInPage(timeout: number): Promise<void> {
    await UICommands.genericWaitForDisplayed(this.emailInput, timeout, "Wait for the Sign In page");
  }

  /**
   * Fills the Email field.
   * @author IGS QA
   * @created 2026-12-08
   * @param email - The email to enter
   */
  async fillEmail(email: string): Promise<void> {
    await UICommands.genericSetValue(this.emailInput, email, "Enter the email");
  }

  /**
   * Fills the Password field (masked in the report).
   * @author IGS QA
   * @created 2026-12-08
   * @param password - The password to enter
   */
  async fillPassword(password: string): Promise<void> {
    await UICommands.genericSetValue(this.passwordInput, password, "Enter the password", {
      sensitive: true,
    });
  }

  /**
   * Clicks the Sign in button.
   * @author IGS QA
   * @created 2026-12-08
   */
  async clickSignIn(): Promise<void> {
    await UICommands.genericClick(this.signInButton, "Click Sign in");
  }

  /**
   * Reads the Sign In page's heading.
   * @author IGS QA
   * @created 2026-12-08
   * @returns the heading text, trimmed
   */
  async getHeading(): Promise<string> {
    return (await UICommands.genericGetText(this.heading, "Read the Sign In heading")).trim();
  }

  /**
   * Reads the sign-in error banner when it is shown within the given time.
   * @author IGS QA
   * @created 2026-12-08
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
