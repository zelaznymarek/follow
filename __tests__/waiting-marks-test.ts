import type * as WaitingMarks from '@/lib/waiting-marks';

const KEY = 'follow:v1:user-1:waiting-marks';
const NOON = Date.parse('2026-12-28T12:00:00.000Z');

const storage = new Map<string, string>();
let storageFull = false;
let storageUnreadable = false;

let marks: typeof WaitingMarks;
let now: jest.SpyInstance;
let warn: jest.SpyInstance;

/** Loads the module fresh, as after closing and reopening the app; only the device storage is kept. */
function restart() {
  jest.resetModules();
  marks = require('@/lib/waiting-marks');
}

function setMark(itemId: string, mark: WaitingMarks.Mark, listId = 'list-1') {
  return marks.setWaitingMark('user-1', { itemId, listId, mark });
}

function waiting(userId: string | null = 'user-1') {
  return marks.readWaitingMarks(userId).map(({ itemId, mark }) => [itemId, mark]);
}

beforeEach(() => {
  storage.clear();
  storageFull = false;
  storageUnreadable = false;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => {
        if (storageUnreadable) {
          throw new Error('SQLITE_BUSY');
        }
        return storage.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (storageFull) {
          throw new Error('QuotaExceededError');
        }
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        if (storageFull) {
          throw new Error('SQLITE_FULL');
        }
        storage.delete(key);
      },
    },
  });
  now = jest.spyOn(Date, 'now').mockReturnValue(NOON);
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  restart();
});

afterEach(() => {
  now.mockRestore();
  warn.mockRestore();
});

describe('stored marks', () => {
  test('survive a restart, an undo included', () => {
    setMark('milk', 'bought');
    setMark('bread', null);

    restart();

    expect(waiting()).toEqual([
      ['milk', 'bought'],
      ['bread', null],
    ]);
  });

  // Written by hand: this is what installed apps have on the device. Do not change it with the code.
  test('the v1 format still loads, oldest mark first', () => {
    storage.set(
      'follow:v1:user-1:waiting-marks',
      '[{"itemId":"bread","listId":"list-1","mark":"unavailable","markedAt":"2026-12-28T11:00:00.000Z"},' +
        '{"itemId":"eggs","listId":"list-2","mark":null,"markedAt":"2026-12-28T10:30:00.000Z"},' +
        '{"itemId":"milk","listId":"list-1","mark":"bought","markedAt":"2026-12-28T10:00:00.000Z"}]'
    );

    expect(marks.readWaitingMarks('user-1')).toEqual([
      { itemId: 'milk', listId: 'list-1', mark: 'bought', markedAt: '2026-12-28T10:00:00.000Z' },
      { itemId: 'eggs', listId: 'list-2', mark: null, markedAt: '2026-12-28T10:30:00.000Z' },
      {
        itemId: 'bread',
        listId: 'list-1',
        mark: 'unavailable',
        markedAt: '2026-12-28T11:00:00.000Z',
      },
    ]);
  });

  test('a newer format is left untouched', () => {
    storage.set('follow:v2:user-1:waiting-marks', '{"marks":{}}');

    const { markedAt } = setMark('milk', 'bought');
    marks.dropWaitingMark('user-1', { itemId: 'milk', markedAt });

    expect([...storage]).toEqual([['follow:v2:user-1:waiting-marks', '{"marks":{}}']]);
  });

  test('two accounts stay separate', () => {
    setMark('milk', 'bought');
    marks.setWaitingMark('user-2', { itemId: 'tea', listId: 'list-9', mark: 'unavailable' });

    marks.dropWaitingMarksOfItem('user-2', 'milk');

    expect(waiting('user-1')).toEqual([['milk', 'bought']]);
    expect(waiting('user-2')).toEqual([['tea', 'unavailable']]);
  });

  test('a mark another tab saved in the meantime is kept', () => {
    setMark('milk', 'bought');
    const stored = JSON.parse(storage.get(KEY) ?? '');
    const other = { ...stored[0], itemId: 'bread' };
    storage.set(KEY, JSON.stringify([...stored, other]));

    setMark('eggs', 'bought');

    expect(waiting().map(([itemId]) => itemId)).toEqual(['milk', 'bread', 'eggs']);
  });
});

describe('time of a mark', () => {
  test('two marks in the same millisecond keep their order, and only the last one waits', () => {
    expect(setMark('milk', 'bought').markedAt).toBe('2026-12-28T12:00:00.000Z');
    expect(setMark('milk', null).markedAt).toBe('2026-12-28T12:00:00.001Z');

    expect(waiting()).toEqual([['milk', null]]);
  });

  test('a clock moved back does not make a mark older than the waiting one, also after a restart', () => {
    setMark('milk', 'bought');
    restart();
    now.mockReturnValue(NOON - 60_000);

    expect(setMark('milk', null).markedAt).toBe('2026-12-28T12:00:00.001Z');
  });

  test('a clock moved back does not make a mark older than the delivered one', () => {
    marks.dropWaitingMark('user-1', setMark('milk', 'bought'));
    now.mockReturnValue(NOON - 60_000);

    expect(setMark('milk', null).markedAt).toBe('2026-12-28T12:00:00.001Z');
  });
});

