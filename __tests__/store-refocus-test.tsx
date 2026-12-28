import { userEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen, testRouter } from 'expo-router/testing-library';
import { Alert, type AlertButton } from 'react-native';

import StoreLayout from '@/app/(app)/store/_layout';
import StoreScreen from '@/app/(app)/store/index';
import StoreNameScreen from '@/app/(app)/store/name';
import ZoneScreen from '@/app/(app)/store/zones/[id]';
import type { RequestResult } from '@/lib/request';
import type { MoveDirection, Store, Zone } from '@/lib/store';

// The real Store stack and the real useStore: only the data module (the hook's network edge) is
// mocked. Each test changes what the "server" answers before it navigates back, so it asserts that the
// Store tab shows what the server holds now, not an order computed here.

type StoreName = Pick<Store, 'id' | 'name'>;

const mockFetchStore = jest.fn<Promise<RequestResult<Store | null>>, []>();
const mockFetchZone = jest.fn<Promise<RequestResult<Zone | null>>, [string]>();
const mockMoveZone = jest.fn<Promise<RequestResult<void>>, [string, MoveDirection]>();
const mockRenameZone = jest.fn<Promise<RequestResult<Zone, 'duplicate'>>, [string, string]>();
const mockDeleteZone = jest.fn<Promise<RequestResult<void>>, [string]>();

jest.mock('@/lib/store', () => ({
  STORE_NAME_MAX_LENGTH: 80,
  ZONE_NAME_MAX_LENGTH: 40,
  fetchStore: () => mockFetchStore(),
  fetchZone: (id: string) => mockFetchZone(id),
  createStore: (_name: string): Promise<RequestResult<StoreName, 'duplicate'>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
  renameStore: (_id: string, _name: string): Promise<RequestResult<StoreName>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
  addZone: (_storeId: string, _name: string): Promise<RequestResult<Zone, 'duplicate'>> =>
    Promise.resolve({ ok: false, reason: 'error' }),
  moveZone: (id: string, direction: MoveDirection) => mockMoveZone(id, direction),
  renameZone: (id: string, name: string) => mockRenameZone(id, name),
  deleteZone: (id: string) => mockDeleteZone(id),
}));

const DAIRY: Zone = { id: 'zone-1', name: 'Dairy', position: 1 };
const BAKERY: Zone = { id: 'zone-2', name: 'Bakery', position: 2 };
const PRODUCE: Zone = { id: 'zone-3', name: 'Produce', position: 3 };
const FROZEN: Zone = { id: 'zone-4', name: 'Frozen', position: 4 };

const STORE: Store = { id: 'store-1', name: 'Corner shop', zones: [DAIRY, BAKERY, PRODUCE] };
const ZONES_BY_ID: Record<string, Zone> = { [BAKERY.id]: BAKERY, [PRODUCE.id]: PRODUCE };

const OFFLINE_LOAD = "You're offline — your store will load when you're back online.";
const ZONE_NAMES = /^(Dairy|Bakery|Bread|Produce|Frozen)$/;

function renderStoreStack() {
  return renderRouter(
    {
      'store/_layout': StoreLayout,
      'store/index': StoreScreen,
      'store/name': StoreNameScreen,
      'store/zones/[id]': ZoneScreen,
    },
    { initialUrl: '/store' }
  );
}

/** Waits until the Store screen shows exactly this route; the old one stays up while a reload runs. */
async function expectRoute(names: string[]) {
  await waitFor(() =>
    expect(screen.getAllByText(ZONE_NAMES).map((node) => node.props.children)).toEqual(names)
  );
}

/** Taps a zone row and waits for its zone screen, as a shopper opening it would. */
async function openZone(name: string) {
  await userEvent.setup().press(screen.getByText(name));
  return screen.findByLabelText('Zone name');
}

/** Answers the next confirmation dialog by pressing the button with this text. */
function answerConfirmation(answer: 'Cancel' | 'Delete') {
  jest.spyOn(Alert, 'alert').mockImplementationOnce((_title, _message, buttons?: AlertButton[]) => {
    buttons?.find((button) => button.text === answer)?.onPress?.();
  });
}

