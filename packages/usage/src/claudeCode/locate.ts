/**
 * Claude Code import: where the transcripts are (projects folder, slugs, worktrees) and which
 * skills a repo has. Part of `@igs/mobile-usage` (split out of claudeCode.ts for CW-020; import from there).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { isInside, longPath, transcriptCwd } from "./internal";

/** Claude Code's projects folder: `<config dir>/projects`. */
export function claudeCodeProjectsDir(configDir?: string): string {
  const base = configDir ?? process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude");
  return path.join(base, "projects");
}

/** The folder name Claude Code uses for a project: every non-alphanumeric character becomes `-`. */
export function claudeCodeProjectSlug(projectDir: string): string {
  return path.resolve(projectDir).replace(/[^A-Za-z0-9]/g, "-");
}

/**
 * The transcript folders of `projectDir`: its own, plus those of sessions started in a folder
 * inside it (a subfolder, or a worktree under `.claude/worktrees/`). Slugs are lossy — a sibling
 * `repo-old` starts like `repo`, and `my.repo` has the same slug as `my-repo` — so a folder is
 * kept only when its transcripts' working directory is inside `projectDir`; an exact-slug folder
 * whose transcripts record no working directory is kept. On Windows the name match ignores case,
 * because the same folder can be recorded as `c:\…` by one client and `C:\…` by another.
 */
export function findClaudeCodeTranscriptDirs(projectDir: string, configDir?: string): string[] {
  const root = claudeCodeProjectsDir(configDir);
  if (!fs.existsSync(root)) return [];
  const project = path.resolve(projectDir);
  const fold = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
  const slug = fold(claudeCodeProjectSlug(project));
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => {
      if (!d.isDirectory()) return false;
      const name = fold(d.name);
      const exact = name === slug;
      if (!exact && !name.startsWith(`${slug}-`)) return false;
      const cwd = transcriptCwd(path.join(root, d.name));
      return cwd === null ? exact : isInside(project, cwd);
    })
    .map((d) => path.join(root, d.name))
    .sort();
}

/**
 * Every working tree of the git repo holding `dir`: its main checkout first, then each linked
 * worktree (`git worktree add`), as `git worktree list --porcelain` names them. A bare entry is
 * left out. Returns `[]` when `dir` is not in a git repo or git is not installed; never throws.
 */
export function gitWorktreeDirs(dir: string): string[] {
  let out: string;
  try {
    out = execFileSync("git", ["worktree", "list", "--porcelain"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    });
  } catch {
    return [];
  }
  const dirs: string[] = [];
  for (const block of out.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const head = lines.find((l) => l.startsWith("worktree "));
    if (head && !lines.includes("bare")) dirs.push(path.resolve(head.slice("worktree ".length)));
  }
  return dirs;
}

/**
 * The transcript folders of `projectDir` and of every other working tree of the same repo (its
 * main checkout and linked worktrees, from {@link gitWorktreeDirs} unless `worktreeDirs` is
 * given). A story worked in a linked worktree leaves its sessions under that worktree's own
 * project folder, which the repo-root lookup alone ({@link findClaudeCodeTranscriptDirs}) never
 * reads. Each tree's folders are found by slug as there; a folder whose transcripts' working
 * directory is inside a tree is also kept when its name differs (Windows records a short
 * `C:\Users\ABCDEF~1\…` path for some folders, which slugs differently from the long path git
 * prints). Only the repo's own trees are read, never an unrelated folder; which records count is
 * left to the caller's filters (a snapshot keeps only the story's branches).
 */
export function findClaudeCodeWorktreeTranscriptDirs(
  projectDir: string,
  configDir?: string,
  worktreeDirs: readonly string[] = gitWorktreeDirs(projectDir),
): string[] {
  const trees = [
    ...new Set([path.resolve(projectDir), ...worktreeDirs.map((d) => path.resolve(d))]),
  ];
  const found = new Set(trees.flatMap((t) => findClaudeCodeTranscriptDirs(t, configDir)));
  const root = claudeCodeProjectsDir(configDir);
  if (fs.existsSync(root)) {
    const realTrees = trees.map(longPath);
    for (const d of fs.readdirSync(root, { withFileTypes: true })) {
      const dir = path.join(root, d.name);
      if (!d.isDirectory() || found.has(dir)) continue;
      const cwd = transcriptCwd(dir);
      if (cwd === null) continue;
      const realCwd = longPath(cwd);
      if (realTrees.some((t) => isInside(t, realCwd))) found.add(dir);
    }
  }
  return [...found].sort();
}

/**
 * The session ids in transcript folders: the `<session id>.jsonl` files directly in each folder
 * (the same files {@link importClaudeCodeUsage} reads). A folder that does not exist adds none.
 * Imported records name their session in `run_id` (`<session id>/<skill>`), so this list can
 * narrow a summary or snapshot to the sessions of chosen folders (`sessions` option).
 */
export function claudeCodeSessionIds(transcriptDirs: readonly string[]): string[] {
  const ids = new Set<string>();
  for (const dir of transcriptDirs) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith(".jsonl")) ids.add(f.slice(0, -".jsonl".length));
    }
  }
  return [...ids].sort();
}

/** Skill names found as `<dir>/<name>/SKILL.md` under `.claude/skills` and `.github/skills`. */
export function readProjectSkillNames(projectDir: string): string[] {
  const names = new Set<string>();
  for (const sub of [".claude/skills", ".github/skills"]) {
    const dir = path.join(projectDir, sub);
    if (!fs.existsSync(dir)) continue;
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.isDirectory() && fs.existsSync(path.join(dir, d.name, "SKILL.md"))) names.add(d.name);
    }
  }
  return [...names].sort();
}
