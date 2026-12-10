/**
 * Test Data Resolver — engine.
 *
 * Resolves @references, {{EMAIL_DOMAIN}}, {{CURRENT_DAY}}, {{CURRENT_TIME_MINUS_XH}}, {{RANDOM}},
 * {{RANDOM_LETTERS}} and named placeholders in test data, and reads user credentials (login,
 * password, app PIN) from the env vars a catalog names.
 *
 * The catalog (which @references exist) is each consumer's own reference data, so the engine
 * holds none: a consumer's `resolveTestData.ts` builds its catalog exactly as before and
 * re-exports the functions from `createTestDataResolver(...)`, keeping every call site unchanged.
 *
 * TRUST BOUNDARY: every consumer's tech-stack.md §3 lists the resolver as Tier-1-only.
 */
import {
  generateOnlyAlphanumeric,
  generateOnlyLetters,
  generateOnlyNumbers,
} from "./generateAndStore";

/**
 * Configuration for a named placeholder.
 */
export type PlaceholderConfig = {
  /** Placeholder name — matches {{NAME}} in JSON */
  name: string;
  /** Generator type */
  generator: "alphanumeric" | "letters" | "numbers";
  /** Length of random string */
  length: number;
  /** Case transform to apply */
  transform?: "uppercase" | "lowercase" | "none";
};

export type TestDataResolverOptions = {
  /** Root of every @reference, e.g. `{ roles, users, profiles, env, <app>: … }`. */
  catalog: Record<string, unknown>;
  /** Named selection profiles for `getProfile()`. */
  profiles: Record<string, unknown>;
  /** User key → the env-var NAME holding that user's login (never the value). */
  users: Record<string, string>;
  /** User key → the env-var NAME holding that user's password. Optional. */
  userPasswords?: Record<string, string>;
  /** User key → the env-var NAME holding that user's app PIN (mobile apps). Optional. */
  userPins?: Record<string, string>;
  /**
   * Returns the platform of the running session, for `getProfileUserKey` (a profile's `userKey`
   * may be one key or `{ android, ios }`). Core imports no runner, so a WebdriverIO consumer
   * passes `getPlatform` from `@igs/mobile-wdio`. Optional: without it, a
   * per-platform `userKey` throws.
   */
  platform?: () => "android" | "ios";
  /** Value substituted for {{EMAIL_DOMAIN}}. */
  emailDomain: string;
  /**
   * How `resolveTestData` treats a token that is the WHOLE JSON string value (`"@a.b"`):
   * - `"typed"` — an object/array/number/boolean reference keeps its JSON type and a string is
   *   escaped correctly
   * - `"text"` — substituted as text inside the string, like any other @reference (an object
   *   reference then yields invalid JSON)
   * No default: each consumer states its behaviour explicitly.
   */
  wholeValueRefs: "typed" | "text";
  /**
   * `getUserCredential` / `getUserPassword` / `getUserPin` when the env var is unset or blank:
   * - `"throw"` — fail loudly; a blank login submitted to a form can make a negative test pass
   *   for the wrong reason
   * - `"allow"` — return the value as-is, `""` when unset
   * No default: each consumer states its behaviour explicitly.
   */
  blankCredentials: "throw" | "allow";
  /**
   * What the resolving functions do with an @reference the catalog doesn't define:
   * - `"throw"` — fail, naming every such token: a typo in a key or a root must stop the test at
   *   load time, not be typed into the app as literal "@path" text
   * - `"keep"` — leave it in the output as literal "@path" text
   * In "throw" mode a failed lookup counts as a token when it is not preceded by a word character
   * (the "@" in `jane@example.com` is not one) and its path has a dot or is an own key of the
   * catalog (a bare `@handle` is not one), unless it starts with `emailDomain` (a bare
   * `@example.com` in the data is the domain, not a token). After a `{{NAME}}` placeholder the
   * calling function fills in later (`user{{RANDOM}}@domain.com` in `resolveTestData`), the "@"
   * follows what it fills in; after one it leaves as text, it follows "}". After another
   * reference (`@a.b@c.d`), the "@" follows the end of that reference's resolved value.
   * `resolveRef` always throws on a failed lookup in this mode.
   * A "." straight after a token is read as part of its path in both modes, so `@a.b.` does not
   * resolve; the error says so. No default: each consumer states its behaviour explicitly.
   */
  unresolvedRefs: "throw" | "keep";
};

