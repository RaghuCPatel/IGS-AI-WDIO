// A small mobile app repo with the shared packages installed in node_modules under another
// package scope, one case per rule the impact map must get right:
//   static methods of a plain class                         UI.genericClick / UI.genericSetValue
//   a re-export across packages                             wdio/setup re-exports core's configureX
//   a module-level call in a utilities/ shim                configureX() in utilities/ui
//   a bare import resolved from tsconfig baseUrl             "utilities/ui" (no `paths` entry)
//   a factory is not its closures                           createResolver → getCred / getPass
//   a closure its function calls (not one it returns)       assertC's h() → assertA
//   overload signatures, a private top-level constant       ov(), CFG = assertD() used by assertE
//   only utilities/ shims are wiring                        the BF imports the PO directly
//   BFs are functions named execute…                        buildInput in executeHelpers.ts is not one
//   locators: a platform-keyed LOCATORS map, read through   LoginPage: this.L.email (getter),
//     a getter, a field assigned in the constructor, and    this.pw = this.L.password, a direct
//     directly; a flat map in a subclass; one without EI#   this.L.submit; AdminPage.ADMIN_LOCATORS
//   a Page Object singleton (`export default new X()`)      the BFs call LoginPage.submitAll()
//   a platform lookup in a field initializer                `private L = LOCATORS[getPlatform()]`
//   a PO method calling another                             submitAll → clickSubmit
//   code outside any unit                                   a beforeEach hook, a local helper doIt()
//   a closure passed as a callback                          passesClosure's [1].map(m) → leafCb
//   a closure destructured from a factory in a BF           const { check } = makeChecks()
//   a side-effect import of a hook file, a barrel           import "../../support/setup", support/index.ts
//   a pass-through `export { x }` of an imported name       pass/a.ts re-exports pass/b.ts's bx
//   a dynamic import                                        import("../../pass/dyn") in a test
//   a factory's closure renamed, returned, or read off
//   the call or a variable                                  mkRen, mkM, mk().aa(), api.bb()
//   test titles: [ST-1-TC01]: …, [TC001] …, T2113: …        a title with none of them is untitled
//   knowledge: a conflict, a not-ready test, a manual-only TC, free-text "Needed by",
//   story notes in app-knowledge.md §1 (the older layout: read, and warned about)
//   a fact quoting one expected value of a case that has two: no conflict (pageTitle)
//   conventions: a title with no ID, a locator with no // EI#, a platform mismatch, an inline `$("…")`
//   page escaping: a fact with "</script>", a non-ASCII letter and U+2028
import fs from "node:fs";
import path from "node:path";

const toolPkg = JSON.parse(
  fs.readFileSync(new URL("../../../package.json", import.meta.url), "utf8"),
);
/** A package URL from before a move: another host and org, and the tool's former repository name. */
const movedRepoUrl = `git+https://old-host.example/old-org/${toolPkg.formerRepositoryNames[0]}.git`;

/** U+2028 LINE SEPARATOR: valid in JSON, but must be escaped inside a <script>. */
export const LINE_SEPARATOR = String.fromCharCode(0x2028);

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const lines = (...l) => `${l.join("\n")}\n`;

/** A package installed at <app>/node_modules/<name>. `src: null` installs dist/ only. */
function installPackage(
  app,
  name,
  dirName,
  exportsMap,
  src,
  { repository = toolPkg.repository } = {},
) {
  const dir = path.join(app, "node_modules", ...name.split("/"));
  const exports = Object.fromEntries(
    Object.entries(exportsMap).map(([sub, distPath]) => [
      sub,
      { import: { default: `./dist/${distPath}.mjs` } },
    ]),
  );
  write(
    path.join(dir, "package.json"),
    JSON.stringify({
      name,
      version: "1.0.0",
      repository: { ...repository, directory: `packages/${dirName}` },
      exports,
    }),
  );
  write(path.join(dir, "dist", "index.mjs"), "export {};\n");
  for (const [file, text] of Object.entries(src ?? {})) write(path.join(dir, "src", file), text);
}

/**
 * Write the small app into `app` (emptied first).
 * @param {{ coreWithoutSrc?: boolean }} [opts] coreWithoutSrc: install core with dist/ but no src/
 */
