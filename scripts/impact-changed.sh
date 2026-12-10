#!/usr/bin/env bash
# =============================================================================
# What this branch affects — `igs-impact-map --changed` (tooling 0.7.0)
#
# Lists every item the branch's diff touches since the merge base with the base
# branch (added / modified), the tests, specs and manual cases they reach, the
# tests the branch removed, and what the map can't place (check those by hand).
# Run with --check-conventions, so one ID on two items — a // EI# tag, a
# Page.key, a Page Object name — on a line the branch touched is an error.
#
# What the duplicate check sees: the code this run checked out. It compares the
# branch with the base branch's items in that code — so it catches another
# branch's duplicate only when that branch's code is in this run: a PR head that
# is up to date with the base ("require branches to be up to date before
# merging", GITHUB-SETUP.md R4). See tech-stack §9 item 21.
#
# Base: $IMPACT_BASE, else the PR's base branch in GitHub Actions
# ($GITHUB_BASE_REF), else origin/main.
#
# In GitHub Actions the answer needs git history (actions/checkout with
# fetch-depth: 0, as .github/workflows/ci.yml does). Without a merge base this
# prints one line starting "IMPACT_CHANGED: SKIPPED" and exits 0 — the
# duplicate-ID check did NOT run. IMPACT_STRICT=1 (the PR workflow sets it)
# fails instead. Outside CI a missing base is an error (exit 2, from the tool).
#
# Output: the text answer on stdout; JSON in impact-map/changed.json (kept as a
# workflow artifact next to the impact-map page).
# =============================================================================

set -uo pipefail

base="${IMPACT_BASE:-}"
if [ -z "$base" ] && [ -n "${GITHUB_BASE_REF:-}" ]; then
  base="origin/${GITHUB_BASE_REF}"
fi
base="${base:-origin/main}"

skip() {
  # The artifact still exists and says why it is empty (node writes valid JSON for any text).
  mkdir -p impact-map
  node -e 'process.stdout.write(JSON.stringify({ skipped: process.argv[1], base: process.argv[2] }) + "\n")' \
    "$1" "$base" > impact-map/changed.json
  echo "IMPACT_CHANGED: SKIPPED — $1. The --changed answer and the duplicate-ID check did NOT run."
  echo "    Fix: check out with full history (actions/checkout fetch-depth: 0) and fetch access to"
  echo "    origin (tech-stack §9 item 21)."
  if [ "${IMPACT_STRICT:-0}" = "1" ]; then exit 2; fi
  exit 0
}

if [ -n "${GITHUB_ACTIONS:-}" ]; then
  git rev-parse --git-dir >/dev/null 2>&1 || skip "the checkout has no .git folder"
  # The base branch and enough history for the merge base. A failure is shown, not hidden:
  # it tells "needs full history" apart from "no origin remote" or "fetch denied".
  git fetch --quiet --no-tags origin "+refs/heads/${base#origin/}:refs/remotes/${base}" ||
    echo "impact-changed: git fetch of ${base} failed (exit $?)"
  if [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" = "true" ]; then
    git fetch --quiet --no-tags --unshallow origin ||
      echo "impact-changed: git fetch --unshallow failed (exit $?)"
  fi
  git merge-base "$base" HEAD >/dev/null 2>&1 || skip "no merge base of $base and HEAD"
fi

mkdir -p impact-map
npx igs-impact-map --app . --changed "$base" --json > impact-map/changed.json || exit $?
npx igs-impact-map --app . --changed "$base" --check-conventions
