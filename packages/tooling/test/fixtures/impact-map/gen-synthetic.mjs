// Generates a synthetic mobile app repo shaped like a real consumer (Page Objects with a
// platform-keyed LOCATORS map and `// EI#` comments, read through getters; singleton exports;
// Business Functions; Mocha specs with [STORY-TCnn] titles; test-artifacts; data JSON;
// app-knowledge.md with PRE recipes and planted conflicts), plus the ground truth the impact map
// must reproduce exactly. Deterministic (seeded); written at test time, never committed.
//
// The app imports the shared packages through utilities/ shims like a real consumer: a UICommands
// re-export, a named assert re-export, a platform helper re-export, and a resolver shim that
// destructures the closures of the resolver factory. Package names are read from this repo, so
// no package scope is written here.
import fs from "node:fs";
import path from "node:path";

const APP = "SynthApp";
const AREAS = [
  "Visits",
  "Forms",
  "Subjects",
  "Sites",
  "Queries",
  "Signatures",
  "Randomization",
  "Dosing",
  "AdverseEvents",
  "Medications",
  "LabResults",
  "Vitals",
  "Consent",
  "Eligibility",
  "Schedules",
  "Reports",
  "Exports",
  "Imports",
  "Users",
  "Roles",
  "Audit",
  "Notifications",
  "Devices",
  "Diaries",
  "Payments",
  "Shipments",
  "Inventory",
  "Monitoring",
  "Closeout",
  "Dashboard",
];
/** PO method verb → the shared UICommands call it makes. */
const ACTIONS = {
  enter: "genericSetValue",
  click: "genericClick",
  read: "genericGetText",
  isVisible: "genericIsDisplayed",
  waitFor: "genericWaitForDisplayed",
};
const ASSERTS = ["assertToBe", "assertTextEqualsDirectly", "assertToBeTruthy"];

/** mulberry32: a small seeded PRNG, so every run generates the same app. */
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const choice = (arr) => arr[Math.floor(next() * arr.length)];
  const sample = (arr, k) => {
    const pool = [...arr];
    const out = [];
    for (let i = 0; i < k && pool.length; i++)
      out.push(pool.splice(Math.floor(next() * pool.length), 1)[0]);
    return out;
  };
  return { next, int, choice, sample };
}

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const lc = (s) => s[0].toLowerCase() + s.slice(1);
const pad2 = (n) => String(n).padStart(2, "0");

/**
 * Write the synthetic app into `out` (emptied first).
 * @param {string} out
 * @param {{ webCommon: string, stories?: number }} opts webCommon: this repo's root (the shared packages)
 * @returns ground truth: tests per locator / PO method / BF / web-common function, planted
 *   conflicts, not-ready tests (test → PRE IDs), manual-only TCs
 */
