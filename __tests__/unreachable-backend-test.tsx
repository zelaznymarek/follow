import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { act, renderRouter, screen } from 'expo-router/testing-library';
import type { ReactNode } from 'react';

import { createSupabaseFetch } from '@/lib/supabase-fetch';

// An unreachable backend must never look like a sign-out, an empty account or a deleted list. The whole
// app runs, with the real session provider, hooks, data modules, Supabase client and its `fetch` wrapper;
// only the network (`globalThis.fetch`) and the device storage are faked.

const URL_BASE = 'http://supabase.test';
const PUBLIC_KEY = 'publishable-key';
const STORAGE_KEY = 'follow-auth';

/** How long the start-up waits for the session, and a screen for its data. */
const START_UP_MS = 3_000;
const LOAD_MS = 5_000;

/** Longer than auth-js keeps retrying a refresh that fails for a network reason. */
const REFRESH_GIVES_UP_MS = 35_000;

/** Longer than auth-js answers from memory after a failed refresh, instead of asking the server. */
const REFRESH_PAUSE_MS = 61_000;

let mockClient: SupabaseClient | undefined;

// Created on first use, as the real module does: by then `renderRouter` has turned on the fake timers.
const mockGetClient = () => {
  mockClient ??= createClient(URL_BASE, PUBLIC_KEY, {
    auth: {
      storage: globalThis.localStorage,
      storageKey: STORAGE_KEY,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
    global: { fetch: createSupabaseFetch(PUBLIC_KEY, () => storage.has(STORAGE_KEY)) },
  });
  return mockClient;
};

jest.mock('@/lib/supabase', () => ({
  SUPABASE_STORAGE_KEY: 'follow-auth',
  getSupabase: () => mockGetClient(),
}));

// The splash overlay animates the native splash away; it is not part of this test.
jest.mock('@/components/animated-icon', () => ({
  ...jest.requireActual('@/components/animated-icon'),
  AnimatedSplashOverlay: () => null,
}));

// The Reanimated mock of expo-router/testing-library is too small for the real swipeable row; swipes are
// tested in swipe-to-mark-test.tsx.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  SwipeDirection: { LEFT: 'left', RIGHT: 'right' },
  default: ({ children }: { children: ReactNode }) => children,
}));

type Token = 'valid' | 'expired';
type Outcome = 'offline' | 'error';
type Server = (input: RequestInfo | URL, init?: RequestInit) => Response | Promise<Response>;

const TEXTS = {
  offline: {
    lists: "You're offline. Showing your lists saved on this phone.",
    list: "You're offline. Showing the list saved on this phone.",
    store: "You're offline — your store will load when you're back online.",
  },
  error: {
    lists: "Couldn't refresh your lists. Showing the copy saved on this phone.",
    list: "Couldn't refresh this list. Showing the copy saved on this phone.",
    store: "Couldn't load your store.",
  },
} as const;

const SAVED_LIST = { id: 'list-1', name: 'Weekly', createdAt: '2026-12-20T10:00:00Z' };
const OPENED_LIST = JSON.stringify({
  list: SAVED_LIST,
  items: [
    {
      id: 'item-1',
      quantity: null,
      product: { id: 'product-1', name: 'Milk' },
      zone: { id: 'zone-1', name: 'Dairy', position: 1 },
      mark: null,
      markedAt: null,
    },
  ],
});
const WAITING_MARKS = JSON.stringify([
  { itemId: 'item-1', listId: 'list-1', mark: 'bought', markedAt: '2026-12-21T10:00:00.000Z' },
]);

const storage = new Map<string, string>();
let respond: Server;
let requestedPaths: string[];
let unexpected: string[];
let userCount = 0;
let userId: string;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const rejects: Server = () => {
  throw new TypeError('Network request failed');
};

/** Never answers; like the real `fetch`, it rejects only when the caller aborts the request. */
const hangs: Server = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
  });

