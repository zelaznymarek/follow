# Quality Gates Implementation Plan

## Overview

Make every PR to `main` run lint, formatting, typecheck, Jest, the database tests and a database-type drift check, and make those
checks required for merging. Prove that each one can fail. Add a local hook that runs the Jest suite at the end of an agent turn.

## Current State Analysis

- The only workflow is `.github/workflows/supabase-keep-alive.yml`. `main` has no branch protection and no rulesets. The repo is public, so rulesets are available on GitHub Free.
- `npx biome ci .` fails today on the formatting of `CLAUDE.md` and `scripts/reset-project.js`. `npm run lint` does not check formatting.
- `tsc` fails on a clean checkout until `npx expo customize tsconfig.json` has generated the gitignored type files.
- Jest exits 0 when it finds no tests (`node_modules/jest-expo/jest-preset.js:159`).
- `src/lib/database.types.ts` is generated from the hosted project (`scripts/gen-types.sh`). Nothing compares it with the migrations.
- The one agent hook formats edited files (`.claude/settings.json`). None runs tests.

## Desired End State

- A PR to `main` shows two checks, `checks` and `database`. GitHub refuses to merge it while either is red or missing, for the admin too.
- Each step inside those jobs has been seen red on a deliberate break, with links to the runs in `context/foundation/test-plan.md`.
- `database.types.ts` is generated from the local stack, and CI fails when it does not match the migrations.
- When the agent ends a turn after changing code, a failing Jest suite sends it back once with the failure output.

### Key Discoveries:

- With `CLAUDE.md` excluded, `reset-project.js` formatted and the two test rules set to `error`, the repo passes `npx biome ci .` (tried on a clean copy). The 3 existing warnings do not fail it.
- `noFocusedTests` and `noSkippedTests` caught `test/it/describe.only`, `test.only.each`, `fit`, `test.skip`, `xit` and `xdescribe`. They do not catch `test.todo`.
- 10x-cli manages `CLAUDE.md` (`.claude/.10x-cli-manifest.json`), so formatting it by hand would not last.
- The hosted types contain an `__InternalSupabase.PostgrestVersion` block that local generation omits. The app typechecks without it (tried on a clean copy).
- `supabase test db` exits 1 for a failed test and for a run without tests (CLI 3.2.0 documentation).
- A job skipped by `if:` reports success to GitHub, and a workflow skipped by `paths:` stays pending.
- `package.json` `scripts` are part of the EAS runtime fingerprint. This plan does not touch `package.json`.

## What We're NOT Doing

- Failing a PR on Biome warnings, or fixing the 3 existing `useImportType` warnings.
- Detecting `test.todo`, or pgTAP's `skip()` and `todo()`. None is used today.
- A per-edit test hook. The end-of-turn hook replaces the test plan's recommendation, because related tests miss the 4 whole-app test files.
- Lint or typecheck in the end-of-turn hook. `/verify` and CI cover them.
- Requiring branches to be up to date with `main` before merging. The `push` run on `main` catches a bad combination after the merge.
- Checking that the hosted database matches the migrations. The pre-push dry run and human approval stay as they are.
- Builds, OTA updates, device tests or deployment from CI.
- Fixing the keep-alive workflow, which failed in 5 of its last 6 runs.

## Implementation Approach

Make each command strict and green locally first, so the first CI run tests the workflow and not old problems. Then add the workflow,
enforce it, and prove it with a PR that must never merge. The hook comes last because it does not affect the gate.

The work continues on the branch `tests`, which also holds the unmerged Phase 3 and 4 work. One PR covers all three.

## Critical Implementation Details

- **Permissions.** Supabase and Docker commands, `gh`, and edits to `.claude/settings.json` or `.claude/hooks/` do not work in the agent sandbox. `CLAUDE.md` requires asking before leaving it. Pushing, opening PRs and creating the ruleset each need the user's approval.
- **State sequencing.** Create the ruleset before the proof PR, because the proof includes GitHub blocking the merge. Never test this by trying to merge: read `mergeStateStatus`.
- **The proof PR contains broken migrations.** They must never reach the hosted project or `tests`. Create that branch in a separate worktree, and do not run any `--remote` command from it.

## Phase 1: Local baseline

