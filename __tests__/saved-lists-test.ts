import type { ListItem } from '@/lib/list-items';
import type * as SavedLists from '@/lib/saved-lists';
import type { ShoppingList } from '@/lib/shopping-lists';
import type * as WaitingMarks from '@/lib/waiting-marks';

const storage = new Map<string, string>();

let saved: typeof SavedLists;
let marks: typeof WaitingMarks;
let warn: jest.SpyInstance;

/** Loads the modules fresh, as after closing and reopening the app; only the device storage is kept. */
function restart() {
  jest.resetModules();
  saved = require('@/lib/saved-lists');
  marks = require('@/lib/waiting-marks');
}

const PARTY: ShoppingList = { id: 'party', name: 'Party', createdAt: '2026-11-20T12:00:00Z' };
const WEEKEND: ShoppingList = { id: 'weekend', name: null, createdAt: '2026-11-19T12:00:00Z' };

const MILK: ListItem = {
  id: 'milk',
  quantity: '2',
  product: { id: 'product-1', name: 'Milk' },
  zone: { id: 'zone-1', name: 'Dairy' },
  mark: null,
  markedAt: null,
};
const BREAD: ListItem = { ...MILK, id: 'bread', product: { id: 'product-2', name: 'Bread' } };

beforeEach(() => {
  storage.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return storage.size;
      },
      key: (index: number) => [...storage.keys()][index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
    },
  });
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  restart();
});

afterEach(() => {
  warn.mockRestore();
});

test('My lists and an opened list survive a restart, for their own account only', () => {
  saved.saveMyLists('user-1', [PARTY, WEEKEND], []);
  saved.saveOpenedList('user-1', { list: PARTY, items: [MILK] });

  restart();

  expect(saved.readMyLists('user-1')).toEqual([PARTY, WEEKEND]);
  expect(saved.readOpenedList('user-1', 'party')).toEqual({ list: PARTY, items: [MILK] });
  expect(saved.readMyLists('user-2')).toBeNull();
  expect(saved.readOpenedList('user-2', 'party')).toBeNull();
});

// Written by hand: this is what installed apps have on the device. Do not change it with the code.
test('the v1 format still loads', () => {
  storage.set(
    'follow:v1:user-1:my-lists',
    '[{"id":"party","name":"Party","createdAt":"2026-11-20T12:00:00+00:00"}]'
  );
  storage.set(
    'follow:v1:user-1:opened-list:party',
    '{"list":{"id":"party","name":"Party","createdAt":"2026-11-20T12:00:00+00:00"},"items":[' +
      '{"id":"milk","quantity":null,"product":{"id":"product-1","name":"Milk"},' +
      '"zone":{"id":"zone-1","name":"Dairy"},"mark":"bought","markedAt":"2026-12-28T12:00:00+00:00"}]}'
  );

  expect(saved.readMyLists('user-1')).toHaveLength(1);
  expect(saved.readOpenedList('user-1', 'party')?.items).toEqual([
    { ...MILK, quantity: null, mark: 'bought', markedAt: '2026-12-28T12:00:00+00:00' },
  ]);
});

describe('the route position of a zone', () => {
  const DAIRY = { id: 'zone-1', name: 'Dairy', position: 3 };

  test('stays in the copy when a mark is delivered or an item removed', () => {
    saved.saveOpenedList('user-1', {
      list: PARTY,
      items: [
        { ...MILK, zone: DAIRY },
        { ...BREAD, zone: DAIRY },
      ],
    });
    restart();

    saved.saveDeliveredMark('user-1', {
      itemId: 'milk',
      listId: 'party',
      mark: 'bought',
      markedAt: '2026-12-28T12:00:00.000Z',
    });
    saved.removeSavedItem('user-1', 'party', 'bread');

    expect(saved.readOpenedList('user-1', 'party')?.items).toEqual([
      { ...MILK, zone: DAIRY, mark: 'bought', markedAt: '2026-12-28T12:00:00.000Z' },
    ]);
  });

  test('is refused when it is not a number', () => {
    const zone = { ...DAIRY, position: '3' };
    storage.set(
      'follow:v1:user-1:opened-list:party',
      JSON.stringify({ list: PARTY, items: [{ ...MILK, zone }] })
    );

    expect(saved.readOpenedList('user-1', 'party')).toBeNull();
  });
});

