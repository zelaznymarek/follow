import { readStored, removeStored, writeStored } from '@/lib/device-storage';

/** Whether an item was bought or is unavailable; `null` is unmarked, also after an undo. */
export type Mark = 'bought' | 'unavailable' | null;

/** The latest mark of an item that the account has not confirmed yet. */
export type WaitingMark = { itemId: string; listId: string; mark: Mark; markedAt: string };

/** `null` is a signed-in user whose id is unknown: their marks are kept in memory only. */
type UserId = string | null;

export type WaitingMarksChange = { userId: UserId; type: 'set' | 'dropped' };

type Listener = (change: WaitingMarksChange) => void;

/** A change that could not be saved; `mark` is `null` when the item's mark was dropped. */
type UnsavedChange = { markedAt: string; mark: WaitingMark | null };

const STORED_NAME = 'waiting-marks';

const listeners = new Set<Listener>();

/** Per user and item, the changes the device storage refused; they are drawn over the stored marks. */
const unsavedChanges = new Map<UserId, Map<string, UnsavedChange>>();

/**
 * Time of each item's last mark, in ms. Kept after delivery, so that a clock moved back while the app
 * runs cannot make the next mark look older than the delivered one.
 */
const lastMarkedAt = new Map<string, number>();

function isWaitingMark(value: unknown): value is WaitingMark {
  return (
    typeof value === 'object' &&
    value !== null &&
    'itemId' in value &&
    'listId' in value &&
    'mark' in value &&
    'markedAt' in value &&
    typeof value.itemId === 'string' &&
    typeof value.listId === 'string' &&
    (value.mark === null || value.mark === 'bought' || value.mark === 'unavailable') &&
    typeof value.markedAt === 'string' &&
    !Number.isNaN(Date.parse(value.markedAt))
  );
}

function isWaitingMarks(value: unknown): value is WaitingMark[] {
  return Array.isArray(value) && value.every(isWaitingMark);
}

/** All waiting marks of a user, oldest first. */
export function readWaitingMarks(userId: UserId): WaitingMark[] {
  const stored = userId === null ? null : readStored(userId, STORED_NAME, isWaitingMarks);
  const marks = new Map((stored ?? []).map((waiting) => [waiting.itemId, waiting]));

  for (const [itemId, unsaved] of unsavedChanges.get(userId) ?? []) {
    const saved = marks.get(itemId);
    // Another tab may have saved a later mark since.
    if (saved && Date.parse(saved.markedAt) > Date.parse(unsaved.markedAt)) {
      continue;
    }
    if (unsaved.mark) {
      marks.set(itemId, unsaved.mark);
    } else {
      marks.delete(itemId);
    }
  }

  return [...marks.values()].sort((a, b) => Date.parse(a.markedAt) - Date.parse(b.markedAt));
}

/** Saves the new marks; if that fails, remembers in memory what changed. */
function save(userId: UserId, marks: WaitingMark[], changes: [string, UnsavedChange][]): void {
  const saved =
    userId !== null &&
    (marks.length > 0
      ? writeStored(userId, STORED_NAME, marks)
      : removeStored(userId, STORED_NAME));
  if (saved) {
    // `marks` was read with the earlier unsaved changes applied, so those are saved now too.
    unsavedChanges.delete(userId);
  } else {
    unsavedChanges.set(userId, new Map([...(unsavedChanges.get(userId) ?? []), ...changes]));
  }
}

function notify(change: WaitingMarksChange): void {
  for (const listener of listeners) {
    listener(change);
  }
}

/** Remembers an item's mark until it is delivered, in place of the item's previous waiting mark. */
export function setWaitingMark(
  userId: UserId,
  { itemId, listId, mark }: Omit<WaitingMark, 'markedAt'>
): WaitingMark {
  const marks = readWaitingMarks(userId);
  const previous = marks.find((waiting) => waiting.itemId === itemId);

  // Always later than the item's previous mark, so quick swipes and a clock moved back keep their order.
  const time = Math.max(
    Date.now(),
    previous ? Date.parse(previous.markedAt) + 1 : 0,
    (lastMarkedAt.get(itemId) ?? 0) + 1
  );
  lastMarkedAt.set(itemId, time);

  const markedAt = new Date(time).toISOString();
  const waiting: WaitingMark = { itemId, listId, mark, markedAt };
  save(
    userId,
    [...marks.filter((other) => other.itemId !== itemId), waiting],
    [[itemId, { markedAt, mark: waiting }]]
  );
  notify({ userId, type: 'set' });
  return waiting;
}

function drop(userId: UserId, isDropped: (waiting: WaitingMark) => boolean): void {
  const marks = readWaitingMarks(userId);
  const dropped = marks.filter(isDropped);
  if (dropped.length === 0) {
    return;
  }
  save(
    userId,
    marks.filter((waiting) => !dropped.includes(waiting)),
    dropped.map(({ itemId, markedAt }) => [itemId, { markedAt, mark: null }])
  );
  notify({ userId, type: 'dropped' });
}

/** Drops exactly this mark; a newer mark of the same item stays. */
export function dropWaitingMark(
  userId: UserId,
  { itemId, markedAt }: Pick<WaitingMark, 'itemId' | 'markedAt'>
): void {
  drop(userId, (waiting) => waiting.itemId === itemId && waiting.markedAt === markedAt);
}

/** Drops the mark of an item that was removed. */
export function dropWaitingMarksOfItem(userId: UserId, itemId: string): void {
  drop(userId, (waiting) => waiting.itemId === itemId);
}

/** Drops the marks of a list that was removed. */
export function dropWaitingMarksOfList(userId: UserId, listId: string): void {
  drop(userId, (waiting) => waiting.listId === listId);
}

/** Calls `listener` after every change made in this tab; returns the function that stops it. */
export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
