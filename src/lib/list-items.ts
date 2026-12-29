import type { Tables } from '@/lib/database.types';
import { type Query, type RequestResult, run, runUnique } from '@/lib/request';
import { getSupabase } from '@/lib/supabase';
import { isMark, type Mark, type WaitingMark } from '@/lib/waiting-marks';

/** Longest quantity; matches the database check on `list_items.quantity`. */
export const QUANTITY_MAX_LENGTH = 20;

export type ListItem = {
  id: string;
  quantity: string | null;
  product: { id: string; name: string };
  /** `position` is the zone's place on the route; copies saved by earlier versions do not have it. */
  zone: { id: string; name: string; position?: number };
  mark: Mark;
  /** When the mark was last changed, an undo included; `null` when the item was never marked. */
  markedAt: string | null;
};

/** Where a new product goes; `null` for a remembered one, which keeps its zone. */
export type ZoneChoice = { zoneId: string } | { newZoneName: string } | null;

export type NewListItem = { listId: string; name: string; quantity: string; zone: ZoneChoice };

type ListItemRow = Pick<Tables<'list_items'>, 'id' | 'quantity' | 'mark' | 'marked_at'> & {
  products: Pick<Tables<'products'>, 'id' | 'name'> & {
    zones: Pick<Tables<'zones'>, 'id' | 'name' | 'position'>;
  };
};

const LIST_ITEM_COLUMNS =
  'id, quantity, mark, marked_at, products(id, name, zones(id, name, position))';

function toListItem(row: ListItemRow): ListItem {
  const { zones: zone, ...product } = row.products;
  return {
    id: row.id,
    quantity: row.quantity,
    product,
    zone,
    mark: isMark(row.mark) ? row.mark : null,
    markedAt: row.marked_at,
  };
}

function runItems<T, U>(
  action: string,
  query: Query<T>,
  map: (data: T) => U
): Promise<RequestResult<U>> {
  return run('list-items', action, query, map);
}

/** The items on one list with their product and zone, in the order they were added. */
export function fetchListItems(listId: string): Promise<RequestResult<ListItem[]>> {
  return runItems(
    'fetchListItems',
    () =>
      getSupabase()
        .from('list_items')
        .select(LIST_ITEM_COLUMNS)
        .eq('list_id', listId)
        .order('created_at')
        .order('id')
        // postgrest-js otherwise retries a failed GET 3 times (1 s, 2 s, 4 s) before reporting offline.
        .retry(false),
    (rows) => rows.map(toListItem)
  );
}

/**
 * Adds a product to a list in one database call, creating the product and its zone when they are new,
 * and returns the item's id. A product already on the list is `duplicate`.
 */
export function addListItem({
  listId,
  name,
  quantity,
  zone,
}: NewListItem): Promise<RequestResult<string, 'duplicate'>> {
  return runUnique(
    'list-items',
    'addListItem',
    () =>
      getSupabase().rpc('add_list_item', {
        p_list_id: listId,
        p_name: name.trim(),
        // An undefined argument is left out of the request, so the function's `default null` applies.
        p_quantity: quantity.trim() || undefined,
        p_zone_id: zone && 'zoneId' in zone ? zone.zoneId : undefined,
        p_new_zone_name: zone && 'newZoneName' in zone ? zone.newZoneName.trim() : undefined,
      }),
    (id) => id
  );
}

/** Sets an item's quantity and returns what was saved; a blank quantity clears it. */
export function setItemQuantity(
  id: string,
  quantity: string
): Promise<RequestResult<string | null>> {
  return runItems(
    'setItemQuantity',
    () =>
      getSupabase()
        .from('list_items')
        .update({ quantity: quantity.trim() || null })
        .eq('id', id)
        .select('quantity')
        .single(),
    (row) => row.quantity
  );
}

/** Takes an item off its list; the product stays remembered. */
export function removeListItem(id: string): Promise<RequestResult<void>> {
  return runItems(
    'removeListItem',
    () => getSupabase().from('list_items').delete().eq('id', id),
    () => undefined
  );
}

/**
 * Sends one waiting mark. `true` means the item now holds this mark or a later one, `false` that the
 * item does not exist for the signed-in user. The request is cancelled at the deadline; one that reached
 * the server anyway is normally ignored as older. Only with a phone clock that is ahead can it replace a
 * newer mark, because the database stores a future time as its own.
 */
export function sendItemMark({
  itemId,
  mark,
  markedAt,
}: WaitingMark): Promise<RequestResult<boolean>> {
  return runItems(
    'sendItemMark',
    (signal) =>
      getSupabase()
        .rpc('set_item_mark', {
          p_item_id: itemId,
          // Null clears the mark. The generated type leaves null out, as it does for every argument.
          p_mark: mark as string,
          p_marked_at: markedAt,
        })
        .abortSignal(signal),
    (exists) => exists
  );
}