const paused: Server = () => json({ message: 'project paused' }, 540);
const emptyNotFound: Server = () => new Response('', { status: 404 });
const serverError: Server = () => json({ code: 'XX000', message: 'internal error' }, 500);
const loginPage: Server = () =>
  new Response('<!DOCTYPE html><html><body>Log in to the Wi-Fi</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });

/** Refreshes the token, and answers reads made with a user's token. "Party" is not saved on the phone. */
const works: Server = (input, init) => {
  const { pathname } = new URL(String(input));
  if (pathname === '/auth/v1/token') {
    return json({
      access_token: 'new-token',
      refresh_token: 'new-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      user: { id: userId, email: 'a@b.co' },
    });
  }
  const authorization = new Headers(init?.headers).get('Authorization');
  if (authorization !== 'Bearer valid-token' && authorization !== 'Bearer new-token') {
    return json({ code: '42501', message: 'permission denied' }, 401);
  }
  if (pathname === '/rest/v1/shopping_lists') {
    return json([
      { id: 'list-2', name: 'Party', created_at: '2026-12-22T10:00:00Z' },
      { id: 'list-1', name: 'Weekly', created_at: '2026-12-20T10:00:00Z' },
    ]);
  }
  unexpected.push(pathname);
  return json({ message: 'unexpected request' }, 400);
};

function savedKey(name: string): string {
  return `follow:v1:${userId}:${name}`;
}

function storeSession(token: Token) {
  storage.set(
    STORAGE_KEY,
    JSON.stringify({
      access_token: `${token}-token`,
      refresh_token: 'old-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: token === 'valid' ? Math.floor(Date.now() / 1000) + 3600 : 1_600_000_000,
      user: { id: userId, email: 'a@b.co' },
    })
  );
}

function storeLists() {
  storage.set(savedKey('my-lists'), JSON.stringify([SAVED_LIST]));
  storage.set(savedKey('opened-list:list-1'), OPENED_LIST);
}

async function wait(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

/** Starts the app on My lists. Two steps, because the signed-in screens mount only when an `act` ends. */
async function startApp() {
  await renderRouter('./src/app');
  await wait(START_UP_MS);
  await wait(LOAD_MS);
}

async function open(path: '/lists/list-1' | '/store') {
  await act(() => router.navigate(path));
  await wait(LOAD_MS);
}

function expectSignedIn() {
  expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeOnTheScreen();
  expect(storage.has(STORAGE_KEY)).toBe(true);
}

function expectNothingLooksEmpty() {
  expect(screen.queryByText('No lists yet')).not.toBeOnTheScreen();
  expect(screen.queryByText('Name your store')).not.toBeOnTheScreen();
  expect(screen.queryByText('This list no longer exists.')).not.toBeOnTheScreen();
}

/** The screen now open says exactly this, and neither the session nor any data seems lost. */
function expectOutage(place: keyof typeof TEXTS.offline, outcome: Outcome) {
  const other = outcome === 'offline' ? 'error' : 'offline';
  expect(screen.getByText(TEXTS[outcome][place])).toBeOnTheScreen();
  expect(screen.queryByText(TEXTS[other][place])).not.toBeOnTheScreen();
  expectSignedIn();
  expectNothingLooksEmpty();
}

beforeEach(() => {
  storage.clear();
  requestedPaths = [];
  unexpected = [];
  respond = works;
  // The data modules remember removed lists and running sends per user, also between tests.
  userCount += 1;
  userId = `user-${userCount}`;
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
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    requestedPaths.push(new URL(String(input)).pathname);
    return respond(input, init);
  });
  // Every outage is logged, by the wrapper or by the data modules.
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  await mockClient?.auth.stopAutoRefresh();
  mockClient = undefined;
  jest.restoreAllMocks();
  expect(unexpected).toEqual([]);
});

describe.each<[string, Server, Record<Token, Outcome>]>([
  ['rejects', rejects, { valid: 'offline', expired: 'offline' }],
  ['hangs', hangs, { valid: 'offline', expired: 'offline' }],
  [
    'answers 503',
    () => json({ message: 'unavailable' }, 503),
    { valid: 'offline', expired: 'offline' },
  ],
  ['answers 540 (paused project)', paused, { valid: 'offline', expired: 'offline' }],
  [
    'answers 544 (gateway timeout)',
    () => json({ message: 'timeout' }, 544),
    { valid: 'offline', expired: 'offline' },
  ],
  ['answers 404 with an empty body', emptyNotFound, { valid: 'offline', expired: 'offline' }],
  ['answers 500 with JSON', serverError, { valid: 'error', expired: 'offline' }],
  ['answers 200 with a Wi-Fi login page', loginPage, { valid: 'error', expired: 'offline' }],
])('when the server %s', (_case, server, outcomes) => {
  test.each<Token>(['valid', 'expired'])(
    'a shopper with a token that is %s stays signed in and keeps the saved list',
    async (token) => {
      storeSession(token);
      storeLists();
      respond = server;

      await startApp();
      expectOutage('lists', outcomes[token]);
      expect(screen.getByText('Weekly')).toBeOnTheScreen();

      await open('/lists/list-1');
      expectOutage('list', outcomes[token]);
      expect(screen.getByText('Milk')).toBeOnTheScreen();

      await open('/store');
      expectOutage('store', outcomes[token]);

      expect(storage.get(savedKey('opened-list:list-1'))).toBe(OPENED_LIST);
      expect(storage.get(savedKey('my-lists'))).toBe(JSON.stringify([SAVED_LIST]));
    }
  );
});