export function createTestDataResolver(options: TestDataResolverOptions) {
  const { catalog, profiles, users, userPasswords = {}, userPins = {}, emailDomain } = options;
  if (options.wholeValueRefs !== "typed" && options.wholeValueRefs !== "text") {
    throw new Error(`createTestDataResolver: wholeValueRefs must be "typed" or "text"`);
  }
  if (options.blankCredentials !== "throw" && options.blankCredentials !== "allow") {
    throw new Error(`createTestDataResolver: blankCredentials must be "throw" or "allow"`);
  }
  if (options.unresolvedRefs !== "throw" && options.unresolvedRefs !== "keep") {
    throw new Error(`createTestDataResolver: unresolvedRefs must be "throw" or "keep"`);
  }

  /**
   * Replaces every token that is a whole JSON string value (`"@a.b"`), keeping its JSON type.
   * A failed lookup stays as it is: the inline pass that always follows sees it again and is the
   * one that reports it, so a single error names every unresolved token.
   */
  function replaceWholeValueRefs(json: string): string {
    return json.replace(/"@([\w.]+)"/g, (match: string, path: string) => {
      const resolved = resolvePath(path);
      if (resolved === `@${path}`) return match;
      try {
        JSON.parse(resolved);
        return resolved;
      } catch {
        return JSON.stringify(resolved);
      }
    });
  }

  /**
   * Replaces every @reference in a JSON string as text. Each lookup that fails is kept as literal
   * "@path" text or, in "throw" mode, collected (when it counts as a token) and reported together
   * once the whole string has been read.
   *
   * `fills` says which `{{NAME}}` placeholders the calling function fills in after this pass with
   * text ending in a word character: an "@" right after one of those is part of an email, while
   * after any other "}}" it is a token.
   */
  function replaceRefs(json: string, fills: (name: string) => boolean): string {
    const missing = new Set<string>();
    let prevEnd = -1;
    let prevOut = "";
    const out = json.replace(/@([\w.]+)/g, (match: string, path: string, offset: number) => {
      const resolved = resolvePath(path);
      const failed = resolved === `@${path}`;
      if (failed && options.unresolvedRefs === "throw") {
        // Right after another reference, the "@" follows that reference's output, not its input.
        const adjacent = offset === prevEnd;
        const before = adjacent ? prevOut : json.slice(0, offset);
        const placeholder = /\{\{(\w+)\}\}$/.exec(before);
        const afterWord = placeholder
          ? fills(placeholder[1])
          : adjacent
            ? /\w$/.test(prevOut)
            : precededByWordChar(json, offset);
        if (!afterWord && isToken(path)) missing.add(`@${path}`);
      }
      prevEnd = offset + match.length;
      prevOut = failed ? match : resolved;
      return prevOut;
    });
    if (missing.size > 0) throw unresolvedError([...missing]);
    return out;
  }

  /** In "throw" mode: does a failed lookup of `path` count as a token? See `unresolvedRefs`. */
  function isToken(path: string): boolean {
    if (emailDomain.startsWith("@") && `@${path}`.startsWith(emailDomain)) return false;
    const core = path.replace(/\.+$/, "");
    return (
      core.includes(".") || (core !== "" && Object.prototype.hasOwnProperty.call(catalog, core))
    );
  }

  /**
   * Resolves a dot-notation path against the catalog
   * e.g., "studies.primary.name" → "STUDY01"
   */
  function resolvePath(path: string): string {
    const parts = path.split(".");
    let current: unknown = catalog;

    for (const part of parts) {
      if (current === null || current === undefined) return `@${path}`; // unresolved
      if (typeof current === "object" && current !== null) {
        current = (current as Record<string, unknown>)[part];
      } else {
        return `@${path}`; // can't traverse further
      }
    }

    if (typeof current === "string") return current;
    if (typeof current === "number" || typeof current === "boolean") return String(current);
    if (Array.isArray(current)) return JSON.stringify(current);
    if (typeof current === "object" && current !== null) return JSON.stringify(current);
    return `@${path}`; // unresolved
  }

  /**
   * Resolves all @references and {{RANDOM}} in a JSON-serializable object.
   * Returns a deep copy with all tokens replaced.
   */
  async function resolveTestData<T>(data: T, prefix = "resolve", randomLength = 4): Promise<T> {
    let json = JSON.stringify(data);
    let randomCounter = 0;

    if (options.wholeValueRefs === "typed") {
      // Preserve object-valued references when the token is the whole JSON value.
      json = replaceWholeValueRefs(json);
    }

    // Resolve @references: "@studies.primary.name" → "STUDY01"
    json = replaceRefs(
      json,
      (name) =>
        (name === "EMAIL_DOMAIN" && /\w$/.test(emailDomain)) ||
        name === "CURRENT_DAY" ||
        /^CURRENT_TIME_MINUS_\d+H$/.test(name) ||
        ((name === "RANDOM" || name === "RANDOM_LETTERS") && randomLength > 0),
    );

    // Resolve {{EMAIL_DOMAIN}}
    json = json.replace(/\{\{EMAIL_DOMAIN\}\}/g, () => {
      return emailDomain;
    });

    // Resolve {{CURRENT_DAY}} — today's day number (e.g. "27")
    json = json.replace(/\{\{CURRENT_DAY\}\}/g, () => {
      return new Date().getDate().toString();
    });

    // Resolve {{CURRENT_TIME_MINUS_XH}} — current time minus X hours (H:MM format)
    // Falls back to safe ordered times if subtraction crosses midnight (CI/CD safe)
    json = json.replace(/\{\{CURRENT_TIME_MINUS_(\d+)H\}\}/g, (_match, hoursStr: string) => {
      const hours = parseInt(hoursStr, 10);
      const now = new Date();
      const target = new Date(now.getTime() - hours * 60 * 60 * 1000);
      if (target.getDate() !== now.getDate()) {
        // Crossed midnight — use safe fallback that preserves ordering
        // Larger offset → earlier time, so intervals stay valid
        const fallbackMinutes = Math.max(5, 30 - (hours - 1) * 5);
        const fallbackHour = Math.floor(fallbackMinutes / 60);
        const fallbackMin = fallbackMinutes % 60;
        return `${fallbackHour}:${fallbackMin.toString().padStart(2, "0")}`;
      }
      return `${target.getHours()}:${target.getMinutes().toString().padStart(2, "0")}`;
    });

    // Resolve {{RANDOM}} — each occurrence gets a unique value
    const randomMatches = json.match(/\{\{RANDOM\}\}/g);
    if (randomMatches) {
      for (const _match of randomMatches) {
        const suffix = (
          await generateOnlyAlphanumeric(`${prefix}_${randomCounter}`, randomLength)
        ).toUpperCase();
        json = json.replace("{{RANDOM}}", suffix);
        randomCounter++;
      }
    }

    // Resolve {{RANDOM_LETTERS}} — each occurrence gets a unique letter-only value
    const randomLettersMatches = json.match(/\{\{RANDOM_LETTERS\}\}/g);
    if (randomLettersMatches) {
      for (const _match of randomLettersMatches) {
        const suffix = (
          await generateOnlyLetters(`${prefix}_letters_${randomCounter}`, randomLength)
        ).toUpperCase();
        json = json.replace("{{RANDOM_LETTERS}}", suffix);
        randomCounter++;
      }
    }

    // Normalize email values to lowercase (apps lowercase emails on save)
    const parsed = JSON.parse(json) as T;
    normalizeEmails(parsed);
    return parsed;
  }

  /**
   * Resolves a single @reference token synchronously (leading "@" optional).
   * Useful when you need just one value, not a full object. In "throw" mode a token the catalog
   * doesn't define throws.
   */
  function resolveRef(token: string): string {
    const path = token.startsWith("@") ? token.slice(1) : token;
    const resolved = resolvePath(path);
    if (options.unresolvedRefs === "throw" && resolved === `@${path}`) {
      throw unresolvedError([`@${path}`]);
    }
    return resolved;
  }

  /**
   * Synchronously resolves @references and {{EMAIL_DOMAIN}} in a JSON-serializable
   * object (or string), leaving {{RANDOM}} and every other literal untouched.
   *
   * Idempotent and SAFE on already-plain values: only substrings that start with "@" (or the
   * {{EMAIL_DOMAIN}} token) are rewritten, so passing a literal like "STUDY01" returns it unchanged.
   */
  function resolveRefs<T>(data: T): T {
    let json = JSON.stringify(data);
    json = replaceRefs(json, (name) => name === "EMAIL_DOMAIN" && /\w$/.test(emailDomain));
    json = json.replace(/\{\{EMAIL_DOMAIN\}\}/g, () => emailDomain);
    return JSON.parse(json) as T;
  }

  /**
   * Gets a profile by name, fully resolved.
   */
  function getProfile(profileName: string) {
    const profile = profiles[profileName];
    if (!profile) {
      throw new Error(
        `Profile "${profileName}" not found in catalog. Available: ${Object.keys(profiles).join(", ")}`,
      );
    }
    return profile;
  }

  /**
   * Gets a user's LOGIN from the env var the catalog maps that user key to.
   * e.g., getUserCredential("admin") → process.env.ADMIN_USER
   * Blank/unset handling follows `blankCredentials`.
   */
  function getUserCredential(userKey: string): string {
    const envVarName = users[userKey];
    if (!envVarName) {
      throw new Error(
        `User key "${userKey}" not found. Available: ${Object.keys(users).join(", ")}`,
      );
    }
    return readCredentialEnv(envVarName, `user "${userKey}"`);
  }

  /**
   * Gets a user's PASSWORD from the env var the catalog maps that user key to.
   * e.g., getUserPassword("admin") → process.env.ADMIN_PASSWORD
   * Keys are per-role by design — there is deliberately no shared TEST_PASSWORD.
   */
  function getUserPassword(userKey: string): string {
    const envVarName = userPasswords[userKey];
    if (!envVarName) {
      throw new Error(
        `No password env-var key for user "${userKey}". Available: ${Object.keys(userPasswords).join(", ")}`,
      );
    }
    return readCredentialEnv(envVarName, `user "${userKey}"`);
  }

  /**
   * Gets a user's app PIN from the env var the catalog maps that user key to, like a password:
   * blank/unset handling follows `blankCredentials`, and an error names only the env var.
   */
  function getUserPin(userKey: string): string {
    const envVarName = userPins[userKey];
    if (!envVarName) {
      throw new Error(
        `No PIN env-var key for user "${userKey}". Available: ${Object.keys(userPins).join(", ")}`,
      );
    }
    return readCredentialEnv(envVarName, `PIN of user "${userKey}"`);
  }

  /**
   * A profile's user key for the running platform. The profile's `userKey` is one key (both
   * platforms) or `{ android, ios }`; the platform comes from the `platform` option, so call it
   * where the runner has a session (a hook, a test, or a describe body).
   */
  function getProfileUserKey(profileName: string): string {
    const { userKey } = getProfile(profileName) as {
      userKey?: string | { android?: string; ios?: string };
    };
    if (!userKey) throw new Error(`Profile "${profileName}" has no userKey`);
    if (typeof userKey === "string") return userKey;
    if (!options.platform) {
      throw new Error(
        `Profile "${profileName}" has a userKey per platform, but the resolver has no platform option`,
      );
    }
    const platform = options.platform();
    const key = userKey[platform];
    if (!key) throw new Error(`Profile "${profileName}" has no userKey for ${platform}`);
    return key;
  }

  /**
   * Reads a credential env var. In "throw" mode reports only the env-var NAME — never the
   * value — so a failure message can never leak a credential into a log, a trace or a report.
   */
  function readCredentialEnv(envVarName: string, subject: string): string {
    const value = process.env[envVarName];
    if (options.blankCredentials === "allow") return value ?? "";
    if (value === undefined || value.trim() === "") {
      throw new Error(
        `Environment variable "${envVarName}" (${subject}) is unset or blank. ` +
          `Set it in .env (operator-owned, gitignored) or the CI secret store. ` +
          `Refusing to return a blank credential — it would silently turn a login ` +
          `assertion into a false pass.`,
      );
    }
    return value;
  }

  /**
   * Resolves all {{RANDOM}} in an object with the SAME generated suffix (plus @references).
   * Use when multiple fields need the same random value (e.g., code + label).
   * Deep clones the input — does not mutate the original.
   */
  async function resolveRandomPlaceholders<T>(
    data: T,
    key: string,
    length = 4,
  ): Promise<{ resolved: T; randomSuffix: string }> {
    const randomSuffix = (await generateOnlyAlphanumeric(key, length)).toUpperCase();
    let json = JSON.stringify(data);

    // Resolve @references first
    json = replaceRefs(json, (name) => name === "RANDOM" && length > 0);

    // Then resolve {{RANDOM}} with the same suffix
    json = json.replace(/\{\{RANDOM\}\}/g, randomSuffix);

    return {
      resolved: JSON.parse(json) as T,
      randomSuffix,
    };
  }

  /**
   * Resolves named placeholders (e.g., {{CODE}}, {{LABEL}}) with independently generated values,
   * plus @references.
   */
  async function resolveNamedPlaceholders<T>(
    data: T,
    placeholders: PlaceholderConfig[],
    keyPrefix: string,
  ): Promise<{ resolved: T; values: Record<string, string> }> {
    let json = JSON.stringify(data);
    const values: Record<string, string> = {};

    // Resolve @references first (placeholder names match case-insensitively, as below)
    json = replaceRefs(json, (name) =>
      placeholders.some((ph) => ph.name.toUpperCase() === name.toUpperCase() && ph.length > 0),
    );

    // Resolve each named placeholder
    for (const ph of placeholders) {
      const raw =
        ph.generator === "letters"
          ? await generateOnlyLetters(`${keyPrefix}_${ph.name}`, ph.length)
          : ph.generator === "numbers"
            ? await generateOnlyNumbers(`${keyPrefix}_${ph.name}`, ph.length)
            : await generateOnlyAlphanumeric(`${keyPrefix}_${ph.name}`, ph.length);

      const value =
        ph.transform === "uppercase"
          ? raw.toUpperCase()
          : ph.transform === "lowercase"
            ? raw.toLowerCase()
            : raw;

      values[ph.name] = value;
      json = json.replace(new RegExp(`\\{\\{${ph.name}\\}\\}`, "gi"), value);
    }

    return { resolved: JSON.parse(json) as T, values };
  }

  return {
    resolveTestData,
    resolveRef,
    resolveRefs,
    getProfile,
    getUserCredential,
    getUserPassword,
    getUserPin,
    getProfileUserKey,
    resolveRandomPlaceholders,
    resolveNamedPlaceholders,
  };
}

