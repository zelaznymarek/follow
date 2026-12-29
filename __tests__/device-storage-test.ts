import {
  readStored,
  removeStored,
  storedNames,
  tryReadStored,
  writeStored,
} from '@/lib/device-storage';

const storage = new Map<string, string>();
const setItem = jest.fn((key: string, value: string) => void storage.set(key, value));

function installStorage(value: unknown) {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value });
}

function isNumbers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'number');
}

let warn: jest.SpyInstance;

beforeEach(() => {
  storage.clear();
  installStorage({
    get length() {
      return storage.size;
    },
    key: (index: number) => [...storage.keys()][index] ?? null,
    getItem: (key: string) => storage.get(key) ?? null,
    setItem,
    removeItem: (key: string) => void storage.delete(key),
  });
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

test('a value is stored under the versioned key of its account and read back', () => {
  expect(writeStored('user-1', 'numbers', [1, 2])).toBe(true);

  expect([...storage]).toEqual([['follow:v1:user-1:numbers', '[1,2]']]);
  expect(readStored('user-1', 'numbers', isNumbers)).toEqual([1, 2]);
  expect(readStored('user-2', 'numbers', isNumbers)).toBeNull();
  expect(warn).not.toHaveBeenCalled();
});

test('stored names are listed by prefix, for one account and this version only', () => {
  storage.set('follow:v1:user-1:list:a', '1');
  storage.set('follow:v1:user-1:other', '2');
  storage.set('follow:v1:user-1:list:b', '3');
  storage.set('follow:v1:user-2:list:c', '4');
  storage.set('follow:v2:user-1:list:d', '5');

  expect(storedNames('user-1', 'list:')).toEqual(['list:a', 'list:b']);
});

test('removing a value leaves other names, accounts and versions in place', () => {
  storage.set('follow:v1:user-1:numbers', '[1]');
  storage.set('follow:v1:user-1:other', '[2]');
  storage.set('follow:v1:user-2:numbers', '[3]');
  storage.set('follow:v2:user-1:numbers', '{"new":true}');

  expect(removeStored('user-1', 'numbers')).toBe(true);

  expect([...storage.keys()]).toEqual([
    'follow:v1:user-1:other',
    'follow:v1:user-2:numbers',
    'follow:v2:user-1:numbers',
  ]);
});

test.each([
  ['malformed JSON', '[1,'],
  ['the wrong shape', '["one"]'],
])('%s reads as null with a warning', (_case, raw) => {
  storage.set('follow:v1:user-1:numbers', raw);

  expect(readStored('user-1', 'numbers', isNumbers)).toBeNull();
  expect(warn).toHaveBeenCalledTimes(1);
});

test('a failed read is told apart from a missing value', () => {
  expect(tryReadStored('user-1', 'numbers', isNumbers)).toEqual({ ok: true, value: null });

  installStorage({
    getItem: () => {
      throw new Error('SQLITE_BUSY');
    },
  });

  expect(tryReadStored('user-1', 'numbers', isNumbers)).toEqual({ ok: false });
  expect(readStored('user-1', 'numbers', isNumbers)).toBeNull();
});

test('a failed write is logged and reported', () => {
  setItem.mockImplementationOnce(() => {
    throw new Error('QuotaExceededError');
  });

  expect(writeStored('user-1', 'numbers', [1])).toBe(false);
  expect(warn).toHaveBeenCalledTimes(1);
});

test('without storage (server render) a read is null and a write reports failure', () => {
  installStorage(undefined);

  expect(readStored('user-1', 'numbers', isNumbers)).toBeNull();
  expect(warn).not.toHaveBeenCalled();
  expect(writeStored('user-1', 'numbers', [1])).toBe(false);
});
