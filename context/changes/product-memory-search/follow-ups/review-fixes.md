# Follow-ups from the implementation review

## Cancel quantity changes and adds that were reported as offline (F1)

- **Status**: open; needs its own change
- **Problem**: After 5 s the app says the change needs a connection, but a request still waiting to be sent can land
  later. Fixed for zone changes; `setItemQuantity` and `addListItem` have had the same gap since S-04.
- **Wanted**: Both pass the signal on with `.abortSignal(signal)`, as `setProductZone` and `sendItemMark` do.
- **Where**: `src/lib/list-items.ts`

## Show a confirmed quantity at once (F3)

- **Status**: open; needs its own change
- **Problem**: A saved quantity shows only when its refresh answers. If another change starts a newer refresh
  meanwhile, the row shows the old quantity until that one answers, and keeps it if that one fails.
- **Wanted**: The hook applies the confirmed quantity to its items and the saved copy, as `moveProduct` does for zones.
- **Where**: `src/hooks/use-list-items.ts`, `src/app/(app)/(lists)/lists/[id].tsx`

## Tell screen readers that a product moved (F4)

- **Status**: open; check on a phone first
- **Problem**: After Save the row is created again under another heading. Nothing announces it, and focus may be lost.
- **Wanted**: Check with TalkBack where focus goes. If the place is lost, announce for example "Milk moved to Bakery".
- **Where**: `src/components/list-items-view.tsx`
