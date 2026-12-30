---
change_id: keep-readable-saved-items
title: Keep the readable items when one saved list item is malformed
status: new
created: 2026-12-30
updated: 2026-12-30
archived_at: null
---

## Notes

One malformed item in a list saved on the phone hides the whole list offline. `src/lib/saved-lists.ts:86-96` rejects the saved copy as a whole, so offline the list counts as never opened.

Found in context/changes/testing-offline-backend/research.md, finding 4; deferred by that change's plan and recorded as a known gap in context/foundation/test-plan.md §6.6.