export type TestDataResolver = ReturnType<typeof createTestDataResolver>;

/**
 * Whether the "@" at `at` in a JSON string follows a word character of the original text. A JSON
 * escape (`\n`, `\u001b`) ends in a word character but stands for a control character, so an
 * "@" after one is still a standalone token.
 */
function precededByWordChar(json: string, at: number): boolean {
  const prev = json.charAt(at - 1);
  if (!/\w/.test(prev)) return false;
  let start = -1;
  if (at >= 6 && /^\\u[0-9a-fA-F]{4}$/.test(json.slice(at - 6, at))) start = at - 6;
  else if (/[bfnrt]/.test(prev)) start = at - 2;
  if (start < 0 || json.charAt(start) !== "\\") return true;
  let slashes = 0;
  for (let i = start; i >= 0 && json.charAt(i) === "\\"; i--) slashes++;
  // An odd run of backslashes opens an escape; an even one is escaped backslashes.
  return slashes % 2 === 0;
}

/**
 * Names every unresolved token. One that ends in "." gets its own sentence: the catalog may well
 * define the path, and it is the dot that stopped it resolving.
 */
function unresolvedError(tokens: string[]): Error {
  const dotted = tokens.filter((token) => token.endsWith("."));
  const undefinedTokens = tokens.filter((token) => !token.endsWith("."));
  const parts: string[] = [];
  if (undefinedTokens.length > 0) {
    parts.push(
      `Test data references ${undefinedTokens.join(", ")}, which the catalog doesn't define. ` +
        `Fix the token, or add the entry to the catalog first.`,
    );
  }
  if (dotted.length > 0) {
    parts.push(
      `Test data references ${dotted.join(", ")}, which didn't resolve: a "." straight after a ` +
        `token is read as part of it. Reword so the token isn't followed by one, then check the ` +
        `path exists in the catalog.`,
    );
  }
  return new Error(parts.join(" "));
}

/**
 * Recursively normalizes any field named "email" to lowercase.
 * Apps normalize emails on save, so test data must match.
 */
function normalizeEmails(obj: unknown): void {
  if (obj === null || obj === undefined || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    for (const item of obj) normalizeEmails(item);
    return;
  }
  const record = obj as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === "email" && typeof record[key] === "string") {
      record[key] = (record[key] as string).toLowerCase();
    } else if (typeof record[key] === "object") {
      normalizeEmails(record[key]);
    }
  }
}