### Overview

The Biome and type-generation commands that CI will run are strict, and they pass on this branch.

### Changes Required:

#### 1. Biome configuration

**File**: `biome.json`

**Intent**: Give CI a green starting point, and stop a focused or skipped test from hiding others.

**Contract**: `files.includes` gains `!CLAUDE.md`. `linter.rules.suspicious` sets `noFocusedTests` and `noSkippedTests` to `error`. The `noReactNativeRawText` options stay as they are.

#### 2. Starter script formatting

**File**: `scripts/reset-project.js`

**Intent**: Remove the last formatting error. Formatting only; never run this script.

**Contract**: output of `npx biome format --write scripts/reset-project.js`.

#### 3. Type generation from the local stack

**File**: `scripts/gen-types.sh`

**Intent**: Make the migrations the source of the types, so that CI can compare them without secrets and a migration PR can include its types before anything is pushed to hosted.

**Contract**: `sh scripts/gen-types.sh` writes `src/lib/database.types.ts` using `--local --schema public`. `sh scripts/gen-types.sh --check` writes nothing in the repo; it prints a diff and exits 1 when the file differs. Both modes exit non-zero, and leave the file untouched, when generation fails or its output has no `export type Database`. The header comment explains the new source and keeps the note about npm scripts.

#### 4. Regenerated types

**File**: `src/lib/database.types.ts`

**Intent**: Move to the local output once, so later diffs show only schema changes.

**Contract**: generated, never edited by hand. Review the diff: expect the `__InternalSupabase` block to go away. Any difference in a table, column or function means that hosted and the migrations disagree; stop and report it.

### Success Criteria:

#### Automated Verification:

- `npx biome ci .` exits 0
- `npx tsc --noEmit` passes
- `npx jest --ci --passWithNoTests=false` passes
- With the local stack freshly reset, `sh scripts/gen-types.sh --check` exits 0
- `sh scripts/gen-types.sh --check` exits 1 after a column is removed from the types file, and leaves the file unchanged
- `sh scripts/gen-types.sh` exits non-zero and leaves the types file unchanged when the stack is stopped

#### Manual Verification:

- The diff of `database.types.ts` shows no table, column or function change

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human before proceeding to the next phase.

---

## Phase 2: CI workflow

### Overview

Every PR to `main` runs all gates on a clean Linux runner.

### Changes Required:

#### 1. Workflow

**File**: `.github/workflows/ci.yml`

**Intent**: Run each gate as its own named step, so a red run says what broke.

**Contract**:

- Triggers: `pull_request` to `main`, and `push` to `main`. No `paths:` filter.
- `permissions: contents: read`. No `secrets.*`, no job-level `if:`, no `continue-on-error`. Each job has a `timeout-minutes`.
- Superseded runs are cancelled for PRs only; every push to `main` completes.
- Both jobs: `actions/checkout@v7`, `actions/setup-node@v7` with `node-version-file: .nvmrc` and the npm cache, `npm ci`.
- Job `checks`, steps in order: `npx biome ci .`; `npx expo customize tsconfig.json`; `npx tsc --noEmit`; `npx jest --ci --passWithNoTests=false`.
- Job `database`, steps in order: start the local database; `sh scripts/gen-types.sh --check`; `npx supabase test db`.
- Every gate step after the first has `if: ${{ !cancelled() }}`, so one run shows all failures. The job still fails when any step fails.
- No command contains `--remote`, `--linked` or `--yes`, and `SUPABASE_YES` is not set.
- Job names stay `checks` and `database`: the ruleset in Phase 3 refers to them.

Start the database with `npx supabase db start`, which should be enough: the tests use only `auth.users` and `auth.uid()`. If the auth schema or type generation does not work with it, use `npx supabase start` and exclude the services that are not needed.

#### 2. Pull request

**Intent**: Open the PR from `tests` to `main`, covering rollout Phases 3, 4 and 5, and get both jobs green.

**Contract**: do not merge it before Phase 3 is complete. A test that fails only on Linux is fixed, not skipped.

### Success Criteria:

#### Automated Verification:

- `npx supabase db start` followed by `npx supabase test db` passes locally from an empty volume, or the fallback is used and noted in the workflow
- `ci.yml` contains no `secrets.`, `--remote`, `--linked`, `--yes`, `SUPABASE_YES`, `continue-on-error` or `paths:`
- Both jobs are green on the PR
- The Jest log shows the same suite and test counts as a local run
- The pgTAP log lists every file in `supabase/tests/`

#### Manual Verification:

- The PR page shows `checks` and `database` as separate checks with readable step names

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human before proceeding to the next phase.

---

## Phase 3: Merge rule and proof

### Overview

The checks become required, and each gate is seen failing.

### Changes Required:

#### 1. Ruleset

**File**: `.github/rulesets/main.json`

**Intent**: Block merging to `main` while a check is red or missing, for everyone. Keep the definition in the repo so that it can be reviewed and applied again. GitHub does not read this file by itself.

**Contract**: body for `POST /repos/{owner}/{repo}/rulesets`: target `branch`, enforcement `active`, condition `~DEFAULT_BRANCH`, `bypass_actors: []`. Rules:

- `pull_request` with 0 required approvals (GitHub does not let authors approve their own PRs);
- `required_status_checks` for `checks` and `database`, both with `integration_id: 15368` (GitHub Actions), `strict_required_status_checks_policy: false`;
- `deletion` and `non_fast_forward`.

Apply it with `gh api` after the user approves. Emergency exit, to be documented in Phase 4: set the enforcement to `disabled`, merge, set it back to `active`.

#### 2. Proof PR

**Intent**: See every gate fail for its own reason, then discard the branch.

**Contract**: branch `proof/quality-gates` from `tests`, opened as a draft PR to `main` titled "DO NOT MERGE". Two commits. Push the second only after the first run ends, because a new push cancels the run in progress.

| Run | Break | Step expected red |
|---|---|---|
| A | double quotes in a `src/` file | Biome (formatting) |
| A | an unused import set as a lint error, or another rule with `error` severity | Biome (lint) |
| A | `href` to a route that does not exist | typecheck (also proves that route types were generated) |
| A | a wrong expectation in one Jest test | Jest |
| A | a migration with `grant select on public.stores to anon` | database tests (`access_catalog_test.sql`) |
| B | A's breaks reverted, then `test.only` in a file next to a failing test | Biome (`noFocusedTests`) |
| B | `testPathIgnorePatterns` that excludes `__tests__` | Jest ("No tests found, exiting with code 1") |
| B | a migration that adds a column, without regenerating the types | type drift |

For each row, confirm in the log that the step failed for the listed reason. In run A the drift step should stay green: a grant does not change the types.

#### 3. Clean-up

**Intent**: Leave nothing broken behind.

**Contract**: close the PR without merging; delete the remote branch, the local branch and the worktree. The runs stay available by link until GitHub's log retention ends, so copy the decisive log line of each row into the change folder as `proof.md`.

### Success Criteria:

#### Automated Verification:

- `gh api repos/zelaznymarek/follow/rulesets` lists the ruleset as `active` with no bypass actors
- Every row of the proof table has a red step for the listed reason, recorded in `proof.md` with its run link
- `gh pr view --json mergeStateStatus` reports `BLOCKED` for the proof PR once it is marked ready for review
- The proof PR is closed, its branch is gone, and `git log tests` contains none of its commits
- The `tests` PR is still green

#### Manual Verification:

- The merge button on the red proof PR is disabled for the repo admin, with no bypass option

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human before proceeding to the next phase.

---

## Phase 4: End-of-turn hook and documentation

### Overview

The agent finds out about a broken test before it hands work back, and the project documents describe the gates as they are.

### Changes Required:

#### 1. Hook script

**File**: `.claude/hooks/end-of-turn-tests.sh`

**Intent**: Run the full Jest suite when a turn ends, if code changed since the last green run. The suite takes about 7 seconds, so it does not need to be narrowed to related tests.

**Contract**: follows the Claude Code reference of the `10x-configure-hook` skill.