test('without a user id nothing is saved', () => {
  expect(saved.saveMyLists(null, [PARTY], [])).toEqual([PARTY]);
  saved.saveOpenedList(null, { list: PARTY, items: [MILK] });

  expect(storage.size).toBe(0);
});

describe('saving My lists', () => {
  test('removes the copy and the waiting marks of a list that is gone', () => {
    saved.saveOpenedList('user-1', { list: PARTY, items: [MILK] });
    saved.saveOpenedList('user-1', { list: WEEKEND, items: [BREAD] });
    marks.setWaitingMark('user-1', { itemId: 'milk', listId: 'party', mark: 'bought' });
    marks.setWaitingMark('user-1', { itemId: 'bread', listId: 'weekend', mark: 'bought' });

    saved.saveMyLists('user-1', [WEEKEND], saved.openedListIds('user-1'));

    expect(saved.openedListIds('user-1')).toEqual(['weekend']);
    expect(marks.readWaitingMarks('user-1').map(({ itemId }) => itemId)).toEqual(['bread']);
    expect(saved.readMyLists('user-1')).toEqual([WEEKEND]);
  });

  test('keeps a list that was opened after the load started', () => {
    const openedBefore = saved.openedListIds('user-1');
    saved.saveOpenedList('user-1', { list: PARTY, items: [MILK] });

    expect(saved.saveMyLists('user-1', [WEEKEND], openedBefore)).toEqual([PARTY, WEEKEND]);
    expect(saved.readOpenedList('user-1', 'party')).not.toBeNull();
    expect(saved.readMyLists('user-1')).toEqual([PARTY, WEEKEND]);
  });
});

test('an opened list is added to the saved My lists, newest first', () => {
  saved.saveMyLists('user-1', [WEEKEND], []);

  saved.saveOpenedList('user-1', { list: PARTY, items: [] });

  expect(saved.readMyLists('user-1')).toEqual([PARTY, WEEKEND]);
});

test('a removed list does not come back from a load that started before', () => {
  saved.saveMyLists('user-1', [PARTY, WEEKEND], []);
  saved.saveOpenedList('user-1', { list: PARTY, items: [MILK] });

  saved.removeSavedList('user-1', 'party');
  saved.saveOpenedList('user-1', { list: PARTY, items: [MILK] });

  expect(saved.saveMyLists('user-1', [PARTY, WEEKEND], [])).toEqual([WEEKEND]);
  expect(saved.readOpenedList('user-1', 'party')).toBeNull();
});

test('a removed item leaves the copy with its waiting mark', () => {
  saved.saveOpenedList('user-1', { list: PARTY, items: [MILK, BREAD] });
  marks.setWaitingMark('user-1', { itemId: 'milk', listId: 'party', mark: 'bought' });

  saved.removeSavedItem('user-1', 'party', 'milk');

  expect(saved.readOpenedList('user-1', 'party')?.items).toEqual([BREAD]);
  expect(marks.readWaitingMarks('user-1')).toEqual([]);
});

test('after a restart with the clock moved back, a new mark is later than the delivered one', () => {
  saved.saveOpenedList('user-1', { list: PARTY, items: [MILK] });
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-28T12:00:00.000Z'));
  const input = { itemId: 'milk', listId: 'party', mark: 'bought' } as const;
  const delivered = marks.setWaitingMark('user-1', input);
  saved.saveDeliveredMark('user-1', delivered);
  marks.dropWaitingMark('user-1', delivered);

  restart();
  now.mockReturnValue(Date.parse('2026-12-28T11:00:00.000Z'));
  const item = saved.readOpenedList('user-1', 'party')?.items[0];
  const next = marks.setWaitingMark('user-1', { ...input, mark: null }, item?.markedAt);
  now.mockRestore();

  expect(item).toMatchObject({ mark: 'bought', markedAt: '2026-12-28T12:00:00.000Z' });
  expect(next.markedAt).toBe('2026-12-28T12:00:00.001Z');
});
