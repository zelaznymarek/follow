import { isAuthRetryableFetchError } from '@supabase/supabase-js';

// Both real client modules run with the real auth-js; only `fetch` and the device storage are faked.

jest.mock('expo-sqlite/localStorage/install', () => ({}));

type Client = ReturnType<typeof import('@/lib/supabase').getSupabase>;

const STORAGE_KEY = 'follow-auth';

/** Longer than auth-js keeps retrying a refresh that fails for a network reason. */
const REFRESH_GIVES_UP_MS = 35_000;

/** Longer than auth-js answers from memory after a failed refresh, instead of asking the server. */
const REFRESH_PAUSE_MS = 61_000;

const EXPIRED_SESSION = JSON.stringify({
  access_token: 'old-token',
  refresh_token: 'old-refresh',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 1_600_000_000,
  user: { id: 'user-1', email: 'a@b.co' },
});

const storage = new Map<string, string>();
let respond: (input: RequestInfo | URL, init?: RequestInit) => Response;
let fetchMock: jest.SpyInstance;
let client: Client | undefined;

/** Loads a fresh copy of the module, as an app start does, and records the auth events it emits. */
function start(load: () => { getSupabase(): Client }) {
  client = load().getSupabase();
  const events: string[] = [];
  client.auth.onAuthStateChange((event) => {
    events.push(event);
  });
  return { client, auth: client.auth, events };
}

/** Lets auth-js run through its retries on fake time. */
async function settle<T>(request: Promise<T>): Promise<T> {
  await jest.advanceTimersByTimeAsync(REFRESH_GIVES_UP_MS);
  return request;
}

function noNetwork(): never {
  throw new TypeError('Network request failed');
}

/** Refreshes the token, and refuses data requests that do not carry the refreshed one. */
function workingServer(input: RequestInfo | URL, init?: RequestInit): Response {
  if (new URL(String(input)).pathname === '/auth/v1/token') {
    return new Response(
      JSON.stringify({
        access_token: 'new-token',
        refresh_token: 'new-refresh',
        token_type: 'bearer',
        expires_in: 3600,
        user: { id: 'user-1', email: 'a@b.co' },
      })
    );
  }
  if (new Headers(init?.headers).get('Authorization') !== 'Bearer new-token') {
    return new Response('{"code":"42501","message":"permission denied"}', { status: 401 });
  }
  return new Response('[{"id":"store-1"}]');
}

function requestedPaths(): string[] {
  return fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname);
}

beforeEach(() => {
  jest.resetModules();
  jest.useFakeTimers();
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.EXPO_PUBLIC_SUPABASE_KEY = 'publishable-key';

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

  fetchMock = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => respond(input, init));
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  await client?.auth.stopAutoRefresh();
  client = undefined;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe.each([
  ['native', () => require('@/lib/supabase') as typeof import('@/lib/supabase')],
  ['web', () => require('@/lib/supabase.web') as typeof import('@/lib/supabase.web')],
])('the %s client', (_platform, load) => {
  test.each([
    ['a 540 (paused project)', () => new Response('{"message":"paused"}', { status: 540 })],
    ['a 544 (gateway timeout)', () => new Response('{"message":"timeout"}', { status: 544 })],
    ['a 404 with an empty body', () => new Response('', { status: 404 })],
  ])('keeps an expired session after %s', async (_case, answer) => {
    storage.set(STORAGE_KEY, EXPIRED_SESSION);
    respond = answer;
    const { auth, events } = start(load);

    await settle(auth.getSession());

    expect(requestedPaths()).toContain('/auth/v1/token');
    expect(storage.get(STORAGE_KEY)).toBe(EXPIRED_SESSION);
    expect(events).not.toContain('SIGNED_OUT');
  });

  test('removes a session whose refresh the server rejects', async () => {
    storage.set(STORAGE_KEY, EXPIRED_SESSION);
    respond = () =>
      new Response(
        JSON.stringify({
          code: 400,
          error_code: 'refresh_token_not_found',
          msg: 'Invalid Refresh Token: Refresh Token Not Found',
        }),
        { status: 400 }
      );
    const { auth, events } = start(load);

    await settle(auth.getSession());

    expect(storage.has(STORAGE_KEY)).toBe(false);
    expect(events).toContain('SIGNED_OUT');
  });

  // The session provider shows a retryable error as "Can't reach the server…".
  test('signing in during a 540 returns a retryable error', async () => {
    respond = () => new Response('{"message":"paused"}', { status: 540 });
    const { auth } = start(load);

    const { error } = await settle(
      auth.signInWithPassword({ email: 'a@b.co', password: 'secret123' })
    );

    expect(isAuthRetryableFetchError(error)).toBe(true);
  });

  test('signing out during a 540 still clears the session', async () => {
    storage.set(STORAGE_KEY, EXPIRED_SESSION);
    respond = () => new Response('{"message":"paused"}', { status: 540 });
    const { auth, events } = start(load);

    await settle(auth.signOut({ scope: 'local' }));

    expect(storage.has(STORAGE_KEY)).toBe(false);
    expect(events).toContain('SIGNED_OUT');
  });

  test('after reconnecting with an expired token, reports offline until the token is refreshed', async () => {
    storage.set(STORAGE_KEY, EXPIRED_SESSION);
    respond = noNetwork;
    const { client, auth } = start(load);
    await settle(auth.getSession());

    respond = workingServer;
    fetchMock.mockClear();
    // Started, but not awaited: postgrest-js repeats a failed read, on fake time.
    const early = client
      .from('stores')
      .select('id')
      .then((response) => response);
    await jest.advanceTimersByTimeAsync(10_000);

    expect((await early).status).toBe(0);
    expect(requestedPaths()).toEqual([]);

    await jest.advanceTimersByTimeAsync(REFRESH_PAUSE_MS);
    const late = await client.from('stores').select('id');

    expect(late.status).toBe(200);
    expect(late.data).toEqual([{ id: 'store-1' }]);
    expect(requestedPaths()).toEqual(['/auth/v1/token', '/rest/v1/stores']);
  });
});
