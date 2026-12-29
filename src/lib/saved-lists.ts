import { readStored, removeStored, storedNames, writeStored } from '@/lib/device-storage';
import type { ListItem } from '@/lib/list-items';
import type { ShoppingList } from '@/lib/shopping-lists';
import {
  applyMarks,
  dropWaitingMarksOfItem,
  dropWaitingMarksOfList,
  isMark,
  isTime,
  type UserId,
  type WaitingMark,
} from '@/lib/waiting-marks';

/** The copy of one list that was opened on this device. */
export type OpenedList = { list: ShoppingList; items: ListItem[] };

const MY_LISTS_NAME = 'my-lists';
const OPENED_PREFIX = 'opened-list:';

/**
 * Lists removed while the app runs, per user. A load that started before the removal can still answer
 * with the list; ids are never used again, so such a list is not saved any more.
 */
const removedLists = new Set<string>();

function removedKey(userId: UserId, listId: string): string {
  return `${userId}:${listId}`;
}

function isRemoved(userId: UserId, listId: string): boolean {
  return removedLists.has(removedKey(userId, listId));
}

function isNamed(value: unknown): value is { id: string; name: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    'name' in value &&
    typeof value.id === 'string' &&
    typeof value.name === 'string'
  );
}

/** The position is optional: copies saved before the route order was loaded do not have it. */
function isZone(value: unknown): value is ListItem['zone'] {
  return isNamed(value) && (!('position' in value) || typeof value.position === 'number');
}

function isShoppingList(value: unknown): value is ShoppingList {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    'name' in value &&
    'createdAt' in value &&
    typeof value.id === 'string' &&
    (value.name === null || typeof value.name === 'string') &&
    isTime(value.createdAt)
  );
}

function isShoppingLists(value: unknown): value is ShoppingList[] {
  return Array.isArray(value) && value.every(isShoppingList);
}

function isListItem(value: unknown): value is ListItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    'quantity' in value &&
    'product' in value &&
    'zone' in value &&
    'mark' in value &&
    'markedAt' in value &&
    typeof value.id === 'string' &&
    (value.quantity === null || typeof value.quantity === 'string') &&
    isNamed(value.product) &&
    isZone(value.zone) &&
    isMark(value.mark) &&
    (value.markedAt === null || isTime(value.markedAt))
  );
}

function isOpenedList(value: unknown): value is OpenedList {
  return (
    typeof value === 'object' &&
    value !== null &&
    'list' in value &&
    'items' in value &&
    isShoppingList(value.list) &&
    Array.isArray(value.items) &&
    value.items.every(isListItem)
  );
}

function newestFirst(a: ShoppingList, b: ShoppingList): number {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt);
}

/** The saved rows of My lists, or `null` when none were saved. */
export function readMyLists(userId: UserId): ShoppingList[] | null {
  return userId === null ? null : readStored(userId, MY_LISTS_NAME, isShoppingLists);
}

/** The saved copy of one list, or `null` when it was never opened on this device. */
export function readOpenedList(userId: UserId, listId: string): OpenedList | null {
  return userId === null ? null : readStored(userId, OPENED_PREFIX + listId, isOpenedList);
}

/** Ids of the lists with a saved copy. */
export function openedListIds(userId: UserId): string[] {
  return userId === null
    ? []
    : storedNames(userId, OPENED_PREFIX).map((name) => name.slice(OPENED_PREFIX.length));
}

/**
 * Saves the loaded My lists and removes the copies of lists that are gone from the account. Only lists in
 * `openedBefore`, the copies that existed when the load started, can be proven gone: a list created and
 * opened during a slow load is missing from its answer too, so that one is kept. Returns the rows to show.
 */
export function saveMyLists(
  userId: UserId,
  loaded: ShoppingList[],
  openedBefore: string[]
): ShoppingList[] {
  const lists = loaded.filter(({ id }) => !isRemoved(userId, id));
  if (userId === null) {
    return lists;
  }
  const loadedIds = new Set(loaded.map(({ id }) => id));
  for (const id of openedListIds(userId).filter((openedId) => !loadedIds.has(openedId))) {
    if (openedBefore.includes(id)) {
      removeSavedList(userId, id);
      continue;
    }
    const opened = readOpenedList(userId, id);
    if (opened) {
      lists.push(opened.list);
    }
  }
  lists.sort(newestFirst);
  writeStored(userId, MY_LISTS_NAME, lists);
  return lists;
}

/** Saves a loaded list with its items, and adds it to the saved My lists so that it can be reached there. */
export function saveOpenedList(userId: UserId, opened: OpenedList): void {
  const { list } = opened;
  if (userId === null || isRemoved(userId, list.id)) {
    return;
  }
  writeStored(userId, OPENED_PREFIX + list.id, opened);

  const lists = readMyLists(userId) ?? [];
  if (!lists.some(({ id }) => id === list.id)) {
    writeStored(userId, MY_LISTS_NAME, [...lists, list].sort(newestFirst));
  }
}

/** Removes a list that no longer exists, with its waiting marks. */
export function removeSavedList(userId: UserId, listId: string): void {
  removedLists.add(removedKey(userId, listId));
  if (userId !== null) {
    removeStored(userId, OPENED_PREFIX + listId);
    const lists = readMyLists(userId);
    if (lists?.some(({ id }) => id === listId)) {
      writeStored(
        userId,
        MY_LISTS_NAME,
        lists.filter(({ id }) => id !== listId)
      );
    }
  }
  dropWaitingMarksOfList(userId, listId);
}

/** Removes an item that was taken off its list, with its waiting mark. */
export function removeSavedItem(userId: UserId, listId: string, itemId: string): void {
  const opened = readOpenedList(userId, listId);
  if (userId !== null && opened) {
    const items = opened.items.filter(({ id }) => id !== itemId);
    writeStored(userId, OPENED_PREFIX + listId, { ...opened, items });
  }
  dropWaitingMarksOfItem(userId, itemId);
}

/** Puts a product in the zone the account confirmed, in the saved copy of one list. */
export function moveSavedProduct(
  userId: UserId,
  listId: string,
  productId: string,
  zone: ListItem['zone']
): void {
  const opened = readOpenedList(userId, listId);
  if (userId !== null && opened) {
    const items = opened.items.map((item) =>
      item.product.id === productId ? { ...item, zone } : item
    );
    writeStored(userId, OPENED_PREFIX + listId, { ...opened, items });
  }
}

/**
 * Writes a mark the account confirmed into the saved copy of its list. Throws when the copy could not be
 * changed: the mark then has to keep waiting, or the copy would show the old one.
 */
export function saveDeliveredMark(userId: string, delivered: WaitingMark): void {
  const opened = readOpenedList(userId, delivered.listId);
  if (!opened) {
    return;
  }
  const items = applyMarks(opened.items, [delivered]);
  if (!writeStored(userId, OPENED_PREFIX + delivered.listId, { ...opened, items })) {
    throw new Error('The saved list could not be updated.');
  }
}
