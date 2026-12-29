import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { userEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { act, renderRouter, screen } from 'expo-router/testing-library';

// FR-025: signing in on a phone with nothing stored brings back the store, its zones in route order and
// the remembered products with their zones. The whole app runs, with the real session provider, hooks,
// data modules and Supabase client; only the network (`fetch`) and the device storage are faked.

const URL_BASE = 'http://supabase.test';
const STORAGE_KEY = 'follow-auth';
const TOKEN = 'new-phone-token';

let mockClient: SupabaseClient;

jest.mock('@/lib/supabase', () => ({
  SUPABASE_STORAGE_KEY: 'follow-auth',
  getSupabase: () => mockClient,
}));

// The splash overlay animates the native splash away; it is not part of this test.
jest.mock('@/components/animated-icon', () => ({
  ...jest.requireActual('@/components/animated-icon'),
  AnimatedSplashOverlay: () => null,
}));

// What the account holds, as the database returns it. The route is neither alphabetical nor by id.
const STORE_ROW = {
  id: 'store-1',
  name: 'Corner shop',
  zones: [
    { id: 'zone-3', name: 'Produce', position: 1 },
    { id: 'zone-1', name: 'Dairy', position: 2 },
    { id: 'zone-2', name: 'Bakery', position: 3 },
  ],
};
const PRODUCT_ROWS = [
  { id: 'product-1', name: 'Apples', zone_id: 'zone-3' },
  { id: 'product-2', name: 'Milk', zone_id: 'zone-1' },
];
const LIST_ROW = { id: 'list-1', name: 'Weekly', created_at: '2026-12-20T10:00:00Z' };

const ZONE_NAMES = /^(Dairy|Bakery|Produce)$/;

const storage = new Map<string, string>();
let requests: URL[];
let unexpected: string[];
let storeFails: boolean;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** The server: signs in one user, and answers that user's reads only with the token it gave out. */
async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  const headers = new Headers(init?.headers);
  const method = init?.method ?? 'GET';
  requests.push(url);

  if (method === 'POST' && url.pathname === '/auth/v1/token') {
    expect(JSON.parse(String(init?.body))).toMatchObject({
      email: 'a@b.co',
      password: 'secret123',
    });
    return json({
      access_token: TOKEN,
      refresh_token: 'refresh',
      token_type: 'bearer',
      expires_in: 3600,
      user: { id: 'user-1', email: 'a@b.co' },
    });
  }
  if (method === 'GET' && headers.get('Authorization') === `Bearer ${TOKEN}`) {
    switch (url.pathname) {
      case '/rest/v1/stores':
        return storeFails ? json({ message: 'unavailable' }, 503) : rows([STORE_ROW], headers);
      case '/rest/v1/products':
        return rows(PRODUCT_ROWS, headers);
      case '/rest/v1/shopping_lists':
        return rows([LIST_ROW], headers);
      case '/rest/v1/list_items':
        return rows([], headers);
    }
  }
  unexpected.push(`${method} ${url.pathname}`);
  return json({ message: 'unexpected request' }, 400);
}

/** PostgREST answers a single-row request with the row itself. */
function rows(data: unknown[], headers: Headers): Response {
  return json(headers.get('Accept')?.includes('vnd.pgrst.object') ? data[0] : data);
}

/** Opens the app on a phone with nothing stored and signs in through the form. */
async function signInOnNewPhone() {
  expect(storage.size).toBe(0);
  await renderRouter('./src/app');
  const user = userEvent.setup();

  await user.type(await screen.findByLabelText('Email'), 'a@b.co');
  await user.type(screen.getByLabelText('Password'), 'secret123');
  await user.press(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByText('Weekly')).toBeOnTheScreen();
  return user;
}

async function expectRestoredStore() {
  expect(await screen.findByText('Corner shop')).toBeOnTheScreen();
  await waitFor(() =>
    expect(screen.getAllByText(ZONE_NAMES).map((node) => node.props.children)).toEqual([
      'Produce',
      'Dairy',
      'Bakery',
    ])
  );
  expect(screen.queryByText('Name your store')).not.toBeOnTheScreen();
}

beforeEach(() => {
  storage.clear();
  requests = [];
  unexpected = [];
  storeFails = false;
  const localStorage = {
    get length() {
      return storage.size;
    },
    key: (index: number) => [...storage.keys()][index] ?? null,
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage });
  mockClient = createClient(URL_BASE, 'publishable-key', {
    auth: {
      storage: localStorage,
      storageKey: STORAGE_KEY,
      // The token does not expire during a test, and the refresh timer would outlive it.
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
    },
    global: { fetch: fakeFetch },
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  expect(unexpected).toEqual([]);
});

describe('signing in on a new phone', () => {
  test('brings back the store, its zones in route order and the products with their zones', async () => {
    const user = await signInOnNewPhone();

    await act(() => router.navigate('/store'));
    await expectRestoredStore();
    // The fake server does not sort, so check that the app asks for the route order.
    const storeRequest = requests.find((url) => url.pathname === '/rest/v1/stores');
    expect(storeRequest?.searchParams.get('zones.order')).toBe('position.asc');

    await act(() => router.navigate('/'));
    await user.press(await screen.findByText('Weekly'));
    await user.type(await screen.findByLabelText('Product'), 'mi');
    expect(await screen.findByRole('button', { name: 'Milk, Dairy' })).toBeOnTheScreen();
  });

  test('a store that fails to load can be retried and is never offered as a new one', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    storeFails = true;
    const user = await signInOnNewPhone();

    await act(() => router.navigate('/store'));
    expect(await screen.findByText("Couldn't load your store.")).toBeOnTheScreen();
    expect(screen.queryByText('Name your store')).not.toBeOnTheScreen();
    expect(warn).toHaveBeenCalledWith('[store] fetchStore failed', expect.anything());

    storeFails = false;
    await user.press(screen.getByRole('button', { name: 'Retry' }));
    await expectRestoredStore();
  });
});
