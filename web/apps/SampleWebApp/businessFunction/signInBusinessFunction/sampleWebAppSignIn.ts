// apps/SampleWebApp/businessFunction/signInBusinessFunction/sampleWebAppSignIn.ts
import { waitTimeout } from "@igs/mobile-core/timeouts";

import signInPage from "../../pageObjects/signIn/SignInPage";

export type SampleWebAppSignInInput = {
  email: string; // "" → the Email field is left empty
  password: string; // "" → the Password field is left empty
};
export type SampleWebAppSignInOutput = {
  headingBefore: string; // the Sign In heading read before typing
  errorBanner: string; // the sign-in error banner text after Sign in; "" when none
  message: string; // one line saying which outcome was seen
};

/**
 * Enters the email and password on the Sign In page, clicks Sign in and reads the outcome the app shows.
 * @author IGS QA
 * @created 2026-12-08
 * @param input - The email and password to enter ("" leaves that field empty)
 * @returns the heading and the error banner read from the page
 */
export async function executeSampleWebAppSignIn(
  input: SampleWebAppSignInInput,
): Promise<SampleWebAppSignInOutput> {
  await signInPage.waitForSignInPage(waitTimeout("extended"));
  const headingBefore = await signInPage.getHeading();

  if (input.email !== "") await signInPage.fillEmail(input.email);
  if (input.password !== "") await signInPage.fillPassword(input.password);
  await signInPage.clickSignIn();

  const errorBanner = await signInPage.readErrorBanner(waitTimeout("standard"));
  const message = errorBanner === "" ? "No sign-in error shown" : `Not signed in: ${errorBanner}`;

  return { headingBefore, errorBanner, message };
}