export function generateSynthetic(out, { webCommon, stories: nStories = 180 }) {
  const rnd = rng(20261008);
  const pkgName = (dir) =>
    JSON.parse(fs.readFileSync(path.join(webCommon, "packages", dir, "package.json"), "utf8")).name;
  const core = pkgName("core");
  const wd = pkgName("wdio");

  fs.rmSync(out, { recursive: true, force: true });
  const appDir = path.join(out, "apps", APP);

  // ── repo setup and utilities/ shims ────────────────────────────────────────────────────
  write(
    path.join(out, "package.json"),
    JSON.stringify(
      { name: "synthetic-app", private: true, dependencies: { [core]: "*", [wd]: "*" } },
      null,
      2,
    ),
  );
  write(
    path.join(out, "framework.config.json"),
    JSON.stringify({ utilitiesDir: "utilities", apps: [{ name: APP }] }, null, 2),
  );
  write(
    path.join(out, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          baseUrl: ".",
          paths: {
            ...Object.fromEntries(
              ["businessFunction", "pageObjects", "data"].map((k) => [
                `@${APP}/${k}/*`,
                [`apps/${APP}/${k}/*`],
              ]),
            ),
          },
        },
      },
      null,
      2,
    ),
  );
  write(
    path.join(out, "utilities", "web", "uiCommands.ts"),
    `export { UICommands } from "${wd}";\n`,
  );
  write(
    path.join(out, "utilities", "web", "assertCommands.ts"),
    `export { assertToBe, assertTextEqualsDirectly, assertToBeTruthy } from "${wd}";\n`,
  );
  write(
    path.join(out, "utilities", "utils", "PlatformHelper.ts"),
    `export { getPlatform } from "${wd}";\n`,
  );
  write(
    path.join(out, "utilities", "config", "testEnvironment.ts"),
    `export const TEST_USERS = { user: "USER_EMAIL" };\nexport const TEST_USER_PASSWORDS = { user: "USER_PASSWORD" };\n` +
      `export const TEST_PROFILES = {};\nexport const EMAIL_DOMAIN = "example.com";\n`,
  );
  write(
    path.join(out, "utilities", "config", "resolveTestData.ts"),
    `import { createTestDataResolver } from "${core}/resolveTestData";\n` +
      `import { TEST_PROFILES, TEST_USERS, TEST_USER_PASSWORDS, EMAIL_DOMAIN } from "utilities/config/testEnvironment";\n\n` +
      `export const {\n  resolveTestData,\n  getUserCredential,\n  getUserPassword,\n} = createTestDataResolver({\n` +
      `  catalog: { users: TEST_USERS },\n  profiles: TEST_PROFILES,\n  users: TEST_USERS,\n  userPasswords: TEST_USER_PASSWORDS,\n` +
      `  emailDomain: EMAIL_DOMAIN,\n  wholeValueRefs: "text",\n  blankCredentials: "throw",\n  unresolvedRefs: "throw",\n});\n`,
  );

  const truth = {
    locatorTests: {},
    methodTests: {},
    bfTests: {},
    wcTests: {},
    conflicts: [],
    notReady: {},
    manualOnly: [],
  };
  const methodLocs = {};
  const methodWc = {};
  const bfMethods = {};
  const testBfs = {};
  const testWc = {};
  const posByArea = {};
  let ei = 0;

  // ── Page Objects: 2 per area, 25 locators + 25 methods each ────────────────────────────
  // Each class has a platform-keyed LOCATORS map (`// EI#` beside every name, both platforms),
  // `private L = LOCATORS[getPlatform()]`, a getter per locator and `export default new Class()`.
  for (const area of AREAS) {
    posByArea[area] = [];
    for (const k of [1, 2]) {
      const cls = `${area}Page${k}`;
      const fields = Array.from({ length: 25 }, (_, i) => `${lc(area)}F${i}`);
      const tag = Object.fromEntries(fields.map((f) => [f, ++ei]));
      const selector = (platform, f) =>
        platform === "ios"
          ? `~${area.toLowerCase()}-${k}-${f.toLowerCase()}`
          : `//*[@content-desc='${area.toLowerCase()}-${k}-${f.toLowerCase()}']`;
      const sel = (platform) =>
        fields.map((f) => `    ${f}: ${JSON.stringify(selector(platform, f))}, // EI${tag[f]}`);
      const lines = [
        'import { UICommands } from "utilities/web/uiCommands";',
        'import { getPlatform } from "utilities/utils/PlatformHelper";',
        "",
        "const LOCATORS = {",
        "  android: {",
        ...sel("android"),
        "  },",
        "  ios: {",
        ...sel("ios"),
        "  },",
        "};",
        "",
        `export class ${cls} {`,
        "  private L = LOCATORS[getPlatform()];",
        "",
        ...fields.flatMap((f) => [`  get ${f}() {`, `    return $(this.L.${f});`, "  }", ""]),
      ];
      const methods = [];
      for (let i = 0; i < 25; i++) {
        const verb = rnd.choice(Object.keys(ACTIONS));
        const used = rnd.sample(fields, rnd.choice([1, 1, 1, 2]));
        const name = `${verb}${area}${k}Item${i}`;
        const call = ACTIONS[verb];
        const body = used.map((f, j) => {
          const args =
            call === "genericSetValue"
              ? `this.${f}, value, "${name}"`
              : call === "genericWaitForDisplayed"
                ? `this.${f}, 15000, "${name}"`
                : `this.${f}, "${name}"`;
          const ret = (verb === "read" || verb === "isVisible") && j === used.length - 1;
          return `    ${ret ? "return await" : "await"} UICommands.${call}(${args});`;
        });
        const sig = verb === "enter" ? "value: string" : "";
        const type = verb === "read" ? "string" : verb === "isVisible" ? "boolean" : "void";
        lines.push(
          "  /**",
          `   * ${verb} on ${area} item ${i}.`,
          "   */",
          `  async ${name}(${sig}): Promise<${type}> {`,
          ...body,
          "  }",
          "",
        );
        methodLocs[`${cls}.${name}`] = used.map((f) => `${cls}.${f}`);
        methodWc[`${cls}.${name}`] = call;
        methods.push(name);
      }
      lines.push("}", "", `export default new ${cls}();`);
      write(
        path.join(appDir, "pageObjects", area.toLowerCase(), `${cls}.ts`),
        `${lines.join("\n")}\n`,
      );
      posByArea[area].push([cls, methods]);
    }
  }
  // ── Business Functions: 17 per area, one per file ──────────────────────────────────────
  const bfsByArea = {};
  for (const area of AREAS) {
    bfsByArea[area] = [];
    for (let j = 0; j < 17; j++) {
      const bf = `execute${area}Flow${j}`;
      const picks = rnd.sample(posByArea[area], rnd.choice([1, 1, 2]));
      const calls = picks.flatMap(([cls, methods]) =>
        rnd.sample(methods, rnd.int(2, 4)).map((m) => [cls, m]),
      );
      const text =
        picks
          .map(
            ([cls]) => `import ${cls} from "@${APP}/pageObjects/${area.toLowerCase()}/${cls}";\n`,
          )
          .join("") +
        `\nexport type ${bf.slice(7)}Output = { value: string; message: string };\n\n` +
        `/**\n * ${bf}.\n */\nexport async function ${bf}(input: { value: string }): Promise<${bf.slice(7)}Output> {\n` +
        calls
          .map(
            ([cls, m]) => `  await ${cls}.${m}(${m.startsWith("enter") ? "input.value" : ""});\n`,
          )
          .join("") +
        `  return { value: input.value, message: "${bf} done" };\n}\n`;
      write(
        path.join(
          appDir,
          "businessFunction",
          `${area.toLowerCase()}BusinessFunction`,
          `${lc(bf)}.ts`,
        ),
        text,
      );
      bfMethods[bf] = calls.map(([cls, m]) => `${cls}.${m}`);
      bfsByArea[area].push(bf);
    }
  }
  // ── stories: specs, data, manual TCs ───────────────────────────────────────────────────
  const stories = [];
  for (let s = 1; s <= nStories; s++) {
    const sid = `SYN-${s}`;
    const area = AREAS[(s - 1) % AREAS.length];
    const tcs = [];
    const tests = [];
    const scenarios = [];
    const nTc = rnd.int(6, 14);
    for (let t = 1; t <= nTc; t++) {
      const mtc = `${sid}-TC${pad2(t)}`;
      const manual = rnd.next() < 0.1;
      tcs.push([mtc, manual]);
      if (manual) {
        truth.manualOnly.push(mtc);
        continue;
      }
      const pool = [
        ...bfsByArea[area],
        ...(rnd.next() < 0.15 ? rnd.sample(bfsByArea[rnd.choice(AREAS)], 1) : []),
      ];
      const usedBfs = rnd.sample([...new Set(pool)], rnd.int(1, 3));
      const usedAsserts = rnd.sample(ASSERTS, rnd.int(1, 2));
      const cred = rnd.next() < 0.2;
      scenarios.push({
        id: mtc,
        description: `${sid} case ${t}`,
        value: "v{{RANDOM}}",
        expect: { message: `${area} message ${s}-${t}` },
      });
      tests.push(
        [
          `  it("[${mtc}]: ${area} scenario ${t} of ${sid}. @${APP}", async () => {`,
          `    const scenario = scenarios.find((x) => x.id === "${mtc}");`,
          `    if (!scenario) throw new Error("Scenario ${mtc} not found");`,
          ...(cred ? ['    const email = getUserCredential("user");'] : []),
          ...usedBfs.map((b, n) => `    const r${n} = await ${b}({ value: scenario.value });`),
          ...usedAsserts.map(
            (a) => `    await ${a}(r0.message, scenario.expect.message, "${a} check");`,
          ),
          "  });",
        ].join("\n"),
      );
      testBfs[mtc] = usedBfs;
      testWc[mtc] = [...usedAsserts, ...(cred ? ["getUserCredential"] : [])];
    }
    const storyBfs = [...new Set(tcs.flatMap(([m]) => testBfs[m] ?? []))].sort();
    const imports = [
      `import { ${ASSERTS.join(", ")} } from "utilities/web/assertCommands";`,
      'import { getUserCredential } from "utilities/config/resolveTestData";',
      `import scenarioData from "@${APP}/data/${area.toLowerCase()}/${sid.toLowerCase()}.json";`,
      ...storyBfs.map((b) => {
        const bArea = AREAS.find((a) => b.startsWith(`execute${a}Flow`));
        return `import { ${b} } from "@${APP}/businessFunction/${bArea.toLowerCase()}BusinessFunction/${lc(b)}";`;
      }),
    ];
    write(
      path.join(appDir, "test", "specs", area.toLowerCase(), `${sid.toLowerCase()}.spec.ts`),
      `${imports.join("\n")}\n\nconst scenarios = scenarioData.scenarios;\n\ndescribe("${APP} - ${area} - ${sid}", () => {\n${tests.join("\n\n")}\n});\n`,
    );
    write(
      path.join(appDir, "data", area.toLowerCase(), `${sid.toLowerCase()}.json`),
      JSON.stringify({ scenarios }, null, 2),
    );
    const art = path.join(appDir, "test-artifacts", sid);
    write(path.join(art, "story.md"), `# ${sid} · ${area} story ${s}\n\n**Status:** synthetic\n`);
    for (const [mtc, manual] of tcs) {
      write(
        path.join(art, "test-cases", `${mtc}.md`),
        `# ${mtc} · ${area} case ${mtc.slice(-2)}\n\n**Automation Candidate:** \`${manual ? "N/A" : "Yes"}\`\n`,
      );
    }
    stories.push({ sid, area, automated: tcs.filter(([, m]) => !m).map(([m]) => m), scenarios });
  }

  // ── app-knowledge.md: notes, 20 PRE recipes, facts with planted conflicts ──────────────
  const ak = [`# ${APP} · App knowledge`, "", "## 1. Story notes (newest first)", ""];
  for (const { sid, area } of rnd.sample(stories, 40)) {
    const nq = rnd.int(0, 3);
    ak.push(
      `### ${sid} — ${area} notes`,
      "",
      "#### Story vs app",
      "",
      "| # | AC / part | Story says | App does | Status | Confirmed by | → CL |",
      "| - | - | - | - | - | - | - |",
      "| 1 | AC1 | x | y | observed | — | |",
      "",
      "#### Open questions",
      "",
      "| # | Question | Asked | Answer | → CL |",
      "| - | - | - | - | - |",
      ...Array.from({ length: nq }, (_, q) => `| ${q + 1} | Question ${q + 1}? | — | | |`),
      "",
    );
  }
  ak.push("## 2. Shared preconditions (setup recipes)", "");
  const allTests = stories.flatMap((s) => s.automated);
  for (let i = 1; i <= 20; i++) {
    const status = i % 4 === 0 ? "question" : "observed";
    const targets = rnd.sample(allTests, rnd.int(3, 25));
    const byStory = new Map();
    for (const m of [...targets].sort()) {
      const [sid, tc] = m.split("-TC");
      if (!byStory.has(sid)) byStory.set(sid, []);
      byStory.get(sid).push(`TC${tc}`);
    }
    const free = i === 3 || i === 7;
    const needed = free
      ? "every test that logs in"
      : [...byStory].map(([sid, list]) => `${sid} ${list.join("/")}`).join(", ");
    ak.push(
      `### PRE-${pad2(i)} — Recipe ${i}`,
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      `| **Needs first** | ${i > 1 ? `PRE-${pad2(i - 1)}` : "—"} |`,
      `| **Needed by** | ${needed} |`,
      `| **Status** | ${status} |`,
      "",
    );
    if (status === "question" && !free)
      for (const m of targets) (truth.notReady[m] ??= []).push(`PRE-${pad2(i)}`);
  }
  ak.push("## 3. How the app behaves (by screen or feature)", "");
  const byArea = {};
  for (const { sid, area, scenarios } of stories)
    for (const sc of scenarios) (byArea[area] ??= []).push([sid, sc]);
  for (const area of AREAS.slice(0, 20)) {
    ak.push(`### ${area} screen`, "", "| Fact | Status | Source |", "| ---- | ------ | ------ |");
    for (const [sid, sc] of rnd.sample(byArea[area], 3)) {
      const shown = rnd.next() < 0.3 ? `${area} banner differs ${sc.id}` : sc.expect.message;
      if (shown !== sc.expect.message) truth.conflicts.push(sc.id);
      ak.push(
        `| After the step the app shows "${shown}" | observed | ${sid} TC${sc.id.slice(-2)} live run |`,
      );
    }
    ak.push("");
  }
  write(path.join(appDir, "app-knowledge.md"), `${ak.join("\n")}\n`);

  // ── ground truth ───────────────────────────────────────────────────────────────────────
  const add = (map, key, values) => {
    map[key] ??= new Set();
    for (const v of values) map[key].add(v);
  };
  const testsOfBf = {};
  for (const [m, bs] of Object.entries(testBfs)) for (const b of bs) add(testsOfBf, b, [m]);
  const testsOfMethod = {};
  for (const [b, ms] of Object.entries(bfMethods))
    for (const m of ms) add(testsOfMethod, m, testsOfBf[b] ?? []);
  const testsOfLoc = {};
  for (const [m, locs] of Object.entries(methodLocs))
    for (const l of locs) add(testsOfLoc, l, testsOfMethod[m] ?? []);
  const wc = {};
  for (const [m, call] of Object.entries(methodWc)) add(wc, call, testsOfMethod[m] ?? []);
  // Every Page Object class reads `LOCATORS[getPlatform()]` in a field initializer, which runs for
  // each of its methods: getPlatform reaches every test that goes through any Page Object.
  for (const m of Object.keys(methodWc)) add(wc, "getPlatform", testsOfMethod[m] ?? []);
  for (const [m, calls] of Object.entries(testWc)) for (const c of calls) add(wc, c, [m]);
  const sorted = (set) => [...(set ?? [])].sort();
  for (const b of Object.keys(bfMethods)) truth.bfTests[b] = sorted(testsOfBf[b]);
  for (const m of Object.keys(methodLocs)) truth.methodTests[m] = sorted(testsOfMethod[m]);
  for (const locs of Object.values(methodLocs))
    for (const l of locs) truth.locatorTests[l] = sorted(testsOfLoc[l]);
  for (const [k, v] of Object.entries(wc)) truth.wcTests[k] = sorted(v);
  for (const k of Object.keys(truth.notReady)) truth.notReady[k].sort();
  truth.conflicts.sort();
  return truth;
}
