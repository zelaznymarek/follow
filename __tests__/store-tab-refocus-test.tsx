import { userEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { act, renderRouter, screen } from 'expo-router/testing-library';
import type { ReactNode } from 'react';

import type { RequestResult } from '@/lib/request';
import type { MoveDirection, Store, Zone } from '@/lib/store';

// The real app tree (root Stack, NativeTabs, Store stack) and the real useStore: only the session, the
// Lists data and the Store data module are mocked. Under Jest, NativeTabs renders no tab bar, so the
// tabs are switched with router.navigate. The text typed into New zone guards against a fresh mount: a
// remounted Store screen would show Add zone closed and empty, so only the same instance keeps "Fro".

type StoreName = Pick<Store, 'id' | 'name'>;

jest.mock('@/hooks/use-session', () => ({
  useSession: () => ({
    status: 'signed-in',
    userId: null,
    email: 'a@b.co',
    signIn: jest.fn(),
    register: jest.fn(),
    signOut: jest.fn(),
  }),
}));

// The real provider talks to Supabase; the app tree only reads the (mocked) hook.
jest.mock('@/providers/session-provider', () => ({
  SessionProvider: ({ children }: { children: ReactNode }) => children,
}));

// My lists loads from Supabase; this test only needs the Lists tab to render.
jest.mock('@/lib/shopping-lists', () => ({
  fetchLists: () => Promise.resolve({ ok: true, data: [] }),
}));

const mockFetchStore = jest.fn<Promise<RequestResult<Store | null>>, []>();

jest.mock('@/lib/store', () => ({
  STORE_NAME_MAX_LENGTH: 80,
  ZONE_NAME_MAX_LENGTH: 40,
  fetchStore: () => mockFetchStore(),
  fetchZone: (_id: string): Promise<RequestResult<Zone | null>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
  createStore: (_name: string): Promise<RequestResult<StoreName, 'duplicate'>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
  renameStore: (_id: string, _name: string): Promise<RequestResult<StoreName>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
  addZone: (_storeId: string, _name: string): Promise<RequestResult<Zone, 'duplicate'>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
  moveZone: (_id: string, _direction: MoveDirection): Promise<RequestResult<void>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
  renameZone: (_id: string, _name: string): Promise<RequestResult<Zone, 'duplicate'>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
  deleteZone: (_id: string): Promise<RequestResult<void>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
}));

// Without a user id no session is checked, but the module loads the Supabase client.
jest.mock('@/lib/supabase', () => ({ getSupabase: jest.fn() }));

// The signed-in layout starts the sender, which needs the Supabase client.
jest.mock('@/lib/mark-sender', () => ({ startMarkSender: () => () => {} }));

// The splash overlay animates the native splash away; it is not part of this test.
jest.mock('@/components/animated-icon', () => ({
  ...jest.requireActual('@/components/animated-icon'),
  AnimatedSplashOverlay: () => null,
}));

const DAIRY: Zone = { id: 'zone-1', name: 'Dairy', position: 1 };
const BAKERY: Zone = { id: 'zone-2', name: 'Bakery', position: 2 };
const PRODUCE: Zone = { id: 'zone-3', name: 'Produce', position: 3 };

const STORE: Store = { id: 'store-1', name: 'Corner shop', zones: [DAIRY, BAKERY, PRODUCE] };

const ZONE_NAMES = /^(Dairy|Bakery|Produce)$/;

/** Waits until the Store screen shows exactly this route; the old one stays up while a reload runs. */
async function expectRoute(names: string[]) {
  await waitFor(() =>
    expect(screen.getAllByText(ZONE_NAMES).map((node) => node.props.children)).toEqual(names)
  );
}

beforeEach(() => {
  mockFetchStore.mockReset();
  mockFetchStore.mockResolvedValue({ ok: true, data: STORE });
});

describe('Store tab after switching tabs', () => {
  test('coming back from Lists reloads the route in the same Store screen', async () => {
    const app = await renderRouter('./src/app', { initialUrl: '/store' });
    await expectRoute(['Dairy', 'Bakery', 'Produce']);
    const user = userEvent.setup();

    await user.press(screen.getByRole('button', { name: 'Add zone' }));
    await user.type(screen.getByLabelText('New zone'), 'Fro');
    const callsBefore = mockFetchStore.mock.calls.length;

    await act(() => router.navigate('/'));
    expect(app.getPathname()).toBe('/');
    expect(await screen.findByText('No lists yet')).toBeOnTheScreen();
    // Meanwhile the route was reordered on another device.
    mockFetchStore.mockResolvedValue({
      ok: true,
      data: { ...STORE, zones: [BAKERY, DAIRY, PRODUCE] },
    });

    await act(() => router.navigate('/store'));
    expect(app.getPathname()).toBe('/store');

    await expectRoute(['Bakery', 'Dairy', 'Produce']);
    expect(screen.getByLabelText('New zone')).toHaveDisplayValue('Fro');
    expect(mockFetchStore).toHaveBeenCalledTimes(callsBefore + 1);
  });
});
