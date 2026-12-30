---
date: 2026-12-30T15:19:42+0100
researcher: Marek Żelazny (with Claude Code)
git_commit: 04ac104c327922ad5140e398505510e7304fc011
branch: tests
repository: follow
topic: "Quality-gates wiring: a PR that breaks lint, formatting, types, Jest or pgTAP must fail a check before merge"
tags: [research, ci, github-actions, biome, tsc, jest, pgtap, supabase, claude-code-hooks]
status: complete
last_updated: 2026-12-30
last_updated_by: Marek Żelazny (with Claude Code)
---

# Research: Quality-gates wiring

**Date**: 2026-12-30T15:19:42+0100
**Researcher**: Marek Żelazny (with Claude Code)
**Git Commit**: 04ac104c327922ad5140e398505510e7304fc011
**Branch**: tests (11 commits ahead of `main`)
**Repository**: follow

## Research Question

Test-plan rollout Phase 5 (`context/foundation/test-plan.md:74`): what is needed so that a PR which breaks lint, formatting,
types, a Jest test or a pgTAP test gets a failing check before merge? Challenge "a green workflow means the tests ran" and "it
passes locally, so it passes in CI". Also ground a local post-edit hook that runs related Jest tests.

## Summary

Nothing checks a PR today: the only workflow is the keep-alive ping, and `main` has no branch protection and no rulesets. The
repo is public, so required checks are available on GitHub Free. All five checks can run on a GitHub runner without secrets, but
copying the local commands into a workflow would leave gaps:

1. **`npm run lint` does not check formatting.** Use `biome ci .`. It is red today because of two files: `CLAUDE.md` and `scripts/reset-project.js`.
2. **Typecheck fails on a clean checkout** (4 errors, exit 2). `npx expo customize tsconfig.json` generates the missing files; `tsc` then passes.
3. **An empty Jest run passes** (exit 0), because the `jest-expo` preset sets `passWithNoTests`. `--passWithNoTests=false` fixes it.
4. **Skipped and focused tests pass** both Jest and Biome's default exit code.
5. **A workflow alone does not block a merge.** `main` needs required checks, and a job skipped by `if:` counts as a success.
6. **Related tests miss whole-app tests.** Editing a screen does not select the tests that render `./src/app`, so the hook cannot replace CI.

Not run: pgTAP. It needs Docker outside the agent sandbox. Its failure behaviour below comes from the CLI 3.2.0 documentation.

## Detailed Findings

### 1. Current state

