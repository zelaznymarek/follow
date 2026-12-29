import { AppState, type AppStateStatus, Platform } from 'react-native';

import {
  RETRY_INTERVAL_MS,
  sendWaitingMarks,
  startMarkSender,
  subscribeDelivered,
} from '@/lib/mark-sender';
import { LOAD_TIMEOUT_MS } from '@/lib/request';
import { readOpenedList, saveOpenedList } from '@/lib/saved-lists';
import {
  dropWaitingMarksOfList,
  type Mark,
  readWaitingMarks,
  setWaitingMark,
} from '@/lib/waiting-marks';

type Response = { data: unknown; error: unknown; status: number };

// Only the Supabase client is faked: the real sender, request handling and waiting marks run.
const mockGetSession = jest.fn();
const mockSetItemMark = jest.fn<Promise<Response>, [args: Record<string, unknown>]>();

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: { getSession: mockGetSession },
    rpc: (_name: string, args: Record<string, unknown>) => ({
      abortSignal: () => mockSetItemMark(args),
    }),
  }),
}));

const SAVED: Response = { data: true, error: null, status: 200 };
const ITEM_GONE: Response = { data: false, error: null, status: 200 };
const OFFLINE: Response = { data: null, error: { message: 'Network request failed' }, status: 0 };
// The answer when the token could not be refreshed and supabase-js sent the publishable key instead.
const UNAUTHORIZED: Response = {
  data: null,
  error: { message: 'permission denied for function set_item_mark', code: '42501' },
  status: 401,
};

const storage = new Map<string, string>();
let storageFull = false;
let warn: jest.SpyInstance;

function signInAs(userId: string | null) {
  mockGetSession.mockResolvedValue({
    data: { session: userId && { user: { id: userId } } },
    error: null,
  });
}

/** Each mark is made a second after the previous one, so the sending order is certain. */
let clock = Date.parse('2026-12-28T12:00:00.000Z');

function setMark(itemId: string, mark: Mark = 'bought') {
  clock += 1000;
  const now = jest.spyOn(Date, 'now').mockReturnValue(clock);
  const waiting = setWaitingMark('user-1', { itemId, listId: 'list-1', mark });
  now.mockRestore();
  return waiting;
}

function waitingItems(userId = 'user-1') {
  return readWaitingMarks(userId).map(({ itemId }) => itemId);
}

function sentMarks() {
  return mockSetItemMark.mock.calls.map(([args]) => [args.p_item_id, args.p_mark]);
}

/** Lets pending promises settle, with real or fake timers. */
async function settle() {
  for (let i = 0; i < 50; i += 1) {
    await Promise.resolve();
  }
}

beforeAll(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (storageFull) {
          throw new Error('QuotaExceededError');
        }
        storage.set(key, value);
      },
      removeItem: (key: string) => void storage.delete(key),
    },
  });
});

