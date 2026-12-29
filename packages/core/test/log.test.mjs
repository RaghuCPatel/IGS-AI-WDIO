// The logger (subpath `@igs/mobile-core/log`, IGS review CW-013 / CW-014 / CW-015),
// against the built package (CJS + ESM). Run after `npm run build`.
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const cjs = require(path.join(ROOT, "dist", "log.js"));
const esm = await import(pathToFileURL(path.join(ROOT, "dist", "log.mjs")).href);

/** The lines written to console.log / warn / error while `fn` runs. */
function capture(fn) {
  const lines = [];
  const saved = { log: console.log, warn: console.warn, error: console.error };
  for (const k of ["log", "warn", "error"]) console[k] = (...a) => lines.push(a.join(" "));
  try {
    fn();
  } finally {
    Object.assign(console, saved);
  }
  return lines;
}

afterEach(() => {
  delete process.env.LOG_LEVEL;
  cjs.setLogContextProvider(undefined);
});

for (const [name, m] of [
  ["cjs", cjs],
  ["esm", esm],
]) {
  test(`${name}: the deprecated logInfo / logWarn / logError are gone (CW-014)`, () => {
    for (const k of ["logInfo", "logWarn", "logError"]) assert.equal(m[k], undefined, k);
    assert.equal(typeof m.log.info, "function");
  });

  test(`${name}: LOG_LEVEL is read at every call; an unknown value means info (CW-013)`, () => {
    assert.equal(capture(() => m.log.debug("hidden")).length, 0);
    process.env.LOG_LEVEL = "DEBUG";
    assert.equal(m.currentLogLevel(), "debug");
    assert.equal(capture(() => m.log.debug("shown")).length, 1);
    process.env.LOG_LEVEL = "error";
    assert.equal(capture(() => m.log.warn("hidden")).length, 0);
    process.env.LOG_LEVEL = "verbose";
    assert.equal(m.currentLogLevel(), "info");
    assert.equal(capture(() => m.log.info("shown")).length, 1);
  });

  test(`${name}: log.step and log.success follow LOG_LEVEL and carry time, level and context (AR165-023)`, () => {
    m.setLogContextProvider(() => "w1 PROJ-1-TC01");
    assert.match(
      capture(() => m.log.step("Sign in with token=abc"))[0],
      /^\[\d{4}-[^\]]+\] \[INFO\] \[w1 PROJ-1-TC01\] ={10} Sign in with token=•••••• ={10}$/,
    );
    assert.match(
      capture(() => m.log.success("saved"))[0],
      /\] \[INFO\] \[w1 PROJ-1-TC01\] ✓ saved$/,
    );
    for (const level of ["warn", "error"]) {
      process.env.LOG_LEVEL = level;
      assert.equal(capture(() => m.log.step("hidden")).length, 0, level);
      assert.equal(capture(() => m.log.success("hidden")).length, 0, level);
    }
  });

  test(`${name}: the context provider's text is on every line; a throwing one is ignored`, () => {
    m.setLogContextProvider(() => "w2 PROJ-16-TC05");
    const [line] = capture(() => m.log.info("hello"));
    assert.match(line, /^\[\d{4}-\d\d-\d\dT[^\]]+\] \[INFO\] \[w2 PROJ-16-TC05\] hello$/);
    m.setLogContextProvider(() => {
      throw new Error("outside a test");
    });
    assert.match(capture(() => m.log.warn("still written"))[0], /\] \[WARN\] still written$/);
    m.setLogContextProvider(undefined);
    assert.match(capture(() => m.log.error("no context"))[0], /\] \[ERROR\] no context$/);
  });

  test(`${name}: one provider for both builds (process-wide)`, () => {
    cjs.setLogContextProvider(() => "shared");
    assert.match(capture(() => esm.log.info("x"))[0], /\[shared\] x$/);
  });

  test(`${name}: secrets are masked in the message and in meta (CW-015)`, () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcDEF123_-";
    const [line] = capture(() =>
      m.log.info(`signed in; Authorization: Bearer abc.def-123 token=${jwt} password: hunter2`, {
        user: "vfe@example.com",
        password: "S3cret!",
        nested: { apiKey: "k-123", note: `jwt ${jwt}` },
        list: [{ token: "t" }],
        emptyPassword: "",
      }),
    );
    for (const secret of ["abc.def-123", jwt, "hunter2", "S3cret!", "k-123"]) {
      assert.ok(!line.includes(secret), `${secret} must not be in: ${line}`);
    }
    assert.match(line, /Bearer ••••••/);
    assert.match(line, /"password":"••••••"/);
    assert.match(line, /"apiKey":"••••••"/);
    assert.match(line, /"user":"vfe@example\.com"/);
    assert.match(line, /"emptyPassword":""/);
    assert.match(line, /"token":"••••••"/);
  });

  test(`${name}: ordinary words are not masked`, () => {
    const [line] = capture(() =>
      m.log.info("Wait for the password field; token list loaded; spinner gone", {
        pin: undefined,
      }),
    );
    assert.match(line, /Wait for the password field; token list loaded; spinner gone/);
  });

  test(`${name}: an Error as meta is written as its name and message, not {}`, () => {
    const [line] = capture(() => m.log.error("Save failed", new TypeError("boom")));
    assert.match(line, /Save failed \{"name":"TypeError","message":"boom"\}$/);
  });

  test(`${name}: a circular meta does not throw`, () => {
    const a = { name: "a" };
    a.self = a;
    assert.match(capture(() => m.log.info("loop", a))[0], /"self":"\[…\]"/);
  });
}
