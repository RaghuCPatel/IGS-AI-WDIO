// apps/SampleApp/businessFunction/signInBusinessFunction/sampleAppSignIn.ts
import { waitTimeout } from "../../../../utilities/config/waits";
import signInPage from "../../pageObjects/signIn/SignInPage";

export type SampleAppSignInInput = {
  email: string; // "" → the Email field is left empty (not tapped)
  password: string; // "" → the Password field is left empty (not tapped)
};
export type SampleAppSignInOutput = {
  headingBefore: string; // the Sign In heading read before typing
  errorBanner: string; // the "Unable to sign in…" banner text after SIGN IN; "" when none
  message: string; // one line saying which outcome was seen
};

/**
 * Types the email and password on the Sign In screen, taps SIGN IN and reads the outcome the app shows.
 * @author IGS QA
 * @created 2026-11-20
 * @param input - The email and password to type ("" leaves that field empty)
 * @returns the heading and the error banner read from the app
 */
export async function executeSampleAppSignIn(
  input: SampleAppSignInInput,
): Promise<SampleAppSignInOutput> {
  await signInPage.waitForSignInScreen(waitTimeout("long"));
  const headingBefore = await signInPage.getHeading();

  if (input.email !== "") await signInPage.typeEmail(input.email);
  if (input.password !== "") await signInPage.typePassword(input.password);
  await signInPage.tapSignIn();

  const errorBanner = await signInPage.readErrorBanner(waitTimeout("extended"));
  const message = errorBanner === "" ? "No sign-in error shown" : `Not signed in: ${errorBanner}`;

  return { headingBefore, errorBanner, message };
}