- Input: Stop payload on stdin. The checkout is the git root of the payload's `cwd`, not `$CLAUDE_PROJECT_DIR`.
- Runs Jest only when the fingerprint of the code differs from the one stored after the last green run. The fingerprint covers `HEAD`, the diff against it and untracked files, limited to what can change a Jest result: `src/`, `__tests__/`, `jest/`, `assets/`, `jest-setup.ts`, `package.json`, `package-lock.json`, `tsconfig.json`, `app.json`. Store it outside the repo, per checkout, and only after a green run.
- Green, or nothing changed: exit 0 without output.
- Red: exit 2 with a short header and the failing part of the Jest output on stderr.
- `stop_hook_active` is true: do not block again. If the last result was red, exit 0 with a `systemMessage`, so the user sees that tests still fail.
- Missing `jq` or Jest: visible failure (exit 2), never a silent pass.
- Uses `--ci --passWithNoTests=false` and plain output (`NO_COLOR=1`, `FORCE_COLOR=0`).

#### 2. Hook registration

**File**: `.claude/settings.json`

**Intent**: Register the script without changing the existing formatting hook.

**Contract**: a `Stop` entry with a timeout of 120 seconds. The script is found through `git rev-parse --show-toplevel`. A missing script must show as a hook error.

#### 3. Hook test

**File**: `__tests__/end-of-turn-hook-test.ts`

**Intent**: Keep the proof of the hook in the repo, where CI runs it.

**Contract**: runs the real script in a temporary git repo with a stub `node_modules/.bin/jest`, so Jest does not start itself. The fingerprint store also points at a temporary folder. Cases:

- failing suite: exit 2, output on stderr;
- passing suite: exit 0;
- no change since the last green run: Jest is not started;
- a new untracked test file: Jest is started;
- a change only in `context/`: Jest is not started;
- red, then an identical turn: Jest runs again and blocks again;
- `stop_hook_active` with a failing suite: exit 0 with a `systemMessage`;
- empty or unreadable payload: no crash;
- missing Jest: exit 2.

#### 4. Project instructions

**File**: `CLAUDE.md`

**Intent**: Replace instructions that this change makes wrong. Edit only the project sections; 10x-cli manages the course section.

**Contract**: in `## Tooling`:

- generate type files with `npx expo customize tsconfig.json` instead of `npx expo start`;
- `gen-types.sh` reads the local stack: write the migration, reset the local database, regenerate, commit both together. `--check` is the CI gate;
- name the two required checks and `npx biome ci .`.

#### 5. Test plan

**File**: `context/foundation/test-plan.md`

**Intent**: Describe the gates as shipped.

**Contract**:

- §3: Phase 5 row to `complete`.
- §4: the notes on CI and on the Claude Code hook.
- §5: lint, types, Jest and pgTAP are required in CI; add a row for type drift; the post-edit hook row becomes the end-of-turn hook.
- §6.3: replace "CI wiring is §3 Phase 5" with how the `database` job runs.
- §6.6: Phase 5 notes with links to `proof.md`, how to prove a new gate, the emergency exit from the ruleset, and the known limits: `test.todo`, warnings, and hosted parity.
- §8: the review dates.

### Success Criteria:

#### Automated Verification:

- `npx jest end-of-turn-hook` passes
- Removing the `stop_hook_active` guard makes its test case fail; restore it afterwards
- `npx biome ci .`, `npx tsc --noEmit` and the full Jest suite pass
- `jq . .claude/settings.json` succeeds, and the formatting hook entry is unchanged
- Both checks are green on the final commit of the `tests` PR

#### Manual Verification:

- In a new Claude Code session, a deliberately broken test sends the agent back once with the failure text
- In the same session, a question that changes no code does not start the tests
- The `tests` PR merges to `main` through GitHub, and the `push` run on `main` is green

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human.

---

## Testing Strategy

### Unit Tests:

- The hook script (Phase 4, change 3).

### Integration Tests:

- The proof PR (Phase 3) is the test of the workflow and the ruleset. It is not automated: repeat the matching row when a gate changes.

### Manual Testing Steps:

1. Open the red proof PR as the repo admin and check that the merge button is disabled.
2. In a new session, ask the agent to break an expectation in a test, and watch it being sent back once.
3. Ask a question without code changes and check that no tests run.

## Performance Considerations

- The Jest suite takes about 7 seconds locally. The duration of the `database` job is unknown until the first run, because it pulls Docker images each time.
- The hook adds about 7 seconds to a turn that changed code, and nothing noticeable to the others.