- `.github/workflows/` holds one file, `supabase-keep-alive.yml`, triggered by `schedule` and `workflow_dispatch` only (lines 4-7).
- GitHub, read on 2026-12-30 with `gh api`: visibility `public`; `branches/main/protection` answers 404 "Branch not protected"; `rulesets` is `[]`; Actions are enabled for all actions; the default workflow token is read-only.
- GitHub offers protected branches and rulesets for public repos on the Free plan, and for private repos only from Pro up. Making this repo private on Free would remove the gate. ([protected branches](https://github.com/github/docs/blob/main/data/reusables/gated-features/protected-branches.md), [rulesets](https://github.com/github/docs/blob/main/data/reusables/gated-features/repo-rules.md))
- Local gates: the `/verify` skill runs Biome on changed files only, then `tsc`, then Jest (`.claude/skills/verify/SKILL.md`). It has no database step.

### 2. Lint and formatting

| Command | Result at this commit | Fails on a misformatted file? |
|---|---|---|
| `npm run lint` (`biome lint .`, `package.json` `scripts`) | exit 0, 3 warnings, 3 infos | no (exit 0 on a probe file) |
| `npx biome ci .` | exit 1, 2 errors, 3 warnings, 3 infos | yes (exit 1 on the same file) |

- The 2 errors are formatting in `CLAUDE.md` and `scripts/reset-project.js`. Both must be formatted or excluded in `biome.json` before the gate can be green.
- The 3 warnings are `lint/style/useImportType` in `src/components/app-tabs.web.tsx`, `themed-text.tsx` and `themed-view.tsx`. Warnings do not fail `biome ci` by default; `--error-on-warnings` makes them fail.
- `/verify` checks changed files only, so it does not report either error until someone edits those files.
- Do not change `package.json` `scripts` for this: they are part of the EAS runtime fingerprint (`CLAUDE.md`, Tooling). Call `npx biome ci .` from the workflow.

### 3. Typecheck: passes locally, fails in CI

Measured on a `git archive HEAD` copy with a copy of `node_modules`:

- `npx tsc --noEmit` exits 2 with 4 errors: `lists/[id].tsx:50`, `store/zones/[id].tsx:95` (route params untyped), `animated-icon.web.tsx:5` and `theme.ts:8` (CSS modules). The cause is the gitignored `.expo/` and `expo-env.d.ts` (`.gitignore`).
- `npx expo customize tsconfig.json` (with `CI=1 EXPO_OFFLINE=1`) exits 0, creates `expo-env.d.ts` and `.expo/types/router.d.ts`, and leaves `tsconfig.json` unchanged. After it, `tsc` exits 0. Expo documents this command for CI ([typed routes](https://docs.expo.dev/router/reference/typed-routes/)).
- The generated route types list the same routes as the local file, in a different order.
- A probe file with a type error makes `tsc` exit 2 after generation, so the gate does detect errors.
- `CLAUDE.md` tells readers to run `npx expo start` once for these files. The command above does it without a server; the note can be updated.
- Not covered: `src/lib/database.types.ts` is generated from the hosted schema (`scripts/gen-types.sh`). No planned gate detects drift between it and the migrations.

### 4. Jest

- Full run: 40 suites, 463 tests, all passing, about 7 s locally. The clean copy gives the same counts, also with `TZ=UTC LANG=C CI=true`. Jest does not need the generated type files.
- **Empty run:** `npx jest --ci <no match>` prints "No tests found, exiting with code 0". `node_modules/jest-expo/jest-preset.js:159` sets `passWithNoTests = true`. With `--passWithNoTests=false` the same run exits 1.
- **Skipped and focused tests:** a file with only `test.skip` exits 0. A file where `test.only` hides a throwing test also exits 0. Neither exists in `__tests__/` today (searched for `.only`, `.skip`, `.todo`, `xit`, `xdescribe`).
- Biome has `noFocusedTests` (recommended) and `noSkippedTests` (not recommended), both `warn` by default. Set them to `error` in `biome.json` to make the lint gate catch these.
- A failing probe test makes Jest exit 1.

### 5. Database tests (pgTAP)

- 11 files in `supabase/tests/`: the helper file plus 10 test files. Each declares a fixed `plan(n)`, so a file that stops early fails.
- Exit code 1 is documented for a failing test and also for a run that finds no tests (`Result: NOTESTS`). ([`test db` exit codes, v3.2.0](https://github.com/supabase/cli/blob/v3.2.0/apps/cli/src/commands/test/db/SIDE_EFFECTS.md)) Unlike Jest, no extra flag is needed for an empty run.
- **Local target only.** `supabase test db` targets the local stack by default in CLI 3.2.0 (`test-plan.md` §6.3). A hosted target needs `--remote`, and a non-TTY run is refused without `--yes` or `SUPABASE_YES`. The job must have no Supabase secrets, no `--remote` and no `SUPABASE_YES`; then it has no way to reach the hosted project. The repo does hold `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for the keep-alive; do not reference them here.
- **Starting the stack.** `supabase start` is the documented requirement and what §6.3 has been run with. `supabase db start` starts only Postgres; its documentation says it also runs the auth schema job and all migrations on a fresh volume, and the tests and migrations use only `auth.users` and `auth.uid()`. It should be enough and faster, but this was **not run**.
- A fresh runner has an empty volume, so each run applies all 8 migrations from zero. This also catches a migration that fails on a clean database.
- The CLI is pinned to `3.2.0` in `package.json` and the lockfile has its Linux binaries, so `npm ci` + `npx supabase` keeps one version. `supabase/setup-cli` would add a second place to pin.
- The helpers are vendored, so the tests make no network calls. The first run still pulls Docker images.

### 6. Workflow shape

- Latest action releases on 2026-12-30: `actions/checkout` v7.0.1, `actions/setup-node` v7.2.0. `setup-node` reads `.nvmrc` through `node-version-file`.
- `npm ci --dry-run --offline` exits 0, so the lockfile matches `package.json`. The lockfile includes the Linux Biome binaries. An install on Linux was not run.
- GitHub's rules for required checks ([troubleshooting](https://github.com/github/docs/blob/main/content/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks.md)):
  - a job skipped by `if:` reports success;
  - a workflow skipped by `paths:` stays pending and blocks the PR;
  - a job that depends on a failed job is skipped and may not block.
- Consequences: no `paths:` filter, no job-level `if:`, no `continue-on-error`. Mark each job as required directly, without a summary job.
- Recommended: trigger on `pull_request` and on `push` to `main`, `permissions: contents: read`, and two independent jobs: `checks` (Biome, type generation, `tsc`, Jest) and `database` (stack, pgTAP). In `checks`, a failed step stops the later ones; giving the later steps `if: ${{ !cancelled() }}` shows all failures in one run, and the job still fails.

### 7. Proving that each gate fails

Local probes in the clean copy show a non-zero exit for formatting, types, Jest and an empty Jest run. They do not prove the
workflow. The proof is a throwaway PR with one break per commit, recording the red run for each:

| Break | Expected red |
|---|---|
| a lint error | `checks`, Biome step |
| double quotes in a `.ts` file | `checks`, Biome step |
| wrong type; separately, a `href` to a missing route | `checks`, `tsc` step (the second proves the generated types are used) |
| a wrong expectation in a Jest test | `checks`, Jest step |
| `testPathIgnorePatterns` that excludes `__tests__` | `checks`, Jest step (empty run) |
| `grant select on public.stores to anon` in a throwaway migration | `database` (`access_catalog_test.sql`, §6.3) |

Then confirm that GitHub refuses the merge while a check is red, close the PR and delete its branch. The throwaway migration must
never be pushed to the hosted project.

### 8. Post-edit hook

- One hook exists: `PostToolUse` on `Write|Edit` formats the file with Biome and always exits 0 (`.claude/settings.json`). It only formats; lint errors are not reported to the agent.
- Measured `npx jest --findRelatedTests <file>`:

| Edited file | Related suites | Seconds |
|---|---|---|
| `src/lib/request.ts` | 22 | 7 |
| `src/constants/theme.ts` | 17 | 7 |
| `src/components/button.tsx` | 13 | 7 |
| `src/lib/store.ts` | 8 | 7 |
| `src/app/(app)/(lists)/lists/[id].tsx` | 1 | 5 |
| `supabase/config.toml`, `CLAUDE.md` | 0 | 2 |

- **Blind spot:** 4 suites render the app by path (`renderRouter('./src/app')`): `store-tab-refocus`, `new-device-restore`, `unreachable-backend` and `root-layout`. Jest cannot see that dependency. Editing `lists/[id].tsx` selects only `list-screen-test.tsx`; editing `account.tsx` selects only `account-screen-test.tsx`.
- The whole suite takes about as long as a large related run (7 s). A `Stop` hook that runs the full suite once per turn would cover the blind spot.
- To reach the agent, a failing hook must exit 2 and write to stderr; output from exit 0 is not shown to it ([hooks](https://code.claude.com/docs/en/hooks)). `async: true` does not block the agent, and `asyncRewake` with exit 2 wakes an idle session.
- Hooks can run in parallel, so tests may start before formatting ends. This does not change test results, but one script that formats and then tests is easier to reason about.
- Skip files outside `src/` and `__tests__/`: they cost about 2 s for zero tests. `passWithNoTests` is right here, unlike in CI.
- `.claude/settings.json` and `.claude/hooks/` are write-protected in the agent sandbox, so installing the hook needs the user's approval. `/10x-configure-hook` covers this work.

## Code References

- `.github/workflows/supabase-keep-alive.yml:4-7` - triggers of the only workflow
- `package.json` `scripts`, `jest` - lint without formatting; Jest configuration
- `biome.json` `files.includes`, `linter.rules` - scope and rules of the Biome gate
- `.gitignore` - `.expo/`, `expo-env.d.ts`
- `node_modules/jest-expo/jest-preset.js:159` - `passWithNoTests = true`
- `.claude/settings.json` `hooks.PostToolUse` - existing formatting hook
- `supabase/tests/000-setup-tests-hooks.sql:1-14` - vendored helpers, no network

## Architecture Insights

- Each gate has its own way to pass without checking anything: Biome through warnings, Jest through the preset, GitHub through skipped jobs. Each needs its own fix.
- CI checks more than `/verify`: the whole repo instead of changed files, plus the database. A green `/verify` therefore does not guarantee a green PR.

## Historical Context (from prior changes)

- `context/archive/2026-11-15-first-android-deploy/plan.md:44` - CI wiring was left out of scope. Still true: no CI exists.
- `context/foundation/infrastructure.md:40` - names GitHub Actions as the CI provider. This research keeps it.
- `context/foundation/test-plan.md` §4 - "10 pgTAP test files": supported when the helper file is not counted. "40 test files": supported.
- `context/foundation/lessons.md` - a deferred gap gets its own change folder. Apply it if planning defers the type-drift gap (finding 3).

## Related Research

- `context/archive/2026-12-28-testing-db-access/`, `context/archive/2026-12-28-testing-route-order-integrity/` - the pgTAP suite and its local runner
- `context/changes/testing-offline-backend/research.md` - origin of the whole-app tests

## Open Questions

For planning to decide:

1. **Fail on warnings?** Recommended: set only `noFocusedTests` and `noSkippedTests` to `error`, and fix the 3 existing warnings separately.
2. **`CLAUDE.md` and `scripts/reset-project.js`: format or exclude?** Recommended: format the script. Exclude `CLAUDE.md`, because course tooling may rewrite it.
3. **Hook: related tests per edit, or the full suite at the end of a turn?** The test plan recommends the per-edit hook. The full suite at `Stop` covers its blind spot at a similar cost; both can be used.
4. **May admins bypass the required checks?** The user is the repo admin. Recommended: no bypass.

To verify during implementation:

5. Does `supabase db start` suffice for the suite, and how long does the `database` job take on a runner?
6. Does the full suite pass on Linux? Every run here was on macOS.

Outside this change: the keep-alive workflow failed in 5 of its last 6 runs (2026-12-19 to 2026-12-27) and succeeded on
2026-12-29. The cause was not examined.