describe('time of the mark an item was loaded with', () => {
  test('a new mark is later than it after a restart with the clock moved back', () => {
    restart();

    const { markedAt } = marks.setWaitingMark(
      'user-1',
      { itemId: 'milk', listId: 'list-1', mark: 'bought' },
      '2026-12-28T13:00:00.123456+00:00'
    );

    expect(markedAt).toBe('2026-12-28T13:00:00.124Z');
  });

  test('an earlier one changes nothing', () => {
    const { markedAt } = marks.setWaitingMark(
      'user-1',
      { itemId: 'milk', listId: 'list-1', mark: 'bought' },
      '2026-12-28T11:00:00+00:00'
    );

    expect(markedAt).toBe('2026-12-28T12:00:00.000Z');
  });
});

describe('applyMarks', () => {
  const ITEMS = [
    { id: 'milk', mark: null, markedAt: null },
    { id: 'bread', mark: 'bought' as const, markedAt: '2026-12-28T12:00:00+00:00' },
  ];

  test('puts a mark and its time on its item only', () => {
    expect(marks.applyMarks(ITEMS, [setMark('milk', 'unavailable')])).toEqual([
      { id: 'milk', mark: 'unavailable', markedAt: '2026-12-28T12:00:00.000Z' },
      ITEMS[1],
    ]);
  });

  test('leaves out a mark older than the one on the item', () => {
    now.mockReturnValue(NOON - 1000);

    expect(marks.applyMarks(ITEMS, [setMark('bread', null)])).toEqual(ITEMS);
  });
});

describe('dropping', () => {
  test('a mark is dropped only while its time still matches', () => {
    const first = setMark('milk', 'bought');
    const second = setMark('milk', 'unavailable');

    marks.dropWaitingMark('user-1', first);
    expect(waiting()).toEqual([['milk', 'unavailable']]);

    marks.dropWaitingMark('user-1', second);
    expect(waiting()).toEqual([]);
  });

  test('by item and by list leaves the others', () => {
    setMark('milk', 'bought', 'list-1');
    setMark('bread', 'bought', 'list-1');
    setMark('eggs', 'bought', 'list-2');
    setMark('tea', 'bought', 'list-2');

    marks.dropWaitingMarksOfItem('user-1', 'milk');
    marks.dropWaitingMarksOfList('user-1', 'list-2');

    expect(waiting()).toEqual([['bread', 'bought']]);
  });
});

describe('when the device cannot save', () => {
  test('a mark stays in memory over the stored one and is saved with the next change', () => {
    setMark('milk', 'bought');
    storageFull = true;

    setMark('milk', 'unavailable');
    expect(waiting()).toEqual([['milk', 'unavailable']]);

    storageFull = false;
    setMark('bread', 'bought');
    restart();
    expect(waiting()).toEqual([
      ['bread', 'bought'],
      ['milk', 'unavailable'],
    ]);
  });

  test('a dropped mark does not come back from storage', () => {
    const mark = setMark('milk', 'bought');
    storageFull = true;

    marks.dropWaitingMark('user-1', mark);

    expect(waiting()).toEqual([]);
  });

  test('without a user id marks are kept in memory and nothing is stored', () => {
    marks.setWaitingMark(null, { itemId: 'milk', listId: 'list-1', mark: 'bought' });

    expect(waiting(null)).toEqual([['milk', 'bought']]);
    expect(storage.size).toBe(0);
  });
});

describe('when the device cannot read', () => {
  test('a new mark does not erase the stored ones and is saved with the next change', () => {
    setMark('milk', 'bought');
    setMark('bread', 'unavailable');
    storageUnreadable = true;

    setMark('eggs', 'bought');
    expect(waiting()).toEqual([['eggs', 'bought']]);

    storageUnreadable = false;
    expect(waiting()).toEqual([
      ['milk', 'bought'],
      ['bread', 'unavailable'],
      ['eggs', 'bought'],
    ]);

    setMark('tea', 'bought');
    restart();
    expect(waiting().map(([itemId]) => itemId)).toEqual(['milk', 'bread', 'eggs', 'tea']);
  });

  test('dropping the only mark it knows of leaves the stored ones', () => {
    setMark('milk', 'bought');
    storageUnreadable = true;

    marks.dropWaitingMark('user-1', setMark('eggs', 'bought'));

    storageUnreadable = false;
    expect(waiting()).toEqual([['milk', 'bought']]);
  });
});

test('subscribers hear about every change until they stop', () => {
  const listener = jest.fn();
  const stop = marks.subscribe(listener);

  const mark = setMark('milk', 'bought');
  marks.dropWaitingMark('user-1', mark);
  marks.dropWaitingMark('user-1', mark);
  stop();
  setMark('bread', 'bought');

  expect(listener.mock.calls).toEqual([
    [{ userId: 'user-1', type: 'set' }],
    [{ userId: 'user-1', type: 'dropped' }],
  ]);
});
