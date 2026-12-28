---
change_id: testing-db-access
title: Database access contract tests for owner access and stranger isolation
status: archived
created: 2026-12-28
updated: 2026-12-28
archived_at: 2026-12-28T16:54:26Z
---

## Notes

Open a change folder for rollout Phase 2 of context/foundation/test-plan.md: "Database access contract".
Risks covered: #3 (after a migration is pushed, the signed-in user can no longer read or write their own lists, store and zones; the app shows an empty screen rather than an error), #4 (abuse: another account reads or changes my lists, store, zones or products, directly or through a database function given my ids). Test types planned: database integration (pgTAP, reuses the Phase 1 runner: supabase/tests/, vendored basejump helpers 0.0.6, §6.3).
Risk response intent:
- #3: prove that on a clean database with all migrations applied, the owner can create, read, update and delete their own rows and execute the functions the app calls, and that anon gets nothing; assert the returned rows, not just "no error" (an RLS denial returns an empty result, not an error).
- #4: prove that user B cannot read, change, delete or attach to user A's rows, including through functions called with A's ids, and pair every denied write with a check that A's row is intact (an empty result alone is not proof of denial).
After creating the folder, follow the downstream continuation rule.
