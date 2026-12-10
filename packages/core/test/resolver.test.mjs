// createTestDataResolver: both behaviour modes, with a small synthetic catalog.
// Run after `npm run build`.
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const cjs = require(path.join(ROOT, "dist", "index.js"));
const esm = await import(pathToFileURL(path.join(ROOT, "dist", "index.mjs")).href);

const USERS = { admin: "CORE_TEST_ADMIN_USER" };
const PASSWORDS = { admin: "CORE_TEST_ADMIN_PASSWORD" };
const PINS = { admin: "CORE_TEST_ADMIN_PIN" };
const PROFILES = {
  adminProfile: { role: "Admin", userEnvKey: "CORE_TEST_ADMIN_USER", userKey: "admin" },
  perPlatform: { role: "Admin", userKey: { android: "admin", ios: "iosAdmin" } },
  androidOnly: { role: "Admin", userKey: { android: "admin" } },
  noUser: { role: "Admin" },
};
const base = {
  catalog: {
    roles: { admin: "Admin", quoted: 'Say "hi"' },
    limits: { max: 5, on: true, list: ["a", "b"] },
    users: USERS,
    profiles: PROFILES,
  },
  profiles: PROFILES,
  users: USERS,
  userPasswords: PASSWORDS,
  userPins: PINS,
  emailDomain: "@example.test",
};

let pass = 0;
const fails = [];
const eq = (label, got, want) => {
  const [g, w] = [JSON.stringify(got), JSON.stringify(want)];
  if (g === w) pass++;
  else fails.push(`${label}: want ${w} got ${g}`);
};
const err = async (fn) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message;
  }
};