beforeEach(() => {
  jest.restoreAllMocks();
  mockFetchStore.mockReset();
  mockFetchZone.mockReset();
  mockMoveZone.mockReset();
  mockRenameZone.mockReset();
  mockDeleteZone.mockReset();
  mockFetchStore.mockResolvedValue({ ok: true, data: STORE });
  mockFetchZone.mockImplementation((id) => Promise.resolve({ ok: true, data: ZONES_BY_ID[id] }));
  mockMoveZone.mockResolvedValue({ ok: true, data: undefined });
  mockDeleteZone.mockResolvedValue({ ok: true, data: undefined });
});

describe('Store tab after a route edit on another screen', () => {
  test('renaming a zone and going back shows the new name in the same place', async () => {
    mockRenameZone.mockResolvedValue({ ok: true, data: { ...BAKERY, name: 'Bread' } });
    const router = await renderStoreStack();
    await expectRoute(['Dairy', 'Bakery', 'Produce']);
    const user = userEvent.setup();

    const field = await openZone('Bakery');
    mockFetchStore.mockResolvedValue({
      ok: true,
      data: { ...STORE, zones: [DAIRY, { ...BAKERY, name: 'Bread' }, PRODUCE] },
    });
    await user.clear(field);
    await user.type(field, 'Bread');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(router.getPathname()).toBe('/store');
    await expectRoute(['Dairy', 'Bread', 'Produce']);
    expect(mockFetchStore).toHaveBeenCalledTimes(2);
  });

  test('deleting a zone and going back removes it and keeps the rest in order', async () => {
    const router = await renderStoreStack();
    await expectRoute(['Dairy', 'Bakery', 'Produce']);

    await openZone('Bakery');
    mockFetchStore.mockResolvedValue({ ok: true, data: { ...STORE, zones: [DAIRY, PRODUCE] } });
    answerConfirmation('Delete');
    await userEvent.setup().press(screen.getByRole('button', { name: 'Delete zone' }));

    expect(mockDeleteZone).toHaveBeenCalledWith('zone-2');
    expect(router.getPathname()).toBe('/store');
    await expectRoute(['Dairy', 'Produce']);
    expect(screen.queryByText('Bakery')).not.toBeOnTheScreen();
  });

  test('after a reorder, leaving and coming back shows the route the server holds now', async () => {
    await renderStoreStack();
    await expectRoute(['Dairy', 'Bakery', 'Produce']);

    mockFetchStore.mockResolvedValue({
      ok: true,
      data: { ...STORE, zones: [DAIRY, { ...PRODUCE, position: 2 }, { ...BAKERY, position: 3 }] },
    });
    await userEvent.setup().press(screen.getByRole('button', { name: 'Move Produce up' }));
    expect(mockMoveZone).toHaveBeenCalledWith('zone-3', 'up');
    await expectRoute(['Dairy', 'Produce', 'Bakery']);

    await openZone('Produce');
    // Meanwhile the route changed again elsewhere (another device added a zone).
    mockFetchStore.mockResolvedValue({
      ok: true,
      data: {
        ...STORE,
        zones: [DAIRY, { ...PRODUCE, position: 2 }, { ...BAKERY, position: 3 }, FROZEN],
      },
    });
    await testRouter.back();

    await expectRoute(['Dairy', 'Produce', 'Bakery', 'Frozen']);
  });

  test('a reload that fails offline on the way back keeps the last route, with Retry', async () => {
    mockRenameZone.mockResolvedValue({ ok: true, data: { ...BAKERY, name: 'Bread' } });
    await renderStoreStack();
    await expectRoute(['Dairy', 'Bakery', 'Produce']);
    const user = userEvent.setup();

    const field = await openZone('Bakery');
    mockFetchStore.mockResolvedValue({ ok: false, reason: 'offline' });
    await user.clear(field);
    await user.type(field, 'Bread');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(OFFLINE_LOAD)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeOnTheScreen();
    await expectRoute(['Dairy', 'Bakery', 'Produce']);
    expect(screen.getByText('Corner shop')).toBeOnTheScreen();
  });
});