beforeEach(() => {
  storage.clear();
  storageFull = false;
  mockGetSession.mockReset();
  mockSetItemMark.mockReset();
  mockSetItemMark.mockResolvedValue(SAVED);
  signInAs('user-1');
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe('sendWaitingMarks', () => {
  test('sends the oldest mark first and drops what the account confirmed', async () => {
    setMark('milk', 'bought');
    const bread = setMark('bread', null);

    await sendWaitingMarks('user-1');

    expect(sentMarks()).toEqual([
      ['milk', 'bought'],
      ['bread', null],
    ]);
    expect(mockSetItemMark).toHaveBeenLastCalledWith({
      p_item_id: 'bread',
      p_mark: null,
      p_marked_at: bread.markedAt,
    });
    expect(waitingItems()).toEqual([]);
  });

  test('sends one mark at a time', async () => {
    let answer: (response: Response) => void = () => {};
    mockSetItemMark.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    setMark('milk');
    setMark('bread');

    const run = sendWaitingMarks('user-1');
    await settle();
    expect(sentMarks()).toEqual([['milk', 'bought']]);

    answer(SAVED);
    await run;
    expect(sentMarks()).toHaveLength(2);
  });

  test('with nothing waiting the session is not even read', async () => {
    await sendWaitingMarks('user-1');

    expect(mockGetSession).not.toHaveBeenCalled();
  });

  test.each([
    ['no session', null],
    ["another user's session", 'user-2'],
  ])('%s: nothing is sent and the mark is kept', async (_case, sessionUser) => {
    signInAs(sessionUser);
    setMark('milk');

    await sendWaitingMarks('user-1');

    expect(mockSetItemMark).not.toHaveBeenCalled();
    expect(waitingItems()).toEqual(['milk']);
  });

  test('a session check that fails keeps the mark', async () => {
    mockGetSession.mockRejectedValue(new Error('storage failed'));
    setMark('milk');

    await sendWaitingMarks('user-1');

    expect(mockSetItemMark).not.toHaveBeenCalled();
    expect(waitingItems()).toEqual(['milk']);
  });

  test('a user change between two marks stops the run', async () => {
    setMark('milk');
    setMark('bread');
    mockSetItemMark.mockImplementationOnce(async () => {
      signInAs('user-2');
      return SAVED;
    });

    await sendWaitingMarks('user-1');

    expect(sentMarks()).toEqual([['milk', 'bought']]);
    expect(waitingItems()).toEqual(['bread']);
  });

  test('offline ends the run and keeps every mark', async () => {
    mockSetItemMark.mockResolvedValue(OFFLINE);
    setMark('milk');
    setMark('bread');

    await sendWaitingMarks('user-1');

    expect(mockSetItemMark).toHaveBeenCalledTimes(1);
    expect(waitingItems()).toEqual(['milk', 'bread']);
  });

  test('401 keeps the mark and does not block the others', async () => {
    mockSetItemMark.mockResolvedValueOnce(UNAUTHORIZED);
    setMark('milk');
    setMark('bread');

    await sendWaitingMarks('user-1');

    expect(sentMarks()).toEqual([
      ['milk', 'bought'],
      ['bread', 'bought'],
    ]);
    expect(waitingItems()).toEqual(['milk']);
  });

  test('a mark whose item is gone is dropped', async () => {
    mockSetItemMark.mockResolvedValue(ITEM_GONE);
    setMark('milk');

    await sendWaitingMarks('user-1');

    expect(waitingItems()).toEqual([]);
  });

  test.each([
    ['the session ended', null],
    ['another user signed in', 'user-2'],
  ])('an item reported gone after %s keeps its mark', async (_case, sessionUser) => {
    mockSetItemMark.mockImplementation(async () => {
      signInAs(sessionUser);
      return ITEM_GONE;
    });
    setMark('milk');

    await sendWaitingMarks('user-1');

    expect(waitingItems()).toEqual(['milk']);
  });

  test('a mark changed while it is sent is sent again', async () => {
    setMark('milk', 'bought');
    mockSetItemMark.mockImplementationOnce(async () => {
      setMark('milk', 'unavailable');
      return SAVED;
    });

    await sendWaitingMarks('user-1');

    expect(sentMarks()).toEqual([
      ['milk', 'bought'],
      ['milk', 'unavailable'],
    ]);
    expect(waitingItems()).toEqual([]);
  });

  test('calls during a run share it, and marks set during it are included', async () => {
    setMark('milk');

    const first = sendWaitingMarks('user-1');
    setMark('bread');
    const second = sendWaitingMarks('user-1');
    await Promise.all([first, second]);

    expect(second).toBe(first);
    expect(sentMarks()).toEqual([
      ['milk', 'bought'],
      ['bread', 'bought'],
    ]);
  });

  test('a mark of a list removed during the session check is not sent', async () => {
    setMark('milk');

    const run = sendWaitingMarks('user-1');
    dropWaitingMarksOfList('user-1', 'list-1');
    await run;

    expect(mockSetItemMark).not.toHaveBeenCalled();
  });

  test('a delivered mark is announced while it is still waiting', async () => {
    const waitingWhenAnnounced: string[][] = [];
    const listener = jest.fn(() => {
      waitingWhenAnnounced.push(waitingItems());
    });
    const stop = subscribeDelivered(listener);
    const milk = setMark('milk');

    await sendWaitingMarks('user-1');
    stop();

    expect(listener.mock.calls).toEqual([['user-1', milk]]);
    expect(waitingWhenAnnounced).toEqual([['milk']]);
    expect(waitingItems()).toEqual([]);
  });

  describe('with a saved copy of the list', () => {
    const LIST = { id: 'list-1', name: 'Weekend', createdAt: '2026-11-20T12:00:00Z' };
    const MILK = {
      id: 'milk',
      quantity: null,
      product: { id: 'product-1', name: 'Milk' },
      zone: { id: 'zone-1', name: 'Dairy' },
      mark: null,
      markedAt: null,
    };

    beforeEach(() => saveOpenedList('user-1', { list: LIST, items: [MILK] }));

    test('a delivered mark is written into it with its time, without any screen open', async () => {
      const { markedAt } = setMark('milk', 'bought');

      await sendWaitingMarks('user-1');

      expect(readOpenedList('user-1', 'list-1')?.items).toEqual([
        { ...MILK, mark: 'bought', markedAt },
      ]);
      expect(waitingItems()).toEqual([]);
    });

    test('a mark that could not be written into it keeps waiting', async () => {
      setMark('milk', 'bought');
      storageFull = true;

      await sendWaitingMarks('user-1');

      expect(waitingItems()).toEqual(['milk']);
    });
  });

  test('a mark that a subscriber could not take over keeps waiting; the rest are sent', async () => {
    const stop = subscribeDelivered((_userId, { itemId }) => {
      if (itemId === 'milk') {
        throw new Error('copy failed');
      }
    });
    setMark('milk');
    setMark('bread');

    await sendWaitingMarks('user-1');
    stop();

    expect(waitingItems()).toEqual(['milk']);
  });

  test('a session check without an answer is given up at the deadline and the mark is kept', async () => {
    jest.useFakeTimers();
    try {
      mockGetSession.mockReturnValue(new Promise(() => {}));
      setMark('milk');

      const run = sendWaitingMarks('user-1');
      jest.advanceTimersByTime(LOAD_TIMEOUT_MS);
      await run;

      expect(mockSetItemMark).not.toHaveBeenCalled();
      expect(waitingItems()).toEqual(['milk']);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('startMarkSender', () => {
  let stop: () => void;
  let onAppState: (state: AppStateStatus) => void;
  const removeAppState = jest.fn();
  let addAppStateListener: jest.SpyInstance;
  const originalState = AppState.currentState;

  beforeEach(() => {
    jest.useFakeTimers();
    stop = () => {};
    AppState.currentState = 'active';
    addAppStateListener = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, listener) => {
        onAppState = listener as typeof onAppState;
        return { remove: removeAppState } as unknown as ReturnType<
          typeof AppState.addEventListener
        >;
      });
  });

  afterEach(() => {
    stop();
    addAppStateListener.mockRestore();
    AppState.currentState = originalState;
    jest.useRealTimers();
  });

  test('sends at the start and after each new mark', async () => {
    setMark('milk');
    stop = startMarkSender('user-1');
    await settle();
    expect(waitingItems()).toEqual([]);

    setMark('bread');
    await settle();
    expect(waitingItems()).toEqual([]);
  });

  test('a mark that could not be sent is tried again every 30 s, in the foreground only', async () => {
    mockSetItemMark.mockResolvedValue(OFFLINE);
    stop = startMarkSender('user-1');
    setMark('milk');
    await settle();
    expect(mockSetItemMark).toHaveBeenCalledTimes(1);

    AppState.currentState = 'background';
    jest.advanceTimersByTime(RETRY_INTERVAL_MS);
    await settle();
    expect(mockSetItemMark).toHaveBeenCalledTimes(1);

    AppState.currentState = 'active';
    mockSetItemMark.mockResolvedValue(SAVED);
    jest.advanceTimersByTime(RETRY_INTERVAL_MS);
    await settle();
    expect(mockSetItemMark).toHaveBeenCalledTimes(2);
    expect(waitingItems()).toEqual([]);
  });

  test('sends when the app becomes active', async () => {
    mockSetItemMark.mockResolvedValueOnce(OFFLINE);
    setMark('milk');
    stop = startMarkSender('user-1');
    await settle();

    onAppState('background');
    await settle();
    expect(mockSetItemMark).toHaveBeenCalledTimes(1);

    onAppState('active');
    await settle();
    expect(waitingItems()).toEqual([]);
  });

  test('on web, sends when the browser is online again, until stopped', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'web' as typeof Platform.OS);
    const original = {
      addEventListener: window.addEventListener,
      removeEventListener: window.removeEventListener,
    };
    const online = new Set<() => void>();
    Object.assign(window, {
      addEventListener: (_type: string, listener: () => void) => void online.add(listener),
      removeEventListener: (_type: string, listener: () => void) => void online.delete(listener),
    });
    try {
      mockSetItemMark.mockResolvedValueOnce(OFFLINE);
      setMark('milk');
      const stopWeb = startMarkSender('user-1');
      await settle();
      expect(waitingItems()).toEqual(['milk']);

      for (const listener of online) {
        listener();
      }
      await settle();
      expect(waitingItems()).toEqual([]);

      stopWeb();
      expect(online.size).toBe(0);
    } finally {
      Object.assign(window, original);
      platform.restore();
    }
  });

  test('stopping ends all of it', async () => {
    startMarkSender('user-1')();

    setMark('milk');
    jest.advanceTimersByTime(RETRY_INTERVAL_MS);
    await settle();

    expect(mockSetItemMark).not.toHaveBeenCalled();
    expect(removeAppState).toHaveBeenCalled();
  });
});