describe('while the backend is unreachable', () => {
  test('with nothing saved, the screens say offline and not empty', async () => {
    storeSession('valid');
    respond = paused;

    await startApp();
    expect(
      screen.getByText("You're offline — lists will load when you're back online.")
    ).toBeOnTheScreen();

    await open('/lists/list-1');
    expect(
      screen.getByText("This list hasn't been opened on this phone yet. Connect to load it.")
    ).toBeOnTheScreen();
    expectSignedIn();
    expectNothingLooksEmpty();
  });

  // By then auth-js has stopped retrying, so requests no longer wait for the refresh until the deadline.
  test.each<[string, Server]>([
    ['540', paused],
    ['500', serverError],
    ['a Wi-Fi login page', loginPage],
  ])('screens first opened after the refresh gave up on %s say offline', async (_case, server) => {
    storeSession('expired');
    storeLists();
    respond = server;
    await startApp();
    await wait(REFRESH_GIVES_UP_MS);

    await open('/lists/list-1');
    expectOutage('list', 'offline');
    expect(screen.getByText('Milk')).toBeOnTheScreen();

    await open('/store');
    expectOutage('store', 'offline');
  });

  test.each<[string, Server]>([
    ['a 540', paused],
    ['a 404 with an empty body', emptyNotFound],
  ])('a waiting mark is still stored after %s', async (_case, server) => {
    storeSession('valid');
    storeLists();
    storage.set(savedKey('waiting-marks'), WAITING_MARKS);
    // Only the mark fails: nothing else may be the reason why it is kept.
    respond = (input, init) =>
      new URL(String(input)).pathname === '/rest/v1/rpc/set_item_mark'
        ? server(input, init)
        : works(input, init);

    await startApp();

    expect(requestedPaths).toContain('/rest/v1/rpc/set_item_mark');
    expect(storage.get(savedKey('waiting-marks'))).toBe(WAITING_MARKS);
  });

  test('signing in says that the server cannot be reached', async () => {
    respond = paused;
    await startApp();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Email'), 'a@b.co');
    await user.type(screen.getByLabelText('Password'), 'secret123');
    await user.press(screen.getByRole('button', { name: 'Sign in' }));
    await wait(LOAD_MS);

    expect(requestedPaths).toContain('/auth/v1/token');
    expect(
      screen.getByText("Can't reach the server. Check your connection and try again.")
    ).toBeOnTheScreen();
  });
});

describe('Retry after the backend is back', () => {
  test('loads the lists and removes the message', async () => {
    storeSession('valid');
    storeLists();
    respond = paused;
    await startApp();
    expectOutage('lists', 'offline');
    const user = userEvent.setup();

    respond = works;
    await user.press(screen.getByRole('button', { name: 'Retry' }));
    await wait(LOAD_MS);

    expect(screen.getByText('Party')).toBeOnTheScreen();
    expect(screen.queryByText(TEXTS.offline.lists)).not.toBeOnTheScreen();
    expect(screen.queryByText(TEXTS.error.lists)).not.toBeOnTheScreen();
  });

  test('with an expired token, says offline until the token can be refreshed, then loads the lists', async () => {
    storeSession('expired');
    storeLists();
    respond = paused;
    await startApp();
    await wait(REFRESH_GIVES_UP_MS);
    const user = userEvent.setup();

    respond = works;
    await user.press(screen.getByRole('button', { name: 'Retry' }));
    await wait(LOAD_MS);
    expectOutage('lists', 'offline');
    expect(screen.queryByText('Party')).not.toBeOnTheScreen();

    await wait(REFRESH_PAUSE_MS);
    await user.press(screen.getByRole('button', { name: 'Retry' }));
    await wait(LOAD_MS);
    expect(screen.getByText('Party')).toBeOnTheScreen();
    expect(screen.queryByText(TEXTS.offline.lists)).not.toBeOnTheScreen();
    expectSignedIn();
  });
});