for (const [build, core] of Object.entries({ cjs, esm })) {
  const typed = core.createTestDataResolver({
    ...base,
    wholeValueRefs: "typed",
    blankCredentials: "allow",
    unresolvedRefs: "keep",
  });
  const text = core.createTestDataResolver({
    ...base,
    wholeValueRefs: "text",
    blankCredentials: "throw",
    unresolvedRefs: "keep",
  });
  const t = `[${build}]`;

  // Whole-value references
  eq(`${t} typed number`, await typed.resolveTestData({ n: "@limits.max" }), { n: 5 });
  eq(`${t} text number`, await text.resolveTestData({ n: "@limits.max" }), { n: "5" });
  eq(`${t} typed boolean`, await typed.resolveTestData({ b: "@limits.on" }), { b: true });
  eq(`${t} typed array`, await typed.resolveTestData({ a: "@limits.list" }), { a: ["a", "b"] });
  eq(`${t} typed object`, await typed.resolveTestData({ p: "@profiles.adminProfile" }), {
    p: PROFILES.adminProfile,
  });
  eq(`${t} typed quoted string`, await typed.resolveTestData({ q: "@roles.quoted" }), {
    q: 'Say "hi"',
  });
  eq(
    `${t} text object → invalid JSON`,
    !!(await err(() => text.resolveTestData({ p: "@profiles.adminProfile" }))),
    true,
  );
  // Inline references and unresolved tokens behave the same in both modes
  for (const [mode, r] of [
    ["typed", typed],
    ["text", text],
  ]) {
    eq(`${t} ${mode} inline`, await r.resolveTestData({ s: "role=@roles.admin!" }), {
      s: "role=Admin!",
    });
    eq(`${t} ${mode} unresolved`, await r.resolveTestData({ x: "@no.such" }), { x: "@no.such" });
    eq(`${t} ${mode} resolveRef`, r.resolveRef("@roles.admin"), "Admin");
    eq(
      `${t} ${mode} resolveRefs`,
      r.resolveRefs({ a: "@roles.admin", d: "x{{EMAIL_DOMAIN}}", r: "{{RANDOM}}" }),
      {
        a: "Admin",
        d: "x@example.test",
        r: "{{RANDOM}}",
      },
    );
  }

  // Placeholders
  const out = await text.resolveTestData(
    {
      email: "Aut{{RANDOM}}{{EMAIL_DOMAIN}}",
      a: "{{RANDOM}}",
      b: "{{RANDOM}}",
      c: "{{RANDOM_LETTERS}}",
    },
    "p",
    6,
  );
  eq(`${t} email lower-cased + domain`, /^aut[a-z0-9]{6}@example\.test$/.test(out.email), true);
  eq(
    `${t} each {{RANDOM}} unique, upper-case`,
    /^[A-Z0-9]{6}$/.test(out.a) && out.a !== out.b,
    true,
  );
  eq(`${t} {{RANDOM_LETTERS}}`, /^[A-Z]{6}$/.test(out.c), true);
  const same = await text.resolveRandomPlaceholders({ a: "{{RANDOM}}", b: "x-{{RANDOM}}" }, "k", 5);
  eq(
    `${t} shared suffix`,
    same.resolved.b === `x-${same.randomSuffix}` && same.resolved.a === same.randomSuffix,
    true,
  );
  const named = await text.resolveNamedPlaceholders(
    { c: "{{CODE}}", l: "{{label}}" },
    [
      { name: "CODE", generator: "numbers", length: 3 },
      { name: "LABEL", generator: "letters", length: 2, transform: "lowercase" },
    ],
    "n",
  );
  eq(
    `${t} named placeholders`,
    /^\d{3}$/.test(named.resolved.c) && /^[a-z]{2}$/.test(named.resolved.l),
    true,
  );

  // Profiles
  eq(`${t} getProfile`, text.getProfile("adminProfile"), PROFILES.adminProfile);
  eq(
    `${t} getProfile unknown`,
    await err(() => text.getProfile("nope")),
    'Profile "nope" not found in catalog. Available: adminProfile, perPlatform, androidOnly, noUser',
  );

  // Credentials
  delete process.env.CORE_TEST_ADMIN_USER;
  eq(`${t} allow + unset → ""`, typed.getUserCredential("admin"), "");
  eq(
    `${t} throw + unset`,
    (await err(() => text.getUserCredential("admin")))?.startsWith(
      'Environment variable "CORE_TEST_ADMIN_USER"',
    ),
    true,
  );
  process.env.CORE_TEST_ADMIN_USER = "  ";
  eq(`${t} allow + spaces → as-is`, typed.getUserCredential("admin"), "  ");
  eq(`${t} throw + spaces`, !!(await err(() => text.getUserCredential("admin"))), true);
  process.env.CORE_TEST_ADMIN_USER = "someone";
  process.env.CORE_TEST_ADMIN_PASSWORD = "secret-xyz";
  eq(`${t} value`, text.getUserCredential("admin"), "someone");
  eq(`${t} password`, text.getUserPassword("admin"), "secret-xyz");
  delete process.env.CORE_TEST_ADMIN_PASSWORD;
  const msg = await err(() => text.getUserPassword("admin"));
  eq(
    `${t} error never contains a value`,
    !!msg && !msg.includes("secret-xyz") && msg.includes("CORE_TEST_ADMIN_PASSWORD"),
    true,
  );
  eq(
    `${t} unknown user`,
    await err(() => text.getUserCredential("ghost")),
    'User key "ghost" not found. Available: admin',
  );

  // PINs, like passwords
  process.env.CORE_TEST_ADMIN_PIN = "4321";
  eq(`${t} pin`, text.getUserPin("admin"), "4321");
  delete process.env.CORE_TEST_ADMIN_PIN;
  eq(`${t} allow + unset pin → ""`, typed.getUserPin("admin"), "");
  const pinMsg = await err(() => text.getUserPin("admin"));
  eq(
    `${t} throw + unset pin names only the env var`,
    !!pinMsg && pinMsg.includes("CORE_TEST_ADMIN_PIN") && !pinMsg.includes("4321"),
    true,
  );
  eq(
    `${t} unknown pin user`,
    await err(() => text.getUserPin("ghost")),
    'No PIN env-var key for user "ghost". Available: admin',
  );

  // A profile's user key: one key, or one per platform
  eq(`${t} userKey string`, text.getProfileUserKey("adminProfile"), "admin");
  eq(
    `${t} userKey per platform without platform option`,
    (await err(() => text.getProfileUserKey("perPlatform")))?.includes("no platform option"),
    true,
  );
  let platform = "ios";
  const onDevice = core.createTestDataResolver({
    ...base,
    platform: () => platform,
    wholeValueRefs: "typed",
    blankCredentials: "throw",
    unresolvedRefs: "keep",
  });
  eq(`${t} userKey ios`, onDevice.getProfileUserKey("perPlatform"), "iosAdmin");
  platform = "android";
  eq(`${t} userKey android`, onDevice.getProfileUserKey("perPlatform"), "admin");
  platform = "ios";
  eq(
    `${t} userKey missing for the platform`,
    await err(() => onDevice.getProfileUserKey("androidOnly")),
    'Profile "androidOnly" has no userKey for ios',
  );
  eq(
    `${t} profile without userKey`,
    await err(() => onDevice.getProfileUserKey("noUser")),
    'Profile "noUser" has no userKey',
  );
  eq(
    `${t} userKey of an unknown profile`,
    (await err(() => onDevice.getProfileUserKey("ghost")))?.startsWith(
      'Profile "ghost" not found in catalog.',
    ),
    true,
  );
  platform = "windows"; // a platform() outside the two: no key, never another platform's
  eq(
    `${t} userKey for an unknown platform`,
    await err(() => onDevice.getProfileUserKey("perPlatform")),
    'Profile "perPlatform" has no userKey for windows',
  );

  // PIN edge cases: set but blank under "throw", and no userPins at all
  for (const blank of ["", "   "]) {
    process.env.CORE_TEST_ADMIN_PIN = blank;
    const msg = await err(() => text.getUserPin("admin"));
    eq(
      `${t} throw + blank pin ${JSON.stringify(blank)}`,
      !!msg && msg.includes("CORE_TEST_ADMIN_PIN") && msg.includes("unset or blank"),
      true,
    );
    eq(`${t} allow + blank pin ${JSON.stringify(blank)} → as-is`, typed.getUserPin("admin"), blank);
  }
  delete process.env.CORE_TEST_ADMIN_PIN;
  const { userPins: _noPins, ...withoutPins } = base;
  const pinless = core.createTestDataResolver({
    ...withoutPins,
    wholeValueRefs: "typed",
    blankCredentials: "throw",
    unresolvedRefs: "keep",
  });
  eq(
    `${t} no userPins`,
    await err(() => pinless.getUserPin("admin")),
    'No PIN env-var key for user "admin". Available: ',
  );

  // Behaviour settings are required
  const modes = { wholeValueRefs: "text", blankCredentials: "throw", unresolvedRefs: "keep" };
  for (const name of Object.keys(modes)) {
    const { [name]: _dropped, ...rest } = modes;
    eq(
      `${t} missing ${name}`,
      !!(await err(() => core.createTestDataResolver({ ...base, ...rest }))),
      true,
    );
  }

  // unresolvedRefs: "throw" — the regression table from igs-mobile's guard
  // (scripts/check-resolver-guard.ts, reviewed over five rounds), run in both whole-value modes.
  // `throws` is the token the error must name; `says` checks which explanation it gives.
  const CATALOG_MISS = "which the catalog doesn't define";
  const TRAILING_DOT = 'a "." straight after a token is read as part of it';
  const ROWS = [
    // Resolve, or are not tokens at all.
    { input: "@users.validUser" },
    { input: "Login as @users.validUser now" },
    { input: "jane@example.com" },
    { input: "jane@users.example" },
    { input: "qa{{EMAIL_DOMAIN}}" },
    { input: "Ping @handle" },
    { input: "Ping @handle." },
    { input: "@." },
    // Key / root typos and roots that aren't in the catalog.
    { input: "@users.noSuchUser", throws: "@users.noSuchUser", says: CATALOG_MISS },
    { input: "@user.validUser", throws: "@user.validUser", says: CATALOG_MISS },
    { input: "@env.userPins.validUser", throws: "@env.userPins.validUser", says: CATALOG_MISS },
    { input: "(@roles.typo)", throws: "@roles.typo", says: CATALOG_MISS },
    // Malformed paths.
    { input: "@role..siteUser", throws: "@role..siteUser", says: CATALOG_MISS },
    { input: "@env..userPins.x", throws: "@env..userPins.x", says: CATALOG_MISS },
    { input: "@.roles.x", throws: "@.roles.x", says: CATALOG_MISS },
    // Trailing dots — named with the dots, and explained as the dot, not the catalog.
    { input: "See @users.validUser.", throws: "@users.validUser.", says: TRAILING_DOT },
    { input: "@roles.a..", throws: "@roles.a..", says: TRAILING_DOT },
    { input: "@users.", throws: "@users.", says: TRAILING_DOT },
    // Engine-only cases: JSON escapes before the "@", and Object.prototype names as roots.
    { input: "line\n@users.typo", throws: "@users.typo", says: CATALOG_MISS },
    { input: "esc\u001b@users.typo", throws: "@users.typo", says: CATALOG_MISS },
    { input: "path\\n@users.typo" },
    // Backslash runs: odd = an escape (control char before "@"), even = literal backslashes.
    { input: "a\\\n@users.typo", throws: "@users.typo", says: CATALOG_MISS },
    { input: "a\\\\\n@users.typo", throws: "@users.typo", says: CATALOG_MISS },
    { input: "a\\\\n@users.typo" },
    { input: "a\\u001b@users.typo" },
    { input: "@constructor" },
    { input: "@toString." },
    // Back-to-back references: the "@" follows the first one's resolved value (as the guard does).
    { input: "@users.paren@users.typo", throws: "@users.typo", says: CATALOG_MISS },
    { input: "@users.validUser@users.typo" },
    // A single "}" or a space after "}}" is a boundary (placeholders: PLACEHOLDER_ROWS below).
    { input: "{a}@users.typo", throws: "@users.typo", says: CATALOG_MISS },
    { input: "{{RANDOM}} @users.typo", throws: "@users.typo", says: CATALOG_MISS },
    // The email domain on its own is not a token (the guard strips it before scanning).
    { input: "@example.test" },
    { input: "Write to @example.test." },
  ];
  const guardCatalog = {
    users: { validUser: "VALID_USER", paren: "Dr (QA)" },
    roles: { siteUser: "Site User" },
    tpl: { code: "{{CODE}}", rnd: "{{RANDOM}}" },
  };
  // An "@" right after {{NAME}} is part of an email only when the function fills NAME in later:
  // TD = resolveTestData, RR = resolveRefs, RP = resolveRandomPlaceholders,
  // NP = resolveNamedPlaceholders with CODE. `ok` lists where the row resolves; elsewhere it must
  // throw naming `throws`.
  const PLACEHOLDER_ROWS = [
    { input: "someone{{RANDOM}}@domain.com", throws: "@domain.com", ok: ["TD", "RP"] },
    { input: "{{RANDOM_LETTERS}}@domain.com", throws: "@domain.com", ok: ["TD"] },
    { input: "{{CURRENT_DAY}}@domain.com", throws: "@domain.com", ok: ["TD"] },
    { input: "{{CURRENT_TIME_MINUS_2H}}@domain.com", throws: "@domain.com", ok: ["TD"] },
    { input: "x{{EMAIL_DOMAIN}}@users.typo", throws: "@users.typo", ok: ["TD", "RR"] },
    { input: "{{CODE}}@domain.com", throws: "@domain.com", ok: ["NP"] },
    { input: "{{code}}@domain.com", throws: "@domain.com", ok: ["NP"] },
    // Never filled by anyone, or not a {{NAME}} placeholder at all.
    { input: "{{TYPO}}@users.typo", throws: "@users.typo", ok: [] },
    { input: "tpl {{name}}@users.typo", throws: "@users.typo", ok: [] },
    { input: "}}@users.typo", throws: "@users.typo", ok: [] },
    { input: "RANDOM}}@domain.com", throws: "@domain.com", ok: [] },
    { input: "{{{x}}}@users.typo", throws: "@users.typo", ok: [] },
    { input: "{{}}@users.typo", throws: "@users.typo", ok: [] },
    { input: '{"a":{"b":1}}@users.typo', throws: "@users.typo", ok: [] },
    // After a reference whose value ends in a placeholder: same rule.
    { input: "@tpl.code@domain.com", throws: "@domain.com", ok: ["NP"] },
    { input: "@tpl.rnd@domain.com", throws: "@domain.com", ok: ["TD", "RP"] },
  ];
  for (const wholeValueRefs of ["typed", "text"]) {
    const g = core.createTestDataResolver({
      ...base,
      catalog: guardCatalog,
      wholeValueRefs,
      blankCredentials: "throw",
      unresolvedRefs: "throw",
    });
    const paths = {
      resolveTestData: (input) => g.resolveTestData({ field: input }),
      resolveRefs: async (input) => g.resolveRefs({ field: input }),
      resolveRandomPlaceholders: (input) => g.resolveRandomPlaceholders({ field: input }, "guard"),
      resolveNamedPlaceholders: (input) => g.resolveNamedPlaceholders({ field: input }, [], "g"),
      tokenAsKey: async (input) => g.resolveRefs({ [input]: "x" }),
    };
    const check = (row, message) => {
      if (!row.throws) return message === null ? null : `threw: ${message}`;
      if (message === null) return `resolved, expected it to throw naming ${row.throws}`;
      if (!message.includes(`references ${row.throws},`)) return `wrong token: ${message}`;
      if (!message.includes(row.says)) return `wrong explanation: ${message}`;
      return null;
    };
    for (const row of ROWS) {
      for (const [name, run] of Object.entries(paths)) {
        eq(
          `${t} ${wholeValueRefs} guard ${name}(${JSON.stringify(row.input)})`,
          check(row, await err(() => run(row.input))),
          null,
        );
      }
    }
    // resolveRef takes one token, so only whole-token inputs apply; it throws on any failed lookup.
    const RESOLVE_REF_OK = ["@users.validUser"];
    for (const row of ROWS.filter(({ input }) => /^@[\w.]+$/.test(input) && input !== "@.")) {
      const want = row.throws ?? (RESOLVE_REF_OK.includes(row.input) ? undefined : row.input);
      const says = row.says ?? (row.input.endsWith(".") ? TRAILING_DOT : CATALOG_MISS);
      eq(
        `${t} ${wholeValueRefs} guard resolveRef(${row.input})`,
        check({ ...row, throws: want, says }, await err(() => g.resolveRef(row.input))),
        null,
      );
    }
    const fns = {
      TD: (input) => g.resolveTestData({ field: input }),
      RR: async (input) => g.resolveRefs({ field: input }),
      RP: (input) => g.resolveRandomPlaceholders({ field: input }, "guard"),
      NP: (input) =>
        g.resolveNamedPlaceholders(
          { field: input },
          [{ name: "CODE", generator: "numbers", length: 3 }],
          "g",
        ),
    };
    for (const row of PLACEHOLDER_ROWS) {
      for (const [name, run] of Object.entries(fns)) {
        const want = row.ok.includes(name) ? {} : { throws: row.throws, says: CATALOG_MISS };
        eq(
          `${t} ${wholeValueRefs} placeholder ${name}(${JSON.stringify(row.input)})`,
          check({ input: row.input, ...want }, await err(() => run(row.input))),
          null,
        );
      }
    }
    // A zero-length fill leaves nothing before the "@", so it stays a boundary.
    eq(
      `${t} ${wholeValueRefs} zero-length {{RANDOM}}`,
      check(
        { throws: "@domain.com", says: CATALOG_MISS },
        await err(() => g.resolveRandomPlaceholders({ f: "{{RANDOM}}@domain.com" }, "z", 0)),
      ),
      null,
    );
    // A whole-value token and an inline one in the same data are named in one error.
    const mixed = await err(() => g.resolveTestData({ a: "@users.x", b: "see @roles.y" }));
    eq(
      `${t} ${wholeValueRefs} guard names whole-value and inline tokens together`,
      mixed?.includes("references @users.x, @roles.y, which"),
      true,
    );
    eq(`${t} ${wholeValueRefs} guard resolves`, await g.resolveTestData({ s: "@roles.siteUser" }), {
      s: "Site User",
    });
    const both = await err(() => g.resolveRefs({ a: "@users.x", b: "@roles.y", c: "@roles.z." }));
    eq(
      `${t} ${wholeValueRefs} guard names every token once`,
      both?.includes("references @users.x, @roles.y, which") &&
        both?.includes("references @roles.z., which"),
      true,
    );
  }
  eq(`${t} keep mode leaves resolveRef misses as text`, typed.resolveRef("@no.such"), "@no.such");
}

if (fails.length) {
  for (const f of fails) console.error("  ✗ " + f);
  console.error(`❌ ${fails.length} failed, ${pass} passed`);
  process.exit(1);
}
console.log(`✅ resolver: ${pass} checks passed (both modes × CJS + ESM)`);
