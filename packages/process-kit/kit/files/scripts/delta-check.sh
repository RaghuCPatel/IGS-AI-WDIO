#!/usr/bin/env bash
# =============================================================================
# Delta-rule baseline check — [[productName]] Test Automation
#
# The delta rule needs two numbers: issue counts BEFORE your change and AFTER.
# Getting the "before" number by hand means stashing, measuring and popping —
# which prompts every time. This encapsulates it so the stash is reviewed once.
#
# WHY THE STASH HANDLING LOOKS PARANOID
# A `stash pop` on a tree where `stash push` stashed NOTHING pops someone else's
# older stash — silently restoring unrelated work on top of yours. So we tag our
# stash, verify the tag before popping, and restore from a trap so an interrupt
# or a failing check can never strand your changes.
#
# NOTE: tsconfig.json and eslint.config.mjs are repo-level, so this measures at
# the REPO ROOT (single package "."), not per-app. Totals are repo-wide; the
# rule that matters is zero NEW issues on files you modified.
# =============================================================================

set -uo pipefail

# ─── CONFIG (from tech-stack.md §2) ──────────────────────────────────────────
TYPECHECK_CMD="${TYPECHECK_CMD:-npx tsc --noEmit}"
LINT_CMD="${LINT_CMD:-npx eslint -c ./eslint.config.mjs .}"
TYPECHECK_ERR_PAT="${TYPECHECK_ERR_PAT:-error TS}"
LINT_ERR_PAT="${LINT_ERR_PAT:-[0-9]+:[0-9]+ +(error|warning)}"
# Repo-level tsconfig/eslint → single package ".".
PACKAGES_DEFAULT="${PACKAGES_DEFAULT:-.}"
# ─────────────────────────────────────────────────────────────────────────────

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT" || exit 1

PKGS=("${1:-}")
[ -z "${PKGS[0]}" ] && read -r -a PKGS <<<"$PACKAGES_DEFAULT"

STASH_TAG="delta-check-$$-$(date +%s)"
STASHED=0

restore() {
  if [ "$STASHED" -eq 1 ]; then
    if git stash list --format='%gs' -1 | grep -qF "$STASH_TAG"; then
      git stash pop --quiet && STASHED=0
      echo "  [restored your working tree]"
    else
      echo "  !! TOP OF STASH IS NOT OURS — not popping. Your work is safe in:" >&2
      git stash list | grep -F "$STASH_TAG" >&2
      echo "  !! Recover with: git stash pop \"\$(git stash list | grep -F '$STASH_TAG' | cut -d: -f1)\"" >&2
    fi
  fi
}
trap restore EXIT INT TERM

counts() {  # $1 = package dir, $2 = label
  local pkg="$1" label="$2" tc ln
  tc=$( (cd "$pkg" 2>/dev/null && eval "$TYPECHECK_CMD" 2>&1) | grep -cE "$TYPECHECK_ERR_PAT")
  ln=$( (cd "$pkg" 2>/dev/null && eval "$LINT_CMD" 2>&1)      | grep -cE "$LINT_ERR_PAT")
  printf '  %-16s %-8s typecheck=%-5s lint=%s\n' "$pkg" "$label" "$tc" "$ln" >&2
  echo "$tc $ln"
}

echo
echo "  Delta-rule baseline — stashes, measures, restores."
echo

# WARN (never a stop): the stash below takes UNTRACKED files too. An untracked planning file
# (story.md, a task file) is moved out of the tree for the BEFORE measurement and could be lost
# if the restore fails, so planning files are committed before an executor runs.
UNTRACKED="$(git ls-files --others --exclude-standard)"
if [ -n "$UNTRACKED" ]; then
  {
    echo "  WARN: untracked files will be stashed for the BEFORE measurement (planning files"
    echo "        belong in a commit before an executor starts; stop and report if they are yours):"
    echo "$UNTRACKED" | head -20 | sed 's/^/          /'
    [ "$(echo "$UNTRACKED" | wc -l)" -gt 20 ] && echo "          ..."
  } >&2
fi

declare -A BEFORE
if [ -n "$(git status --porcelain)" ]; then
  git stash push --include-untracked --quiet -m "$STASH_TAG" && STASHED=1
  if [ "$STASHED" -eq 1 ]; then
    echo "  BEFORE (your changes stashed)"
    for p in "${PKGS[@]}"; do BEFORE[$p]="$(counts "$p" BEFORE)"; done
    restore; trap - EXIT INT TERM
  fi
else
  echo "  Working tree clean — nothing to stash, so BEFORE == AFTER."
fi

echo
echo "  AFTER (your changes applied)"
for p in "${PKGS[@]}"; do
  after="$(counts "$p" AFTER)"
  before="${BEFORE[$p]:-$after}"
  read -r bt bl <<<"$before"; read -r at al <<<"$after"
  dt=$((at - bt)); dl=$((al - bl))
  verdict="PASS"
  { [ "$dt" -gt 0 ] || [ "$dl" -gt 0 ]; } && verdict="FAIL — you added new issues"
  printf '  %-16s delta   typecheck=%+d lint=%+d   %s\n' "$p" "$dt" "$dl" "$verdict"
done
echo
echo "  The rule is zero NEW issues in modified files."
echo "  Files you CREATED must be fully clean, which a total cannot show — check those per-file."
echo
