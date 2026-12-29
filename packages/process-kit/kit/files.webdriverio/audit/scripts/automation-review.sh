#!/usr/bin/env bash
#
# automation-review.sh — deterministic structural gate for the WebdriverIO automation framework.
# Pure git + grep. No AI, no network. Safe to run in a pre-commit hook or CI.
#
# Usage:
#   bash audit/scripts/automation-review.sh [changed|all]
#     changed  (default) — review staged files; else working-tree changes INCLUDING new untracked
#                          files; else the branch diff vs $REVIEW_BASE, or the remote default
#                          branch (origin/HEAD, then origin/master / origin/main)
#     all                — review all *.ts / *.json under apps/ and [[utilitiesDir]]/
#
# Exit code: 1 if any MUST-FIX (BLOCK) violation is found, 2 if the changed files can't be
# computed (no base ref), else 0.
# Companion playbook (rationale + judgment checks): audit/CodeReviewSkill.md
#
# Suppressing a documented, justified exception (never a bare "make this
# quieter"): add a same-line trailing comment `audit-allow: <CHECKID> —
# <reason>` on the flagged line. Scoped to one check ID, never a whole
# pattern/file. Grep `audit-allow:` anywhere in the repo to see every active
# exception — see kb/process-lessons.md "Allow-lists are debt registers."
#
# Converted from the Playwright-side script. Three checks differ from it (IGS review AR165-031):
# C5.5 checks the session-state paths framework.config.json names (audit.sessionStateGlob); C4.2
# does not apply to a native app (no network-idle API); C10.3 checks that each spec resets the app
# in beforeEach (Mocha has no serial mode to look for). See the comments at each.
#
set -uo pipefail

MODE="${1:-changed}"
# The project root is the folder holding audit/scripts/ — the git root for a project at the top
# of its repo, or a subfolder (e.g. web/) for a second project in the same repo.
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT" || exit 2

# C5.5's session-state paths: framework.config.json `audit.sessionStateGlob` (grep -E, matched
# against repo-relative paths; Playwright's equivalent is `.auth/*.json`). Empty = not set: the
# check is skipped and says so, never a false "clean".
SESSION_STATE_GLOB='[[audit.sessionStateGlob]]'

# ---------- collect files ----------
# Base for "changed" mode when nothing is staged or modified (CI): $REVIEW_BASE if set, else the
# remote default branch (origin/HEAD), else origin/master or origin/main. With no base the file
# list would be empty and the gate would PASS on nothing, so it fails loudly instead.
default_base() {
  local ref
  if [ -n "${REVIEW_BASE:-}" ]; then echo "$REVIEW_BASE"; return; fi
  ref="$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null)"
  [ -n "$ref" ] && { echo "$ref"; return; }
  for ref in origin/master origin/main; do
    git rev-parse --verify --quiet "$ref" >/dev/null && { echo "$ref"; return; }
  done
}
# --relative: paths relative to the working directory (only files under it), so the gate works the
# same from a project kept in a subfolder of the git repo (e.g. web/) as from the repo root.
collect_changed() {
  local list base
  # Staged wins so a pre-commit run reviews exactly what is being committed.
  list="$(git diff --cached --relative --name-only --diff-filter=ACMR 2>/dev/null)"
  # A new file an executor just created is untracked — plain `git diff` never lists it.
  [ -z "$list" ] && list="$( { git diff --relative --name-only --diff-filter=ACMR; git ls-files --others --exclude-standard; } 2>/dev/null)"
  if [ -z "$list" ]; then
    base="$(default_base)"
    if [ -z "$base" ] || ! git rev-parse --verify --quiet "$base" >/dev/null; then
      echo "❌ No base ref${base:+ ('$base' not found)} — cannot compute changed files (would be a false PASS)." >&2
      echo "   Fetch the default branch (CI: actions/checkout fetch-depth: 0) or set REVIEW_BASE." >&2
      exit 2
    fi
    list="$(git diff --relative --name-only --diff-filter=ACMR "$base"...HEAD 2>/dev/null)"
  fi
  echo "$list"
}
collect_all() {
  # Tracked and new files, never gitignored ones: a local session-state file is not "committed"
  # (C5.5). Outside a git repo, every file.
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    git ls-files --cached --others --exclude-standard -- apps [[utilitiesDir]] 2>/dev/null |
      grep -E '\.(ts|json)$' | while IFS= read -r f; do [ -f "$f" ] && echo "$f"; done
  else
    find apps [[utilitiesDir]] -type f \( -name '*.ts' -o -name '*.json' \) 2>/dev/null
  fi
}