export function writeSmallApp(app, { coreWithoutSrc = false } = {}) {
  fs.rmSync(app, { recursive: true, force: true });
  installPackage(
    app,
    "@other/core",
    "core",
    { "./resolve": "resolve", "./setup": "setup" },
    coreWithoutSrc
      ? null
      : {
          "resolve.ts": lines(
            "function helper(): string {",
            '  return "x";',
            "}",
            "",
            "export function createResolver() {",
            "  function getCred(): string {",
            "    return helper();",
            "  }",
            "  function getPass(): number {",
            "    return 1;",
            "  }",
            "  return { getCred, getPass };",
            "}",
          ),
          "setup.ts": "export function configureX(): void {}\n",
        },
  );
  installPackage(
    app,
    "@other/wdio",
    "wdio",
    { "./ui": "ui/index", "./setup": "setup", "./assert": "assert", "./platform": "platform" },
    {
      "ui/index.ts": lines(
        "export class UI {",
        "  static async genericClick(): Promise<void> {}",
        "  static async genericSetValue(): Promise<void> {}",
        "  static async genericSelectByValue(): Promise<void> {}",
        "  static async genericSelectCheckbox(): Promise<void> {}",
        "  static async genericMoveTo(): Promise<void> {}",
        "}",
      ),
      "setup.ts": 'export { configureX } from "@other/core/setup";\n',
      "platform.ts": lines(
        "export function getPlatform(): 'android' | 'ios' {",
        "  return 'android';",
        "}",
      ),
      "assert.ts": lines(
        "export function assertA(): void {}",
        "",
        "export function assertB(): void {",
        "  assertA();",
        "}",
        "",
        "export function assertC(): void {",
        "  const h = () => assertA();",
        "  h();",
        "}",
        "",
        "export function ov(x: string): void;",
        "export function ov(x: number): void;",
        "export function ov(x: unknown): void {",
        "  assertA();",
        "  void x;",
        "}",
        "",
        "export function assertD(): number {",
        "  return 1;",
        "}",
        "",
        "const CFG = assertD();",
        "",
        "export function assertE(): number {",
        "  return CFG;",
        "}",
        "",
        "export function leafCb(): number {",
        "  return 1;",
        "}",
        "",
        "export function passesClosure(): number[] {",
        "  const m = () => leafCb();",
        "  return [1].map(m);",
        "}",
        "",
        "export function leafLocal(): void {}",
        "",
        "export function makeChecks() {",
        "  function check(): void {",
        "    leafLocal();",
        "  }",
        "  return { check };",
        "}",
        "",
        "export function passLeaf(): void {}",
        "export function dynLeaf(): void {}",
        "export function leafRen(): void {}",
        "export function leafM(): void {}",
        "export function leafAa(): void {}",
        "export function leafBb(): void {}",
        "",
        "export function mkRen() {",
        "  function inner(): void {",
        "    leafRen();",
        "  }",
        "  return { gg: inner };",
        "}",
        "",
        "export function mkM() {",
        "  const mRet = () => leafM();",
        "  return mRet;",
        "}",
        "",
        "export function mk() {",
        "  function aa(): void {",
        "    leafAa();",
        "  }",
        "  function bb(): void {",
        "    leafBb();",
        "  }",
        "  return { aa, bb };",
        "}",
      ),
    },
    // The same repository before its move (host, org and name changed): still one set.
    { repository: { ...toolPkg.repository, url: movedRepoUrl } },
  );
  // Same layout, other repository: not the shared packages, so never read.
  installPackage(
    app,
    "@other/unrelated",
    "unrelated",
    { "./x": "x" },
    { "x.ts": "export const x = 1;\n" },
    { repository: { type: "git", url: "git+https://example.com/unrelated.git" } },
  );

  write(
    path.join(app, "package.json"),
    JSON.stringify({
      name: "small-app",
      dependencies: { "@other/core": "1.0.0", "@other/wdio": "1.0.0", "@other/unrelated": "1.0.0" },
    }),
  );
  write(
    path.join(app, "framework.config.json"),
    JSON.stringify({ utilitiesDir: "utilities", apps: [{ name: "X" }] }),
  );
  // `utilities/…` is a bare import with no `paths` entry: it resolves from baseUrl, as in the
  // real mobile repo.
  write(
    path.join(app, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        baseUrl: ".",
        paths: {
          "@X/pageObjects/*": ["apps/X/pageObjects/*"],
          "@X/businessFunction/*": ["apps/X/businessFunction/*"],
        },
      },
    }),
  );
  write(
    path.join(app, "utilities", "ui", "index.ts"),
    lines(
      'import { configureX } from "@other/wdio/setup";',
      "",
      "configureX();",
      "",
      'export * from "@other/wdio/ui";',
    ),
  );
  write(path.join(app, "utilities", "assert.ts"), 'export * from "@other/wdio/assert";\n');
  write(
    path.join(app, "utilities", "platform.ts"),
    'export { getPlatform } from "@other/wdio/platform";\n',
  );
  write(
    path.join(app, "utilities", "data.ts"),
    lines(
      'import { createResolver } from "@other/core/resolve";',
      "",
      "export const { getCred, getPass } = createResolver();",
    ),
  );

  const X = path.join(app, "apps", "X");
  write(
    path.join(X, "pageObjects", "login", "LoginPage.ts"),
    lines(
      'import { UI } from "utilities/ui";',
      'import { getPlatform } from "utilities/platform";',
      "",
      "const LOCATORS = {",
      "  android: {",
      "    email: '//*[@content-desc=\"Email\"]', // EI1",
      "    submit: '//android.widget.TextView[@text=\"SIGN IN\"]/..', // EI2",
      '    password: "(//android.widget.EditText)[2]", // EI3',
      "  },",
      "  ios: {",
      '    email: "~login_email", // EI1',
      '    submit: "~login_sign_in", // EI2',
      '    password: "~login_password", // EI3',
      "  },",
      "};",
      "",
      "export class LoginPage {",
      "  private L = LOCATORS[getPlatform()];",
      "  private pw: string;",
      "",
      "  constructor() {",
      "    this.pw = this.L.password;",
      "  }",
      "",
      "  get email() {",
      "    return $(this.L.email);",
      "  }",
      "",
      "  async fillEmail(): Promise<void> {",
      '    await UI.genericSetValue(this.email, "x");',
      "  }",
      "",
      "  async clickSubmit(): Promise<void> {",
      "    await UI.genericClick($(this.L.submit));",
      "  }",
      "",
      "  async submitAll(): Promise<void> {",
      "    await this.clickSubmit();",
      "  }",
      "",
      "  async fillPassword(): Promise<void> {",
      '    await UI.genericSetValue($(this.pw), "p");',
      "  }",
      "}",
      "",
      "export default new LoginPage();",
    ),
  );
  write(
    path.join(X, "pageObjects", "admin", "AdminPage.ts"),
    lines(
      'import { LoginPage } from "@X/pageObjects/login/LoginPage";',
      'import { UI } from "utilities/ui";',
      "",
      "const ADMIN_LOCATORS = {",
      '  banner: ".banner", // EI5',
      '  badge: ".badge",',
      "};",
      "",
      "const MIXED = {",
      "  android: {",
      '    toast: ".toast-android", // EI6',
      "  },",
      "  ios: {",
      '    toast: ".toast-ios", // EI7',
      "  },",
      "};",
      "",
      "export class AdminPage extends LoginPage {",
      "  get banner() {",
      "    return $(ADMIN_LOCATORS.banner);",
      "  }",
      "",
      "  async readBanner(): Promise<void> {",
      "    await UI.genericClick(this.banner);",
      "    void this.email;",
      "  }",
      "",
      "  async readToast(): Promise<void> {",
      "    await UI.genericClick($(MIXED.android.toast));",
      "  }",
      "",
      "  async clickBadge(): Promise<void> {",
      "    await UI.genericClick($(ADMIN_LOCATORS.badge));",
      "  }",
      "",
      "  async clickInline(): Promise<void> {",
      '    await $(".x").click();',
      "  }",
      "",
      "  async clickNamed(name: string): Promise<void> {",
      '    await $(`//*[@text="${name}"]`).click();',
      "  }",
      "}",
      "",
      "export default new AdminPage();",
    ),
  );
  write(
    path.join(X, "businessFunction", "loginBusinessFunction", "executeHelpers.ts"),
    lines("export function buildInput(): string {", '  return "";', "}"),
  );
  write(
    path.join(X, "businessFunction", "loginBusinessFunction", "login.ts"),
    lines(
      'import LoginPage from "@X/pageObjects/login/LoginPage";',
      "",
      "export async function executeLogin(): Promise<void> {",
      "  await LoginPage.submitAll();",
      "}",
      "",
      "export async function executeFill(): Promise<void> {",
      "  await LoginPage.fillEmail();",
      "}",
      "",
      "export async function executePassword(): Promise<void> {",
      "  await LoginPage.fillPassword();",
      "}",
    ),
  );
  write(
    path.join(X, "businessFunction", "loginBusinessFunction", "helper.ts"),
    lines(
      'import { LoginPage } from "@X/pageObjects/login/LoginPage";',
      "",
      "function doIt(p: LoginPage): Promise<void> {",
      "  return p.fillEmail();",
      "}",
      "",
      "export async function executeViaHelper(): Promise<void> {",
      "  await doIt(new LoginPage());",
      "}",
    ),
  );
  write(
    path.join(X, "businessFunction", "adminBusinessFunction", "admin.ts"),
    lines(
      'import AdminPage from "@X/pageObjects/admin/AdminPage";',
      "",
      "export async function executeAdmin(): Promise<void> {",
      "  await AdminPage.readBanner();",
      "}",
    ),
  );
  write(
    path.join(X, "test", "specs", "login", "login.spec.ts"),
    lines(
      'import { executeFill, executeLogin, executePassword } from "@X/businessFunction/loginBusinessFunction/login";',
      'import { getCred, getPass } from "utilities/data";',
      'import { assertB } from "utilities/assert";',
      "",
      'describe("login", () => {',
      '  it("[ST-1-TC01]: Logs in.", async () => {',
      "    getCred();",
      "    await executeLogin();",
      "    assertB();",
      "  });",
      "",
      '  it("[ST-1-TC02]: Fills the email.", async () => {',
      "    getPass();",
      "    await executeFill();",
      "  });",
      "",
      '  it("a test with no test case ID", async () => {',
      "    await executeFill();",
      "  });",
      "",
      '  it.skip("[ST-3-TC07]: Types the password.", async () => {',
      "    await executePassword();",
      "  });",
      "});",
    ),
  );
  write(
    path.join(X, "test", "specs", "login", "hooks.spec.ts"),
    lines(
      'import { executeViaHelper } from "@X/businessFunction/loginBusinessFunction/helper";',
      'import { assertC } from "utilities/assert";',
      "",
      'describe("hooks", () => {',
      "  beforeEach(async () => {",
      "    await executeViaHelper();",
      "  });",
      "",
      '  it("[ST-1-TC04]: Runs after the hook.", async () => {',
      "    assertC();",
      "  });",
      "});",
    ),
  );
  write(
    path.join(X, "test", "specs", "admin", "admin.spec.ts"),
    lines(
      'import { executeAdmin } from "@X/businessFunction/adminBusinessFunction/admin";',
      'import { assertE, ov } from "utilities/assert";',
      "",
      'it("[ST-1-TC05]: Reads the banner.", async () => {',
      "  await executeAdmin();",
      "  ov(1);",
      "  assertE();",
      "});",
    ),
  );
  // The master prompt's own title forms: `T2113: … @App` and the WebdriverIO `[TC001]` token.
  write(
    path.join(X, "test", "specs", "forms", "forms.spec.ts"),
    lines(
      'import { executeFill } from "@X/businessFunction/loginBusinessFunction/login";',
      "",
      'describe("forms", () => {',
      '  it("T2113: Fills the form. @X", async () => {',
      "    await executeFill();",
      "  });",
      "",
      '  it("[TC001] Opens the app", async () => {',
      "    await executeFill();",
      "  });",
      "});",
    ),
  );
  // A shared hook loaded by a side-effect import, and a constant reached through a barrel.
  write(
    path.join(X, "support", "setup.ts"),
    lines(
      'import { UI } from "utilities/ui";',
      "",
      "beforeEach(async () => {",
      "  await UI.genericSelectCheckbox();",
      "});",
    ),
  );
  write(
    path.join(X, "support", "hover.ts"),
    lines(
      'import { UI } from "utilities/ui";',
      "",
      "export const DEFAULT_MOVE = UI.genericMoveTo;",
    ),
  );
  write(path.join(X, "support", "index.ts"), 'export * from "./hover";\n');
  write(
    path.join(X, "businessFunction", "checksBusinessFunction", "checks.ts"),
    lines(
      'import { makeChecks } from "utilities/assert";',
      "",
      "export async function executeChecks(): Promise<void> {",
      "  const { check } = makeChecks();",
      "  check();",
      "}",
    ),
  );
  write(
    path.join(X, "test", "specs", "extra", "extra.spec.ts"),
    lines(
      'import "../../../support/setup";',
      'import { executeChecks } from "@X/businessFunction/checksBusinessFunction/checks";',
      'import { passesClosure } from "utilities/assert";',
      'import { DEFAULT_MOVE } from "../../../support";',
      "",
      'it("[ST-1-TC06]: Extras.", async () => {',
      "  await executeChecks();",
      "  passesClosure();",
      "  void DEFAULT_MOVE;",
      "});",
    ),
  );
  // A plain `export { bx }` of an imported name (a pass-through, no module specifier), a
  // dynamic import, and the forms a factory's closure is reached by.
  write(
    path.join(X, "pass", "b.ts"),
    lines(
      'import { passLeaf } from "utilities/assert";',
      "",
      "passLeaf();",
      "",
      "export function bx(): void {}",
    ),
  );
  write(path.join(X, "pass", "a.ts"), lines('import { bx } from "./b";', "", "export { bx };"));
  write(
    path.join(X, "pass", "dyn.ts"),
    lines('import { dynLeaf } from "utilities/assert";', "", "dynLeaf();"),
  );
  write(
    path.join(X, "test", "specs", "more", "more.spec.ts"),
    lines(
      'import { mk, mkM, mkRen } from "utilities/assert";',
      'import { bx } from "../../../pass/a";',
      "",
      'it("[ST-2-TC01]: Pass-through re-export.", async () => {',
      "  bx();",
      "});",
      "",
      'it("[ST-2-TC02]: Renamed closure.", async () => {',
      "  const { gg } = mkRen();",
      "  gg();",
      "});",
      "",
      'it("[ST-2-TC03]: Returned function.", async () => {',
      "  const f = mkM();",
      "  f();",
      "});",
      "",
      'it("[ST-2-TC04]: Chained call.", async () => {',
      "  mk().aa();",
      "});",
      "",
      'it("[ST-2-TC05]: Object, then a member.", async () => {',
      "  const api = mk();",
      "  api.bb();",
      "});",
      "",
      'it("[ST-2-TC06]: Dynamic import.", async () => {',
      '  await import("../../../pass/dyn");',
      "});",
    ),
  );
  write(
    path.join(X, "data", "login.json"),
    JSON.stringify({
      scenarios: [{ id: "ST-1-TC01", expect: { message: "Welcome back", pageTitle: "Sign In" } }],
    }),
  );
  const art = path.join(X, "test-artifacts", "ST-1");
  write(path.join(art, "story.md"), "# ST-1 · Login\n");
  write(path.join(art, "ST-1.md"), "# the Jira story mirror, not a test case\n");
  write(path.join(art, "test-plan.md"), "# a plan, not a test case\n");
  for (const [tc, title, candidate] of [
    ["TC01", "Logs in", "Yes"],
    ["TC02", "Fills the email", "Yes"],
    ["TC03", "Manual check", "N/A"],
    ["TC04", "After the hook", "Yes"],
    ["TC05", "Reads the banner", "Yes"],
    ["TC06", "Extras", "Yes"],
  ]) {
    // TC01–TC03 in test-cases/ (current layout), TC04–TC06 flat (older stories): both are read.
    write(
      path.join(tc <= "TC03" ? path.join(art, "test-cases") : art, `ST-1-${tc}.md`),
      `# ST-1-${tc} · ${title}\n\n**Automation Candidate:** \`${candidate}\`\n`,
    );
  }
  // Zephyr-style case IDs, as the mobile templates name them.
  const forms = path.join(X, "test-artifacts", "ST-3");
  write(path.join(forms, "story.md"), "# ST-3 · Forms\n");
  write(
    path.join(forms, "T2113.md"),
    "# T2113 · Fills the form\n\n**Automation Candidate:** `Yes`\n",
  );
  write(
    path.join(forms, "test-cases", "TC001.md"),
    "# TC001 · Opens the app\n\n**Automation Candidate:** `Yes`\n",
  );
  write(path.join(forms, "T2113-notes.md"), "# notes on T2113, not a test case\n");
  write(
    path.join(X, "app-knowledge.md"),
    lines(
      "# X · App knowledge",
      "",
      "## 1. Story notes (newest first)",
      "",
      "### ST-1 — Login",
      "",
      "#### Open questions",
      "",
      "| # | Question | Asked | Answer | → CL |",
      "| - | - | - | - | - |",
      "| 1 | Is it right? | — | | |",
      "",
      "## 2. Shared preconditions (setup recipes)",
      "",
      "### PRE-01 — Account",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      "| **Needs first** | — |",
      "| **Needed by** | every test that logs in |",
      "| **Status** | observed |",
      "",
      "### PRE-02 — Mailbox",
      "",
      "| Field | Value |",
      "| ----- | ----- |",
      "| **Needs first** | PRE-01 |",
      "| **Needed by** | ST-1 TC02, T2113 |",
      "| **Status** | question |",
      "",
      "## 3. How the app behaves (by screen or feature)",
      "",
      "### Login screen",
      "",
      "| Fact | Status | Source |",
      "| ---- | ------ | ------ |",
      '| After login the app shows "Hello there, user" | observed | ST-1 TC01 live run |',
      '| After login the banner says "Welcome back" | observed | ST-1 TC01 live run |',
      `| Shows "</script><b>café</b>" then${LINE_SEPARATOR}a line separator | observed | general |`,
    ),
  );
}
