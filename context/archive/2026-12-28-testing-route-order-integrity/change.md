---
change_id: testing-route-order-integrity
title: Test route-order integrity after zone edits and on revisited views
status: archived
created: 2026-12-28
updated: 2026-12-28
archived_at: 2026-12-28T16:55:33Z
---

## Notes

Open a change folder for rollout Phase 1 of context/foundation/test-plan.md: "Route-order integrity".
Risks covered: #1 (zones come in an order different from the user's route after an edge edit: first zone up, last zone down, deleting a middle zone, appending a new zone inline), #2 (after reordering zones on the Store tab, open views keep showing the old route until the app restarts). Test types planned: unit + integration.
Risk response intent:
- #1: prove that after any sequence of route edits the zone order read back from the account is contiguous, with every surviving zone exactly once and in the requested order; the oracle must not reuse production ordering code.
- #2: prove that after a reorder, navigating back to a view that shows zones or list contents renders the new order with no restart; do not mount the screen fresh with new data and do not mock the hook under test.
After creating the folder, follow the downstream continuation rule.
