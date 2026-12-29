# Follow-ups from the implementation review

## Show a products failure in place of the add form (F1)

- **Status**: open; needs its own change
- **Source**: `reviews/impl-review.md`, F1, Fix A
- **Problem**: When the items load but the remembered products fail, the list screen says it shows the copy
  saved on the phone, although the items are fresh. The message appears after the items, up to about 5 s
  later, and pushes the rows down.
- **Wanted**: `useListItems` reports the products failure apart from the items' state. The screen shows it with
  its own Retry where the add form goes, as `renderAddProduct` does for a store that fails to load. The "saved
  copy" messages are left for a failed title or items load.
- **Where**: `src/hooks/use-list-items.ts`, `src/app/(app)/(lists)/lists/[id].tsx`
- **Tests that pin today's behaviour and will change**: "slow products hold back only the form, and their
  failure keeps the items" and "items are shown and saved when only the products fail"
  (`__tests__/list-screen-test.tsx`); "do not hold back the items or their saved copy" and "keep their failure
  in place during a background reload" (`__tests__/use-list-items-test.tsx`)
- **Rollout**: JavaScript only, so an OTA update should be enough
