/**
 * A lock file next to a log, so two writers that rewrite or de-duplicate against the same log
 * (the Claude Code import, the re-pricer) never run at once. Internal — not a package entry point.
 */
import fs from "node:fs";
import path from "node:path";

/** A lock older than this is stale whatever its PID says (the PID may have been reused). */
const MAX_LOCK_AGE_MS = 60 * 60 * 1000;
/** A lock this new with no readable PID yet is still being written by its owner. */
const NEW_LOCK_GRACE_MS = 10 * 1000;

/**
 * Runs `fn` while holding `<file>.lock`. A lock left behind by a run that died (Ctrl+C, a kill,
 * a power cut skip the clean-up) is taken over: its process no longer exists, or it is over an
 * hour old. A lock held by a live run makes this throw, without running `fn`.
 */
export function withFileLock<T>(file: string, fn: () => T): T {
  const lock = `${file}.lock`;
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const fd = acquire(lock);
  try {
    fs.writeSync(fd, `${process.pid} ${new Date().toISOString()}\n`);
    return fn();
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lock, { force: true });
  }
}

function acquire(lock: string): number {
  for (let attempt = 0; ; attempt++) {
    try {
      return fs.openSync(lock, "wx");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (attempt > 0 || !isStale(lock)) {
        throw new Error(
          `${lock} is held by another run that is still going. Wait for it to finish; if you are sure none is running, delete the lock file.`,
        );
      }
      fs.rmSync(lock, { force: true });
    }
  }
}

/** Whether the run that wrote `lock` is gone: its process doesn't exist, or the lock is too old. */
function isStale(lock: string): boolean {
  let text: string;
  let age: number;
  try {
    text = fs.readFileSync(lock, "utf8");
    age = Date.now() - fs.statSync(lock).mtimeMs;
  } catch {
    return false; // It vanished or can't be read: let the retry decide.
  }
  if (age > MAX_LOCK_AGE_MS) return true;
  const pid = Number(text.split(/\s+/)[0]);
  if (!Number.isInteger(pid) || pid <= 0) return age > NEW_LOCK_GRACE_MS;
  try {
    process.kill(pid, 0); // Signal 0 only checks that the process exists.
    return false;
  } catch (e) {
    // EPERM: it exists but belongs to someone else, so it is alive.
    return (e as NodeJS.ErrnoException).code === "ESRCH";
  }
}
