#!/usr/bin/env bash
# Stop hook: runs the whole Jest suite when the agent ends a turn, if code changed since the last green
# run. Red: exit 2 sends the agent back once, with the output. Test: __tests__/end-of-turn-hook-test.ts
export NO_COLOR=1 FORCE_COLOR=0
command -v jq >/dev/null || { echo "end-of-turn-tests.sh needs jq; the tests did not run." >&2; exit 2; }

input=$(cat)
field() { printf '%s' "$input" | jq -r "$1 // empty" 2>/dev/null; }
tell_user() { jq -cn --arg m "$1" '{systemMessage: $m}'; }

# The session's checkout. $CLAUDE_PROJECT_DIR can name another worktree.
cwd=$(field .cwd)
root=$(git -C "${cwd:-$PWD}" rev-parse --show-toplevel 2>/dev/null)
if [ -z "$root" ] || ! cd "$root"; then
  tell_user "End-of-turn tests did not run: ${cwd:-$PWD} is not in a git checkout."
  exit 0
fi

# Everything that can change a Jest result. __tests__ also covers this script, hence .claude/hooks.
paths=(src __tests__ jest assets .claude/hooks jest-setup.ts package.json package-lock.json tsconfig.json app.json)
fingerprint() {
  {
    git rev-parse HEAD
    git diff --binary HEAD -- "${paths[@]}"
    git ls-files --others --exclude-standard -z -- "${paths[@]}" | xargs -0 shasum
  } 2>/dev/null | shasum | cut -d' ' -f1
}

state_dir="${END_OF_TURN_STATE_DIR:-${TMPDIR:-/tmp}/claude-hooks}"
state="$state_dir/$(printf '%s' "$root" | shasum | cut -d' ' -f1).green"
now=$(fingerprint)
[ -f "$state" ] && [ "$(cat "$state")" = "$now" ] && exit 0

# Claude Code runs hooks outside its Bash sandbox, and the suite runs code the agent wrote. So Jest gets a
# macOS sandbox of its own: no network, no other services or processes, no secrets from the environment,
# nothing readable in the home folder except this checkout (without .env files) and Node, and only its own
# temporary folder writable. The green marks above are outside that folder: a test cannot forge one.
jest_tmp="$state_dir/jest-tmp"
sandbox_profile='(version 1)
(allow default)
(deny network*)
(deny mach-lookup)
(deny appleevent-send)
(deny signal)
(allow signal (target same-sandbox))
(deny file-read-data (subpath (param "HOME")))
(allow file-read-data (subpath (param "ROOT")) (subpath (param "NODE")))
(deny file-read-data (regex #"/\.env[^/]*$"))
(deny file-write*)
(allow file-write* (subpath (param "TMP")) (literal "/dev/null") (literal "/dev/tty"))'
run_jest() {
  local node_bin
  node_bin=$(dirname "$(node -p process.execPath)") && mkdir -p "$jest_tmp" && jest_tmp=$(cd "$jest_tmp" && pwd -P) || return 1
  sandbox-exec -D "HOME=$HOME" -D "ROOT=$(pwd -P)" -D "NODE=$(dirname "$node_bin")" -D "TMP=$jest_tmp" \
    -p "$sandbox_profile" \
    /usr/bin/env -i PATH="$node_bin:/usr/bin:/bin:/opt/homebrew/bin" HOME="$HOME" TMPDIR="$jest_tmp" NO_COLOR=1 FORCE_COLOR=0 \
    node_modules/.bin/jest --ci --silent --passWithNoTests=false
}

if ! command -v sandbox-exec >/dev/null; then
  problem="sandbox-exec is missing (it exists only on macOS), so the tests did not run"
elif [ ! -x node_modules/.bin/jest ]; then
  problem="Jest is not installed in $root (run npm ci), so the tests did not run"
elif output=$(run_jest 2>&1); then
  mkdir -p "$state_dir" && printf '%s\n' "$now" >"$state"
  exit 0
else
  problem="Jest fails at the end of this turn:
$(printf '%s\n' "$output" | grep -v '^PASS ' | head -n 150)
$(printf '%s\n' "$output" | grep '^Tests:')"
fi

# Already sent back once: let the turn end, and tell the user instead.
if [ "$(field .stop_hook_active)" = true ]; then
  first_line=${problem%%$'\n'*}
  tell_user "The turn ended with a problem in the tests. ${first_line%:}. Run: npx jest"
  exit 0
fi
printf '%s\n' "$problem" >&2
exit 2