## Migration Notes

- Rollback: set the ruleset to `disabled`, then revert the workflow. If only the workflow is removed, the required checks never report and every PR stays blocked.
- Other open branches need `ci.yml` before they can merge. Update them from `main` after the `tests` PR merges.
- The order of work for a new migration changes: types are generated locally before the PR, not from hosted after the push. The dry run, dump and human approval before `db push --remote` do not change.

## References

- Related research: `context/changes/testing-quality-gates/research.md`
- Hook reference: `.claude/skills/10x-configure-hook/references/anthropic.md`
- Existing workflow: `.github/workflows/supabase-keep-alive.yml`
- Required checks: https://github.com/github/docs/blob/main/content/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks.md
- `supabase test db` exit codes: https://github.com/supabase/cli/blob/v3.2.0/apps/cli/src/commands/test/db/SIDE_EFFECTS.md
- Typed routes in CI: https://docs.expo.dev/router/reference/typed-routes/

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Local baseline

#### Automated

- [x] 1.1 `npx biome ci .` exits 0 — 5a2d7c6
- [x] 1.2 `npx tsc --noEmit` passes — 5a2d7c6
- [x] 1.3 `npx jest --ci --passWithNoTests=false` passes — 5a2d7c6
- [x] 1.4 With the local stack freshly reset, `sh scripts/gen-types.sh --check` exits 0 — 5a2d7c6
- [x] 1.5 `sh scripts/gen-types.sh --check` exits 1 after a column is removed from the types file, and leaves the file unchanged — 5a2d7c6
- [x] 1.6 `sh scripts/gen-types.sh` exits non-zero and leaves the types file unchanged when the stack is stopped — 5a2d7c6

#### Manual

- [ ] 1.7 The diff of `database.types.ts` shows no table, column or function change

### Phase 2: CI workflow

#### Automated

- [x] 2.1 `npx supabase db start` followed by `npx supabase test db` passes locally from an empty volume, or the fallback is used and noted in the workflow — 815818e
- [x] 2.2 `ci.yml` contains no `secrets.`, `--remote`, `--linked`, `--yes`, `SUPABASE_YES`, `continue-on-error` or `paths:` — 815818e
- [x] 2.3 Both jobs are green on the PR — 815818e
- [x] 2.4 The Jest log shows the same suite and test counts as a local run — 815818e
- [x] 2.5 The pgTAP log lists every file in `supabase/tests/` — 815818e

#### Manual

- [ ] 2.6 The PR page shows `checks` and `database` as separate checks with readable step names

### Phase 3: Merge rule and proof

#### Automated

- [x] 3.1 `gh api repos/zelaznymarek/follow/rulesets` lists the ruleset as `active` with no bypass actors — 6a7c108
- [x] 3.2 Every row of the proof table has a red step for the listed reason, recorded in `proof.md` with its run link — 6a7c108
- [x] 3.3 `gh pr view --json mergeStateStatus` reports `BLOCKED` for the proof PR once it is marked ready for review — 6a7c108
- [x] 3.4 The proof PR is closed, its branch is gone, and `git log tests` contains none of its commits — 6a7c108
- [x] 3.5 The `tests` PR is still green — 6a7c108

#### Manual

- [ ] 3.6 The merge button on the red proof PR is disabled for the repo admin, with no bypass option

### Phase 4: End-of-turn hook and documentation

#### Automated

- [x] 4.1 `npx jest end-of-turn-hook` passes — 44796bf
- [x] 4.2 Removing the `stop_hook_active` guard makes its test case fail; restore it afterwards — 44796bf
- [x] 4.3 `npx biome ci .`, `npx tsc --noEmit` and the full Jest suite pass — 44796bf
- [x] 4.4 `jq . .claude/settings.json` succeeds, and the formatting hook entry is unchanged — 44796bf
- [x] 4.5 Both checks are green on the final commit of the `tests` PR — 44796bf

#### Manual

- [ ] 4.6 In a new Claude Code session, a deliberately broken test sends the agent back once with the failure text
- [ ] 4.7 In the same session, a question that changes no code does not start the tests
- [ ] 4.8 The `tests` PR merges to `main` through GitHub, and the `push` run on `main` is green
