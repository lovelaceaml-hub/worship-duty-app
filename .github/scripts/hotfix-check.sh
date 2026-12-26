#!/usr/bin/env bash
# Decides whether one named commit may be released as a hotfix: a fix that is
# already on main, put directly on top of what is live, with nothing else.
#   hotfix-check.sh <hotfix commit> <main commit> <live release.json file>
# Reads only. Any doubt refuses, and then nothing is deployed.
# Tests: tests/unit/hotfix-check.test.mjs
set -euo pipefail

block() { echo "::error::Hotfix refused: $* Nothing deployed." >&2; exit 1; }

hotfix="${1:-}"; main="${2:-}"; live_json="${3:-}"
[[ "$hotfix" =~ ^[0-9a-f]{40}$ ]] || block "give the full 40-character commit."
[[ "$main" =~ ^[0-9a-f]{40}$ ]] || block "the main commit is not known."
git cat-file -e "$hotfix^{commit}" 2>/dev/null || block "commit $hotfix is not on a branch of this repository."

# 1. The live site is a normal release, and the hotfix sits directly on it.
live="$(node -e '
  const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  if (r.maintenance !== false || r.draftOnly !== false || !/^[0-9a-f]{7,40}$/.test(r.commit)) process.exit(1);
  console.log(r.commit);' "$live_json" 2>/dev/null)" || block "release.json on the live site does not name a normal release."
live="$(git rev-parse --verify --quiet "$live^{commit}")" || block "the live commit is not in this repository."
read -r -a parents <<<"$(git show -s --format=%P "$hotfix")"
[ "${#parents[@]}" -eq 1 ] || block "it must have exactly one parent."
[ "${parents[0]}" = "$live" ] || block "its parent is ${parents[0]:0:7}, but ${live:0:7} is live."

# 2. It only adds or edits plain app and style files.
count=0
while IFS=$'\t' read -r meta file; do
  read -r _old new _a _b status <<<"$meta"
  [[ "$file" =~ ^app/([A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+\.js$ || "$file" =~ ^styles/[A-Za-z0-9_.-]+\.css$ ]] || block "it changes $file, which is not an app file."
  [ "$status" = A ] || [ "$status" = M ] || block "it may only add or edit files ($file)."
  [ "$new" = 100644 ] || block "$file is not a plain file."
  count=$((count + 1))
done < <(git diff-tree -r --no-renames --no-commit-id "$hotfix")
[ "$count" -gt 0 ] || block "it changes nothing."
sizes="$(git diff --no-ext-diff --numstat "$live" "$hotfix")" || block "its change could not be read."
if grep -q '^-' <<<"$sizes"; then block "it changes a file that is not text."; fi

# 3. One commit on main since the live release makes exactly this change.
# Whitespace counts. Everything except docs, tests and Markdown is compared,
# so half of a change (its server part left behind) does not match.
patch_of() { git diff --no-ext-diff --no-textconv --no-renames --no-color -U3 "$1^" "$1" -- . ':(exclude)docs' ':(exclude)tests' ':(exclude,glob)**/*.md' | git patch-id --verbatim | cut -d' ' -f1; }
want="$(patch_of "$hotfix")"
[ -n "$want" ] || block "its change could not be read."
match=""
while read -r commit; do
  if [ "$(patch_of "$commit")" = "$want" ]; then match="$commit"; break; fi
done < <(git rev-list --no-merges "$live..$main")
[ -n "$match" ] || block "no commit on main makes exactly this change."
# The comparison above ignores line numbers, so let git put main's change on
# the live release itself: the app must come out the same.
replay="$(git merge-tree --write-tree --no-messages --merge-base="$match^" "$live" "$match" | head -n 1 || true)"
[[ "$replay" =~ ^[0-9a-f]{40}$ ]] && git diff --quiet --no-ext-diff "$replay" "$hotfix" -- app styles || block "it does not put the change of ${match:0:7} in the same place."

echo "### Hotfix release"
echo ""
echo "Live now: \`${live:0:7}\`. Releasing \`$hotfix\`: the live release plus the change of \`${match:0:7}\` on main ($(git show -s --format=%s "$match")). Nothing else from main goes out."
echo ""
git diff --name-status --no-renames "$live" "$hotfix" | sed 's/^/- /'