if [ "$MODE" = "all" ]; then
  RAW="$(collect_all)"
else
  RAW="$(collect_changed)" || exit 2
fi

# keep only reviewable source; drop noise
FILES="$(echo "$RAW" | grep -E '\.(ts|json)$' \
  | grep -E '^(apps|[[utilitiesDir]])/' \
  | grep -vE '(node_modules/|/data/.*generate\.json$|Reference/)' || true)"

TS_FILES="$(echo "$FILES" | grep -E '\.ts$' || true)"
JSON_FILES="$(echo "$FILES" | grep -E '\.json$' || true)"
SPEC_FILES="$(echo "$TS_FILES" | grep -E '\.spec\.ts$' || true)"
PO_FILES="$(echo "$TS_FILES" | grep -E '/pageObjects/' || true)"
BF_FILES="$(echo "$TS_FILES" | grep -E '/businessFunction/' || true)"
# CI / environment config, reviewed only for C1.6 (self-healing "heal" mode). Changed mode only:
# `all` collects source under apps/ and [[utilitiesDir]]/.
CI_FILES="$(echo "$RAW" | grep -E '(\.ya?ml|\.env[^/]*|Dockerfile|buildspec[^/]*)$' \
  | grep -vE '(node_modules/|package-lock)' || true)"
# Derived as a set difference from PO_FILES (not a second regex) so the two
# definitions of "is this a Page Object" can't drift out of sync with each
# other — a duplicated pattern here previously used a different (stale,
# lowercase-only) regex than PO_FILES and silently double-counted every PO
# console.* hit under both C7.1b (BLOCK) and C7.1 (WARN).
NON_PO_TS_FILES="$(comm -23 <(echo "$TS_FILES" | sort -u) <(echo "$PO_FILES" | sort -u))"

# Usage run data (C11.4): only .igs-usage/rates.json belongs in git. Tracked paths anywhere in
# the repo in any mode (so an already-tracked log is reported on every run until it is untracked),
# plus new or changed ones in "changed" mode. Collected before the early exit below, because a
# commit that touches nothing else (e.g. a story close) is exactly when a log gets swept in.
USAGE_DATA="$( { echo "$RAW"; git ls-files --cached 2>/dev/null; } \
  | grep -E '(^|/)\.igs-usage/' | grep -vE '(^|/)\.igs-usage/rates\.json$' | sort -u || true)"

# Self-healing run data (C11.6): the heal log, cache and screenshots hold screen text and images
# and never belong in git. Same scope as C11.4: tracked paths anywhere, plus changed ones.
HEAL_DATA="$( { echo "$RAW"; git ls-files --cached 2>/dev/null; } \
  | grep -E '(^|/)\.igs-healing/' | sort -u || true)"

if [ -z "$FILES" ] && [ -z "$CI_FILES" ] && [ -z "$USAGE_DATA" ] && [ -z "$HEAL_DATA" ]; then
  echo "automation-review: no reviewable files for mode '$MODE'. Nothing to check."
  echo "REVIEW_RESULT: PASS"
  exit 0
fi

BLOCK=0
WARN=0
SUPPRESSED=0

# Suppression convention: a same-line trailing comment `audit-allow: <CHECKID>
# — <reason>` marks one specific, documented, justified exception to one
# specific check — never a bare "ignore this line" with no check ID, and
# never a whole-file/whole-pattern disable. This is a debt register, not a
# way to make the gate quieter: every marker should carry a real reason
# (typically "no UI signal available to wait on instead" for C4.1, or an
# equivalent explanation for whichever check it suppresses). Grep for
# `audit-allow:` across the repo any time to see every active exception.
# See kb/process-lessons.md — "Allow-lists are debt registers."

# helper: grep a pattern across a given file list; print "  file:line: text" for each hit
# (-H: name the file even when only one is under review, e.g. a one-file pre-commit).
# $1 = severity label (BLOCK|WARN)  $2 = check id  $3 = message  $4 = ERE pattern  $5 = files
scan() {
  local sev="$1" id="$2" msg="$3" pat="$4" flist="$5"
  [ -z "$flist" ] && return 0
  report "$sev" "$id" "$msg" \
    "$(echo "$flist" | tr '\n' '\0' | xargs -0 grep -HnE "$pat" 2>/dev/null || true)"
}

