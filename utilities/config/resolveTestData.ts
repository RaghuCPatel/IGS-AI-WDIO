/**
 * Test Data Resolver — this repo's configuration of @igs/mobile-core's resolver engine over this
 * repo's catalog (testEnvironment.ts).
 *
 * Resolves @references and {{RANDOM}} / {{EMAIL_DOMAIN}} placeholders in scenario data. Call it
 * once per scenario at the data-load boundary (before / beforeEach), then use the result:
 *
 *   import { resolveTestData, getProfile, getUserCredential } from "../../../../utilities/config/resolveTestData.js";
 *   const data = await resolveTestData(rawScenario);
 *
 * Behaviour settings (stated, not defaulted):
 * - `wholeValueRefs: "typed"` — a token that is a whole JSON value ("@app.roles") keeps its type
 *   (object / array / number), so it never yields broken JSON.
 * - `blankCredentials: "throw"` — an unset login / password / PIN fails loudly, naming only the
 *   env var: a blank credential typed into a login screen could make a negative test pass for the
 *   wrong reason.
 * - `unresolvedRefs: "throw"` — an unresolved token fails in every resolving function, naming
 *   every such token. A typo in the key or the root, a root that isn't in the catalog, or a slot
 *   the catalog hasn't filled yet must stop the test at load time — not be typed into the app.
 *
 * `@users.<key>` resolves to the env-var NAME holding that login (test-data-strategy.md §6.2),
 * never the login itself — read the value with getUserCredential(key). Password and PIN env-var
 * maps are deliberately not catalog roots: reach them only through getUserPassword / getUserPin.
 *
 * TRUST BOUNDARY: tech-stack.md §3 lists this file as Tier-1-only.
 */
import { createTestDataResolver } from "@igs/mobile-core/resolveTestData";
import { getPlatform } from "@igs/mobile-wdio";

import {
  APP_REFERENCE,
  EMAIL_DOMAIN,
  TEST_PROFILES,
  TEST_USER_PASSWORDS,
  TEST_USER_PINS,
  TEST_USERS,
} from "./testEnvironment.js";

export type { PlaceholderConfig } from "@igs/mobile-core/resolveTestData";

/**
 * Every resolvable @reference starts with one of these roots. No `env` root: it would expose the
 * password / PIN env-var maps to scenario JSON.
 */
const CATALOG: Record<string, unknown> = {
  app: APP_REFERENCE,
  environments: APP_REFERENCE.environments,
  roles: APP_REFERENCE.roles,
  users: TEST_USERS,
  profiles: TEST_PROFILES,
};

export const {
  resolveTestData,
  resolveRef,
  resolveRefs,
  getProfile,
  getUserCredential,
  getUserPassword,
  // The app PIN for a user key, read like a password: a blank or unset PIN throws.
  getUserPin,
  // A profile's user key for the running platform (`userKey` may be one key or `{ android, ios }`).
  // Call it inside the runner (a hook, a test, or a describe body): it needs the session.
  getProfileUserKey,
  resolveRandomPlaceholders,
  resolveNamedPlaceholders,
} = createTestDataResolver({
  catalog: CATALOG,
  profiles: TEST_PROFILES,
  users: TEST_USERS,
  userPasswords: TEST_USER_PASSWORDS,
  userPins: TEST_USER_PINS,
  platform: getPlatform,
  emailDomain: EMAIL_DOMAIN,
  wholeValueRefs: "typed",
  blankCredentials: "throw",
  unresolvedRefs: "throw",
});
