/**
 * Test credentials for the SampleApp mobile app, loaded from .env
 * All sensitive values are read from environment variables — never hardcoded.
 *
 * New code: use the catalog instead — getUserCredential / getUserPassword / getUserPin from
 * resolveTestData.ts (they fail loudly on a blank value; this object silently returns "").
 */

export const TEST_CREDENTIALS = {
  // Usernames
  validUsername: process.env.VALID_USERNAME ?? "",
  validUsernameIOS: process.env.VALID_USERNAME_IOS ?? "",

  // Authentication
  validPassword: process.env.VALID_PASSWORD ?? "",
  validPin: process.env.VALID_PIN ?? "",
  incorrectPassword: process.env.INCORRECT_PASSWORD ?? "",
};