# helper: C9.2 — a case-variant of a canonical tag (`@SMOKE` for `@smoke`).
# "Same letters, different case" isn't expressible in one `grep -E` pattern, so awk compares
# each case-insensitive occurrence (not followed by a word character) with the canonical form.
# $1 = severity  $2 = check id  $3 = message  $4 = space-separated canonical tags  $5 = files
scan_tag_casing() {
  local sev="$1" id="$2" msg="$3" tags="$4" flist="$5"
  { [ -z "$flist" ] || [ -z "$tags" ]; } && return 0
  report "$sev" "$id" "$msg" "$(echo "$flist" | tr '\n' '\0' | xargs -0 awk -v tags="$tags" '
    BEGIN { n = split(tags, canon, " ") }
    {
      low = tolower($0)
      for (i = 1; i <= n; i++) {
        want = canon[i]; len = length(want); from = 0
        while ((p = index(substr(low, from + 1), tolower(want))) > 0) {
          at = from + p
          if (substr($0, at + len, 1) !~ /[A-Za-z0-9_]/ && substr($0, at, len) != want) {
            print FILENAME ":" FNR ":" $0
            next
          }
          from = at
        }
      }
    }' 2>/dev/null || true)"
}

# helper: C2.1 — `return false` inside a `catch { … }` block (a thrown error turned into a quiet
# boolean). awk follows each catch block by counting braces from the `catch` on, so it spans
# lines, and prints every `return false` inside as "file:line:text". A catch block that also
# throws (the whole block, braces counted) is skipped: `false` for one expected timeout and a
# rethrow of the rest is not a swallow. `//` and `/* */` comments are removed first (line numbers
# kept), so a "throw" or a brace in a comment does not count; a `/*` opens a comment only at the
# start of a line or after a space or `;{}(),` (so a glob string like "apps/**/*.ts" does not).
# A heuristic: strings are not parsed — a brace, `throw` or `//` in a string can skew the block.
# The promise short forms `.catch(() => false)` and `.catch(() => { return false; })` are hits too,
# with or without a parameter, also over several lines (reported at the line of the `false`).
# POSIX awk only. $1 = severity  $2 = check id  $3 = message  $4 = files
scan_catch_return_false() {
  local sev="$1" id="$2" msg="$3" flist="$4"
  [ -z "$flist" ] && return 0
  report "$sev" "$id" "$msg" "$(echo "$flist" | tr '\n' '\0' | xargs -0 awk '
    # The code of one line with its comments removed; `inc` carries an open /* */ to the next line.
    function strip(line,   out, a, b, p) {
      out = ""
      while (line != "") {
        if (inc) {
          p = index(line, "*/")
          if (!p) return out
          line = substr(line, p + 2); inc = 0; continue
        }
        b = index(line, "//"); a = 0
        if (match(line, /(^|[ \t;{}(),])\/\*/)) a = RSTART + RLENGTH - 2
        if (b && (!a || b < a)) return out substr(line, 1, b - 1)
        if (a) { out = out substr(line, 1, a - 1) " "; line = substr(line, a + 2); inc = 1; continue }
        return out line
      }
      return out
    }
    # Print the held hits of the catch block just ended, unless the block throws.
    function flush() { if (inCatch && !thrown) printf "%s", pend; pend = ""; inCatch = 0 }
    # Print the short-form hits of the file just read (`txt`: its code, comments removed).
    function shortForms(   rest, off, ln) {
      rest = txt; off = 0
      while (match(rest, /\.catch\([ \t\n]*(async[ \t\n]+)?(\([^()]*\)|[A-Za-z_$][A-Za-z0-9_$]*)[ \t\n]*=>[ \t\n]*(\{[ \t\n]*return[ \t]+)?false[^A-Za-z0-9_$]/)) {
        ln = substr(txt, 1, off + RSTART + RLENGTH - 2)
        ln = gsub(/\n/, "", ln) + 1
        print file ":" ln ":" orig[ln]
        off += RSTART + RLENGTH - 1
        rest = substr(rest, RSTART + RLENGTH)
      }
    }
    FNR == 1 { flush(); shortForms(); inc = 0; txt = ""; file = FILENAME }
    {
      code = strip($0)
      txt = txt code "\n"; orig[FNR] = $0
      from = 1
      if (!inCatch && match(code, /(^|[^A-Za-z0-9_$.])catch[ \t]*(\([^)]*\))?[ \t]*\{/)) {
        # Count braces from the `catch` keyword, not the character the match starts on (in
        # `}catch` that is the closing brace of the try block).
        inCatch = 1; depth = 0; from = RSTART + index(substr(code, RSTART, RLENGTH), "catch") - 1
        pend = ""; thrown = 0
      }
      if (!inCatch) next
      if (code ~ /(^|[^A-Za-z0-9_$])return[ \t]+false([^A-Za-z0-9_$]|$)/) pend = pend FILENAME ":" FNR ":" $0 "\n"
      closed = 0
      for (i = from; i <= length(code); i++) {
        c = substr(code, i, 1)
        if (c == "{") depth++
        else if (c == "}" && --depth == 0) { closed = 1; break }
      }
      if (substr(code, from, i - from + 1) ~ /(^|[^A-Za-z0-9_$.])throw([^A-Za-z0-9_$]|$)/) thrown = 1
      if (closed) flush()
    }
    END { flush(); shortForms() }' 2>/dev/null || true)"
}

# helper: print the hits a check found (minus `audit-allow` suppressions) and count it.
# $1 = severity  $2 = check id  $3 = message  $4 = hits, one "file:line:text" per line
report() {
  local sev="$1" id="$2" msg="$3" hits="$4"
  local raw_n suppressed_n
  [ -z "$hits" ] && return 0
  raw_n="$(echo "$hits" | grep -c . )"
  # Exact id: `audit-allow: C7.1b` must not also silence C7.1.
  hits="$(echo "$hits" | grep -vE "audit-allow: ${id//./\\.}([^0-9A-Za-z.]|$)" || true)"
  suppressed_n=$((raw_n - $([ -n "$hits" ] && echo "$hits" | grep -c . || echo 0)))
  SUPPRESSED=$((SUPPRESSED + suppressed_n))
  if [ -n "$hits" ]; then
    local n; n="$(echo "$hits" | grep -c . )"
    if [ "$sev" = "BLOCK" ]; then
      BLOCK=$((BLOCK+1)); echo "🔴 [$id] MUST FIX — $msg  ($n hit(s))"
    else
      WARN=$((WARN+1));   echo "🟠 [$id] SHOULD FIX — $msg  ($n hit(s))"
    fi
    echo "$hits" | sed 's/^/     /' | head -20
    [ "$n" -gt 20 ] && echo "     … ($((n-20)) more)"
    echo
  fi
}

echo "==================================================================="
echo " Automation Code Review — mode: $MODE"
echo " Files under review: $(echo "$FILES" | grep -c .)"
echo " Playbook: audit/CodeReviewSkill.md"
echo "==================================================================="
echo

# ================= MUST FIX (BLOCK) =================

# C1 — Assertion integrity
scan BLOCK C1.1 "Assertion on a self-reported success flag (assert the UI, not a boolean)" \
  'String\([A-Za-z]*[Rr]esult\.success\)' "$TS_FILES"
scan BLOCK C1.2 "Tautological assertion (constant compared to itself)" \
  'assertTextEqualsDirectly\(\s*"true"\s*,\s*"true"|expect\("true"\)\.toBe\("true"\)' "$TS_FILES"
# C1.6 — self-healing "heal" mode committed: a healed test passes on a locator the page object
# doesn't have (decision A13). Commit "off" or "suggest"; "heal" is a local-only override.
scan BLOCK C1.6 "Self-healing mode \"heal\" committed (commit \"off\" or \"suggest\"; heal is a local-only override)" \
  'mode:\s*["'\'']heal["'\'']' "$TS_FILES"
scan BLOCK C1.6 "IGS_SELF_HEALING_MODE=heal in CI/config (heal is a local-only override)" \
  'IGS_SELF_HEALING_MODE["'\'']?\s*[:=]\s*["'\'']?heal([^a-z]|$)' "$CI_FILES"

# C2 — Failure semantics
scan BLOCK C2.2 "Workflow returns a { success: false } verdict instead of throwing" \
  'success:\s*false' "$BF_FILES"
# C2.1 blocks since 2026-10-06 (owner decision, STATUS U5): WebdriverIO throws on a missing /
# non-interactable element or a timeout; a catch that returns false hides that failure.
scan_catch_return_false BLOCK C2.1 "catch block returns false — swallows the WebdriverIO error (let it throw)" \
  "$TS_FILES"

# C3 — Layer integrity: selectors/actions directly in tests
scan BLOCK C3.1 "Selector/action used directly in a test (tests must call Business Functions)" \
  '\$\(|\$\$\(|\.click\(|\.setValue\(|\.addValue\(|\.clearValue\(' "$SPEC_FILES"

# C4 — Wait strategy (`driver` is WDIO's other global for the same session in Appium code)
scan BLOCK C4.1 "Hard sleep browser.pause()/driver.pause() (use bounded waitForDisplayed/waitUntil)" \
  '\b(browser|driver)\.pause\(' "$TS_FILES"

# C7 — logging inside page objects (block; R10: UICommands' description is a PO's only logging);
# console.* elsewhere is warned below
scan BLOCK C7.1b "console.*/log.* inside a Page Object (delete it — UICommands' description is the PO's logging)" \
  'console\.(log|error|warn|info|debug)\(|\blog\.(debug|info|warn|error)\(' "$PO_FILES"

# C6.1 — secrets in test data
scan BLOCK C6.1 "Credential literal in test data (use env-var keys, never commit secrets)" \
  '"password"\s*:' "$JSON_FILES"

# C12 — .only committed
scan BLOCK C12.1 "it.only / describe.only committed (would skip the rest of the suite)" \
  '\.only\(' "$TS_FILES"

# C13.6 — a model or tool named as @author (R17: the author is the person who directed the session)
scan BLOCK C13.6 "@author names a model or tool, not a person (git config igs.author, else user.name)" \
  '@author\b.*\b([Cc]laude|[Aa]nthropic|[Hh]aiku|[Ss]onnet|[Oo]pus|[Ff]able|[Cc]opilot|GPT|[Cc]hat[Gg][Pp][Tt]|[Gg]emini|[Cc]odex|[Cc]ursor)\b' "$TS_FILES"

# C5.5 — committed session state (saved tokens, session files): a staged or new file matching
# SESSION_STATE_GLOB (framework.config.json audit.sessionStateGlob) blocks. With no pattern set the
# check is skipped explicitly and said so below: an empty pattern would pass silently every time.
if [ -n "$SESSION_STATE_GLOB" ]; then
  AUTH_STAGED="$(echo "$RAW" | grep -E "$SESSION_STATE_GLOB" || true)"
  if [ -n "$AUTH_STAGED" ]; then
    BLOCK=$((BLOCK+1))
    echo "🔴 [C5.5] MUST FIX — session state is being committed (must stay gitignored)"
    echo "$AUTH_STAGED" | sed 's/^/     /'
    echo
  fi
else
  echo "ℹ️  [C5.5] SKIPPED — no session-state paths set (framework.config.json audit.sessionStateGlob). Not a PASS; it's unchecked."
  echo
fi

# ================= SHOULD FIX (WARN) =================

# C11.4 — usage run data (collected above). A warning, never a block: a repo that already tracks
# a log sees it on every run but isn't turned red on upgrade.
if [ -n "$USAGE_DATA" ]; then
  WARN=$((WARN+1))
  echo "🟠 [C11.4] SHOULD FIX — .igs-usage/ run data is tracked or about to be committed (gitignore it; keep only rates.json)"
  echo "$USAGE_DATA" | sed 's/^/     /'
  echo
fi

# C11.6 — self-healing run data (collected above). A warning, never a block, like C11.4.
if [ -n "$HEAL_DATA" ]; then
  WARN=$((WARN+1))
  echo "🟠 [C11.6] SHOULD FIX — .igs-healing/ run data is tracked or about to be committed (gitignore it; it holds screen text and screenshots)"
  echo "$HEAL_DATA" | sed 's/^/     /'
  echo
fi

# C4.2 — "wait for network idle": not applicable (IGS review AR165-031). Playwright's
# `waitForLoadState('networkidle')` has no counterpart in WebdriverIO against a native app, so
# there is nothing to misuse; the rule behind it (wait for a specific element or state, never
# for time) is C4.1 here. CodeReviewSkill.md C4.2.

# C4.3 — conditional visibility control flow in tests
scan WARN C4.3 "Conditional 'if (await …isDisplayed())' control flow in a test (flaky pattern)" \
  'if\s*\(await .*isDisplayed' "$SPEC_FILES"
# C1.5 — expect inside page objects
scan WARN C1.5 "expect() inside a Page Object (assertions belong in the test)" \
  'expect\(' "$PO_FILES"
# C1.7 — empty fallback in a spec: a missing expected value becomes "" and can pass falsely
scan WARN C1.7 "Empty-string fallback (?? \"\" / || \"\") in a spec — a missing expected value would be compared as \"\"; throw instead" \
  '(\?\?|\|\|)\s*(""|'\'''\''|``)' "$SPEC_FILES"
# C6.4 — ad-hoc random resolution
scan WARN C6.4 "Ad-hoc {{RANDOM}} resolution in a spec (use the shared resolver)" \
  '\.replace\(\s*["'\'']\{\{RANDOM\}\}' "$SPEC_FILES"
# C7 — console.* anywhere else
scan WARN C7.1 "console.* — route through [[utilitiesDir]]/utils/log.ts" \
  'console\.(log|error|warn|info|debug)\(' "$NON_PO_TS_FILES"

# C11.5 — a secret's VALUE passed to log.* / console.* (a ${…} or an argument / object value
# named password, passcode, secret, token or credential). Words inside a plain string ("Password
# field visible") are not flagged. Log output reaches the Allure report and CI artifacts.
scan WARN C11.5 "secret value passed to a log call — never log a password, token or credential" \
  '(^|[^A-Za-z0-9_.])(log|console)\.[a-z]+\((.*\$\{[^}]*([Pp]ass(word|code)|[Ss]ecret|[Tt]oken|[Cc]redential)|(.*[,:{])?\s*([A-Za-z_$][A-Za-z0-9_$.]*)?([Pp]ass(word|code)|[Ss]ecret|[Tt]oken|[Cc]redential)[A-Za-z0-9_$]*\s*[,)}])' \
  "$TS_FILES"
[[#mobile]]# C8.1 — retired as a mechanical scan 2026-09-18: XPath is the correct, expected default for
# Android locators in this native-mobile framework (Master Prompt §6.3), not something to flag.
# What's actually fragile — a bare class+index locator with no @text/@content-desc/accessibility-id
# distinguishing attribute — needs a negative-lookahead this script's plain `grep -E` can't express
# reliably; it's a judgment-only item now (audit/CodeReviewSkill.md C8.1, see the footer below).[[/mobile]][[#web]]# C8.1 — fragile web locators in a Page Object: a generated class name (CSS-in-JS / framework
# hashes such as .css-1x2y3z, .sc-bdVaJa, .jss12) or a position-only selector (:nth-child,
# :nth-of-type, an indexed XPath). WARN only (forward-only, AGENTS.md rule 5): prefer a test id,
# a stable id / name or an accessible name (Master Prompt §6.3).
scan WARN C8.1 "fragile locator (generated class or position) — use a test id, id/name or aria/ name" \
  '(\.css-[a-z0-9]{4,}|\.sc-[A-Za-z]{5,}|\.jss[0-9]+|:nth-child\(|:nth-of-type\(|\)\[[0-9]+\])' \
  "$PO_FILES"[[/web]]
# C9.2 — non-canonical tag casing: the canonical tags are the app tags in framework.config.json
# plus its extraTags (rendered by sync-kit). Until 2026-09 this was a fixed list of a previous project's tags.
scan_tag_casing WARN C9.2 "Non-canonical tag casing (canonical: [[canonicalTags]]) — splits suites" \
  "[[canonicalTags]]" "$SPEC_FILES"
# C9.4 — redundant @e2e
scan WARN C9.4 "Redundant @e2e tag (duplicates @smoke)" \
  '@e2e\b' "$SPEC_FILES"
# C12.3 — any
scan WARN C12.3 "'any' type — use a specific type or Record<string, unknown>" \
  ':\s*any\b' "$TS_FILES"

[[#mobile]]
# C10.3 — order-dependence between tests (IGS review AR165-031). Mocha has no serial mode to
# grep for (Playwright's `describe.serial`); what keeps a test from depending on the one before
# is the reset every test starts from: `resetAppUnderTest()` in a `beforeEach` (master prompt).
# A spec with no beforeEach, or none that resets the app, warns. A spec that is meant to share
# state says so with `// audit-allow: C10.3 <why>` anywhere in it. Whether a later test reads
# what an earlier one left stays a review item (CodeReviewSkill.md C10.3).
if [ -n "$SPEC_FILES" ]; then
  NO_RESET=""
  while IFS= read -r f; do
    [ -z "$f" ] && continue; [ -f "$f" ] || continue
    if grep -q 'audit-allow: C10.3' "$f"; then SUPPRESSED=$((SUPPRESSED+1)); continue; fi
    if ! grep -q 'beforeEach(' "$f" || ! grep -q 'resetAppUnderTest(' "$f"; then
      NO_RESET="$NO_RESET     $f\n"
    fi
  done <<< "$SPEC_FILES"
  if [ -n "$NO_RESET" ]; then
    WARN=$((WARN+1))
    echo "🟠 [C10.3] SHOULD FIX — spec has no beforeEach that resets the app (resetAppUnderTest); a test may depend on the one before it"
    printf "%b" "$NO_RESET"
    echo
  fi
fi
[[/mobile]]

# C10.1 — file-size budget (spec > 300, other source > 400)
if [ -n "$TS_FILES" ]; then
  OVERSIZE=""
  while IFS= read -r f; do
    [ -z "$f" ] && continue; [ -f "$f" ] || continue
    lines=$(wc -l < "$f" | tr -d ' ')
    case "$f" in
      *.spec.ts) [ "$lines" -gt 300 ] && OVERSIZE="$OVERSIZE     $f ($lines lines, budget 300)\n" ;;
      *)         [ "$lines" -gt 400 ] && OVERSIZE="$OVERSIZE     $f ($lines lines, budget 400)\n" ;;
    esac
  done <<< "$TS_FILES"
  if [ -n "$OVERSIZE" ]; then
    WARN=$((WARN+1))
    echo "🟠 [C10.1] SHOULD FIX — file exceeds size budget (split it)"
    printf "%b" "$OVERSIZE" | head -20
    echo
  fi
fi

# C1.3 — spec with tests but no assertion: no element/browser expect() and no assertCommands
# wrapper (any assert*/softAssert* call, Master Prompt §9). `\bit\(` so `submit(` isn't a test.
if [ -n "$SPEC_FILES" ]; then
  NOASSERT=""
  while IFS= read -r f; do
    [ -z "$f" ] && continue; [ -f "$f" ] || continue
    if grep -qE '\bit\(' "$f" && ! grep -qE 'expect\((\$\(|this|await |browser)|\b(assert|softAssert)[A-Z][A-Za-z]*\(' "$f"; then
      NOASSERT="$NOASSERT     $f\n"
    fi
  done <<< "$SPEC_FILES"
  if [ -n "$NOASSERT" ]; then
    WARN=$((WARN+1))
    echo "🟠 [C1.3] SHOULD FIX — spec has it() blocks but no assertion (assertCommands wrapper or element expect())"
    printf "%b" "$NOASSERT" | head -20
    echo
  fi
fi

# ================= verdict =================
echo "-------------------------------------------------------------------"
echo " MUST FIX (🔴): $BLOCK    SHOULD FIX (🟠): $WARN    Suppressed (audit-allow): $SUPPRESSED"
echo " Judgment checks NOT covered by this script (see audit/CodeReviewSkill.md §4):"
echo "   C1.3 meaning of assertions · C2.4 masked failures · C6.2/6.3 catalog refs · [[#mobile]]C10.2/10.4 test cohesion · C8.1 brittle class+index locators"[[/mobile]][[#web]]C10.2/10.4 test cohesion · C8.1 locators the scan cannot judge"[[/web]]
echo "   C1.8/1.9 vacuous absence checks, saves proved by a re-read · C4.5/4.6 reads behind a modal / overlay / bottom sheet, waits after an action"
echo "   C1.10 constant BF output fields · C4.7 list loading indicator, no settle on a toast"
echo " Not applicable here: C4.2 (no network-idle API in a native app; see C4.1)"
echo "-------------------------------------------------------------------"
if [ "$BLOCK" -gt 0 ]; then
  echo "REVIEW_RESULT: FAIL"
  exit 1
fi
echo "REVIEW_RESULT: PASS"
exit 0
