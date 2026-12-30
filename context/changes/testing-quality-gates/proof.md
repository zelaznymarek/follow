# Proof that the quality gates fail

Date: 2026-12-30. PR [#16](https://github.com/zelaznymarek/follow/pull/16) broke every gate on purpose. It was closed without
merging, and its branch was deleted. GitHub removes run logs after a while, so the decisive lines are copied here.

## Run A

[Run 52800471342](https://github.com/zelaznymarek/follow/actions/runs/52800471342): `checks` and `database` failed.

| Break | Red step | Log |
|---|---|---|
| Double quotes in `src/lib/proof-formatting.ts` | Lint and formatting (Biome) | `File content differs from formatting output` |
| `debugger` in `src/lib/proof-lint.ts` | Lint and formatting (Biome) | `src/lib/proof-lint.ts:2:3 lint/suspicious/noDebugger` |
| `Href` to a route that does not exist | Typecheck | `proof-types.ts(3,14): error TS2322: Type '"/no-such-route"' is not assignable to type …` |
| Wrong expected value in `__tests__/store-test.ts` | Jest | `● fetchStore › returns null when the user has no store`, `1 failed, 462 passed` |
| Migration with `grant select on public.stores to anon` | Database tests (pgTAP) | `Failed test 2: "anon has no privilege on stores"`; also the schema guard (44) and `anon: reading stores is refused` (34) |

The type-drift step stayed green, as expected: a grant does not change the types.

## Run B

[Run 52800937340](https://github.com/zelaznymarek/follow/actions/runs/52800937340): `checks` and `database` failed.

| Break | Red step | Log |
|---|---|---|
| `test.only` above a failing test | Lint and formatting (Biome) | `__tests__/proof-only-test.ts:1:6 lint/suspicious/noFocusedTests` |
| `testPathIgnorePatterns` that excludes `__tests__` | Jest | `No tests found, exiting with code 1` |
| Migration that adds a column, types not regenerated | Database types match the migrations | `+ proof_note: string \| null;`, `database.types.ts does not match the migrations` |

pgTAP passed in this run, so for the last break the type-drift step was the only one that failed.

## Merge blocked

- With the PR ready for review and both checks red, `gh pr view 16 --json mergeStateStatus` returned `BLOCKED` after each run.
- The ruleset API reports `bypass_actors: []` and `current_user_can_bypass: never` for the repo admin.
- Merging was never attempted.
- For comparison, the green PR #15 was `CLEAN` under the same ruleset.
