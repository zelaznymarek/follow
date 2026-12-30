import { fireEvent, userEvent, waitFor } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { act, renderRouter, screen, testRouter } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { Alert, type AlertButton, Text } from 'react-native';

import ListScreen from '@/app/(app)/(lists)/lists/[id]';
import { Colors } from '@/constants/theme';
import type { ListItem, NewListItem, ZoneChoice } from '@/lib/list-items';
import { sendWaitingMarks, startMarkSender } from '@/lib/mark-sender';
import type { Product } from '@/lib/products';
import type { RequestResult } from '@/lib/request';
import { readMyLists, readOpenedList } from '@/lib/saved-lists';
import type { ListsResult, ShoppingList } from '@/lib/shopping-lists';
import type { Store, Zone } from '@/lib/store';
import { readWaitingMarks, setWaitingMark } from '@/lib/waiting-marks';

const mockFetchList = jest.fn<Promise<ListsResult<ShoppingList | null>>, [string]>();
const mockDeleteList = jest.fn<Promise<ListsResult<null>>, [string]>();

jest.mock('@/lib/shopping-lists', () => ({
  fetchList: (id: string) => mockFetchList(id),
  deleteList: (id: string) => mockDeleteList(id),
}));

const mockFetchListItems = jest.fn<Promise<RequestResult<ListItem[]>>, [string]>();
const mockAddListItem = jest.fn<Promise<RequestResult<string, 'duplicate'>>, [NewListItem]>();
const mockSetItemQuantity = jest.fn<Promise<RequestResult<string | null>>, [string, string]>();
const mockRemoveListItem = jest.fn<Promise<RequestResult<void>>, [string]>();
const mockFetchProducts = jest.fn<Promise<RequestResult<Product[]>>, []>();
const mockSetProductZone = jest.fn<Promise<RequestResult<Zone>>, [string, ZoneChoice]>();
const mockFetchStore = jest.fn<Promise<RequestResult<Store | null>>, []>();

let mockUserId: string | null = 'user-1';
const mockGetSession = jest.fn();
const mockSetItemMark = jest.fn<Promise<unknown>, [args: Record<string, unknown>]>();

jest.mock('@/hooks/use-session', () => ({ useSession: () => ({ userId: mockUserId }) }));

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: { getSession: mockGetSession },
    rpc: (_name: string, args: Record<string, unknown>) => ({
      abortSignal: () => mockSetItemMark(args),
    }),
  }),
}));

/** The account the app shows, and the one the Supabase client sends requests as. */
function signInAs(userId: string | null, sessionUserId = userId) {
  mockUserId = userId;
  mockGetSession.mockResolvedValue({
    data: { session: sessionUserId && { user: { id: sessionUserId } } },
    error: null,
  });
}

const storage = new Map<string, string>();

beforeAll(() => {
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
});

jest.mock('@/lib/list-items', () => ({
  QUANTITY_MAX_LENGTH: 20,
  fetchListItems: (listId: string) => mockFetchListItems(listId),
  addListItem: (item: NewListItem) => mockAddListItem(item),
  setItemQuantity: (id: string, quantity: string) => mockSetItemQuantity(id, quantity),
  removeListItem: (id: string) => mockRemoveListItem(id),
  // Marks are sent by the real code; only the Supabase client is faked.
  sendItemMark:
    jest.requireActual<typeof import('@/lib/list-items')>('@/lib/list-items').sendItemMark,
}));

// The Reanimated mock of expo-router/testing-library is too small for the real swipeable row; swipes are
// tested in swipe-to-mark-test.tsx.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  SwipeDirection: { LEFT: 'left', RIGHT: 'right' },
  default: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('@/lib/products', () => ({
  // The name matching is pure, so the screen is tested with the real one.
  ...jest.requireActual<typeof import('@/lib/products')>('@/lib/products'),
  fetchProducts: () => mockFetchProducts(),
  setProductZone: (id: string, zone: ZoneChoice) => mockSetProductZone(id, zone),
}));

jest.mock('@/lib/store', () => ({
  ZONE_NAME_MAX_LENGTH: 40,
  fetchStore: () => mockFetchStore(),
}));

const LIST: ShoppingList = { id: 'list-1', name: 'Weekend', createdAt: '2026-11-20T12:00:00Z' };

const DAIRY: Zone = { id: 'zone-1', name: 'Dairy', position: 1 };
const BAKERY: Zone = { id: 'zone-2', name: 'Bakery', position: 2 };
const STORE: Store = { id: 'store-1', name: 'Corner shop', zones: [DAIRY, BAKERY] };

const MILK: Product = { id: 'product-1', name: 'Milk', zoneId: DAIRY.id };

const MILK_ITEM: ListItem = {
  id: 'item-1',
  quantity: '2',
  product: { id: MILK.id, name: MILK.name },
  zone: DAIRY,
  mark: null,
  markedAt: null,
};
const BREAD_ITEM: ListItem = {
  id: 'item-2',
  quantity: null,
  product: { id: 'product-2', name: 'Bread' },
  zone: BAKERY,
  mark: null,
  markedAt: null,
};

const NEVER_OPENED = "This list hasn't been opened on this phone yet. Connect to load it.";

/** The zone headings and product names from top to bottom, as the shopper reads them. */
function shownOutline() {
  return screen
    .getAllByText(/^(Dairy|Chilled|Bakery|Frozen|Milk|Bread|Peas|Rolls)$/)
    .map((node) => node.props.children);
}

/** Opens the list on top of a My lists stub, as tapping a row would. */
async function openList() {
  const router = await renderRouter({
    _layout: () => <Stack />,
    index: () => <Text>My lists screen</Text>,
    'lists/[id]': ListScreen,
    store: () => <Text>Store screen</Text>,
  });
  await testRouter.push('/lists/list-1');
  return router;
}

/** Answers the next confirmation dialog by pressing the button with this text. */
function answerConfirmation(answer: 'Cancel' | 'Delete' | 'Remove') {
  return jest
    .spyOn(Alert, 'alert')
    .mockImplementationOnce((_title, _message, buttons?: AlertButton[]) => {
      buttons?.find((button) => button.text === answer)?.onPress?.();
    });
}

beforeEach(() => {
  jest.restoreAllMocks();
  storage.clear();
  signInAs('user-1');
  mockFetchList.mockReset();
  mockDeleteList.mockReset();
  mockFetchList.mockResolvedValue({ ok: true, data: LIST });
  mockDeleteList.mockResolvedValue({ ok: true, data: null });
  mockFetchListItems.mockReset().mockResolvedValue({ ok: true, data: [] });
  mockAddListItem.mockReset().mockResolvedValue({ ok: true, data: 'item-new' });
  mockSetItemQuantity.mockReset().mockResolvedValue({ ok: true, data: null });
  mockRemoveListItem.mockReset().mockResolvedValue({ ok: true, data: undefined });
  mockFetchProducts.mockReset().mockResolvedValue({ ok: true, data: [MILK] });
  mockSetProductZone.mockReset().mockResolvedValue({ ok: true, data: BAKERY });
  mockFetchStore.mockReset().mockResolvedValue({ ok: true, data: STORE });
  mockSetItemMark.mockReset().mockResolvedValue({ data: true, error: null, status: 200 });
});

describe('<ListScreen />', () => {
  test('shows the list title and the empty products placeholder', async () => {
    await openList();

    expect(await screen.findByText('No products yet')).toBeOnTheScreen();
    expect(screen.getByText('Weekend')).toBeOnTheScreen();
    expect(mockFetchList).toHaveBeenCalledWith('list-1');
  });

  test('Delete calls deleteList only after the confirmation is accepted, then goes back', async () => {
    const router = await openList();
    const user = userEvent.setup();
    await screen.findByText('No products yet');

    answerConfirmation('Cancel');
    await user.press(screen.getByRole('button', { name: 'Delete list' }));
    expect(mockDeleteList).not.toHaveBeenCalled();

    answerConfirmation('Delete');
    await user.press(screen.getByRole('button', { name: 'Delete list' }));

    expect(mockDeleteList).toHaveBeenCalledTimes(1);
    expect(mockDeleteList).toHaveBeenCalledWith('list-1');
    expect(await screen.findByText('My lists screen')).toBeOnTheScreen();
    expect(router.getPathname()).toBe('/');
  });

  test('deleting offline shows that it needs a connection', async () => {
    mockDeleteList.mockResolvedValue({ ok: false, reason: 'offline' });
    await openList();
    await screen.findByText('No products yet');

    answerConfirmation('Delete');
    await userEvent.setup().press(screen.getByRole('button', { name: 'Delete list' }));

    expect(await screen.findByText('Deleting needs a connection.')).toBeOnTheScreen();
  });

  test('loading offline shows the offline message and Retry loads the list', async () => {
    mockFetchList.mockResolvedValueOnce({ ok: false, reason: 'offline' });
    await openList();

    expect(await screen.findByText(NEVER_OPENED)).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No products yet')).toBeOnTheScreen();
    expect(screen.getByText('Weekend')).toBeOnTheScreen();
    expect(mockFetchList).toHaveBeenCalledTimes(2);
  });

  test('a missing list says it no longer exists', async () => {
    mockFetchList.mockResolvedValue({ ok: true, data: null });
    await openList();

    expect(await screen.findByText('This list no longer exists.')).toBeOnTheScreen();
  });
});

/** A request failure is an assertive alert, apart from the field's polite validation error. */
function expectAssertiveAlert(message: string) {
  const alert = screen.getByText(message);
  expect(alert).toHaveProp('accessibilityRole', 'alert');
  expect(alert).toHaveProp('accessibilityLiveRegion', 'assertive');
}

describe('<ListScreen /> products', () => {
  test('shows the items under zone headings in route order, not in the order added', async () => {
    const rolls = { ...BREAD_ITEM, id: 'item-3', product: { id: 'product-3', name: 'Rolls' } };
    mockFetchListItems.mockResolvedValue({ ok: true, data: [BREAD_ITEM, MILK_ITEM, rolls] });
    await openList();

    expect(await screen.findByRole('header', { name: 'Dairy' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Bakery' })).toBeOnTheScreen();
    expect(shownOutline()).toEqual(['Dairy', 'Milk', 'Bakery', 'Bread', 'Rolls']);
    expect(screen.getByLabelText('Milk, Dairy')).toBeOnTheScreen();
    expect(screen.getByText('2')).toBeOnTheScreen();
    expect(screen.queryByText('No products yet')).not.toBeOnTheScreen();
    expect(mockFetchListItems).toHaveBeenCalledWith('list-1');
  });

  test('a product added in a new zone appears under a new last heading', async () => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM] });
    await openList();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Product'), 'Peas');
    await user.type(screen.getByLabelText('New zone'), 'Frozen');

    const peas: ListItem = {
      ...BREAD_ITEM,
      id: 'item-new',
      product: { id: 'product-new', name: 'Peas' },
      zone: { id: 'zone-3', name: 'Frozen', position: 3 },
    };
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM, peas] });
    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByRole('header', { name: 'Frozen' })).toBeOnTheScreen();
    expect(shownOutline()).toEqual(['Dairy', 'Milk', 'Bakery', 'Bread', 'Frozen', 'Peas']);
  });

  test('coming back after the route changed shows the new order in the same screen', async () => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM] });
    await openList();
    // Typed text is lost by a fresh mount, so it proves that the same screen is shown again.
    await userEvent.setup().type(await screen.findByLabelText('Quantity (optional)'), '3');
    expect(shownOutline()).toEqual(['Dairy', 'Milk', 'Bakery', 'Bread']);

    await act(() => router.push('/store'));
    expect(await screen.findByText('Store screen')).toBeOnTheScreen();
    mockFetchListItems.mockResolvedValue({
      ok: true,
      data: [
        { ...MILK_ITEM, zone: { ...DAIRY, position: 2 } },
        { ...BREAD_ITEM, zone: { ...BAKERY, position: 1 } },
      ],
    });
    await act(() => router.back());

    await waitFor(() => expect(shownOutline()).toEqual(['Bakery', 'Bread', 'Dairy', 'Milk']));
    expect(screen.getByLabelText('Quantity (optional)')).toHaveDisplayValue('3');
  });

  test('coming back after a zone was renamed shows every item, under the new name', async () => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM] });
    await openList();
    await userEvent.setup().type(await screen.findByLabelText('Quantity (optional)'), '3');
    expect(shownOutline()).toEqual(['Dairy', 'Milk', 'Bakery', 'Bread']);

    await act(() => router.push('/store'));
    expect(await screen.findByText('Store screen')).toBeOnTheScreen();
    const chilled: Zone = { ...DAIRY, name: 'Chilled' };
    mockFetchListItems.mockResolvedValue({
      ok: true,
      data: [{ ...MILK_ITEM, zone: chilled }, BREAD_ITEM],
    });
    mockFetchStore.mockResolvedValue({ ok: true, data: { ...STORE, zones: [chilled, BAKERY] } });
    await act(() => router.back());

    await waitFor(() => expect(shownOutline()).toEqual(['Chilled', 'Milk', 'Bakery', 'Bread']));
    expect(screen.getByLabelText('Quantity (optional)')).toHaveDisplayValue('3');
  });

  test('coming back after a zone was emptied and deleted shows its item in the new zone', async () => {
    const frozen: Zone = { id: 'zone-3', name: 'Frozen', position: 3 };
    const peas: ListItem = {
      ...BREAD_ITEM,
      id: 'item-3',
      product: { id: 'product-3', name: 'Peas' },
      zone: frozen,
    };
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM, peas] });
    await openList();
    await userEvent.setup().type(await screen.findByLabelText('Quantity (optional)'), '3');
    expect(shownOutline()).toEqual(['Dairy', 'Milk', 'Bakery', 'Bread', 'Frozen', 'Peas']);

    await act(() => router.push('/store'));
    expect(await screen.findByText('Store screen')).toBeOnTheScreen();
    // Milk moved to Bakery and Dairy was deleted meanwhile, which leaves no zone at position 1.
    mockFetchListItems.mockResolvedValue({
      ok: true,
      data: [{ ...MILK_ITEM, zone: BAKERY }, BREAD_ITEM, peas],
    });
    mockFetchStore.mockResolvedValue({ ok: true, data: { ...STORE, zones: [BAKERY, frozen] } });
    await act(() => router.back());

    await waitFor(() =>
      expect(shownOutline()).toEqual(['Bakery', 'Milk', 'Bread', 'Frozen', 'Peas'])
    );
    expect(screen.getByLabelText('Quantity (optional)')).toHaveDisplayValue('3');
  });

  test('slow products hold back only the form, and their failure keeps the items', async () => {
    let answer: (result: RequestResult<Product[]>) => void = () => {};
    mockFetchProducts.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM] });
    await openList();

    expect(await screen.findByText('Milk')).toBeOnTheScreen();
    expect(await screen.findByLabelText('Loading products')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Loading list')).not.toBeOnTheScreen();

    await act(async () => answer({ ok: false, reason: 'error' }));
    expect(
      screen.getByText("Couldn't refresh this list. Showing the copy saved on this phone.")
    ).toBeOnTheScreen();
    expect(screen.getByText('Milk')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Loading products')).not.toBeOnTheScreen();
  });

  test('items that fail to load show the problem, and Retry loads them', async () => {
    mockFetchListItems.mockResolvedValueOnce({ ok: false, reason: 'error' });
    await openList();

    expect(await screen.findByText("Couldn't load this list.")).toBeOnTheScreen();
    expect(screen.queryByText('No products yet')).not.toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No products yet')).toBeOnTheScreen();
    expect(mockFetchList).toHaveBeenCalledTimes(1);
  });
});

describe('<ListScreen /> adding a remembered product', () => {
  test('a known name in another case shows its zone and is added without a zone step', async () => {
    await openList();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Product'), 'milk');
    expect(screen.getByText('Zone: Dairy')).toBeOnTheScreen();
    expect(screen.queryByLabelText('New zone')).not.toBeOnTheScreen();

    await user.type(screen.getByLabelText('Quantity (optional)'), '300g');
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM] });
    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(mockAddListItem).toHaveBeenCalledTimes(1);
    expect(mockAddListItem).toHaveBeenCalledWith({
      listId: 'list-1',
      name: 'milk',
      quantity: '300g',
      zone: null,
    });
    // The new item is shown and the form is ready for the next product.
    expect(await screen.findByText('Milk')).toBeOnTheScreen();
    expect(screen.getByLabelText('Product')).toHaveDisplayValue('');
    expect(screen.getByLabelText('Quantity (optional)')).toHaveDisplayValue('');
  });

  test('an empty name is refused on the field', async () => {
    await openList();

    await userEvent.setup().press(await screen.findByRole('button', { name: 'Add' }));

    expect(screen.getByText('Enter a product name.')).toBeOnTheScreen();
    expect(mockAddListItem).not.toHaveBeenCalled();
  });

  test('a product already on the list is refused on the name field, and the list reloads', async () => {
    mockAddListItem.mockResolvedValue({ ok: false, reason: 'duplicate' });
    await openList();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Product'), 'milk');
    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByText('Milk is already on this list.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Product')).toHaveDisplayValue('milk');
    expect(mockFetchListItems).toHaveBeenCalledTimes(2);
    expect(mockFetchStore).toHaveBeenCalledTimes(2);
  });

  test('adding offline says it needs a connection and keeps what was typed', async () => {
    mockAddListItem.mockResolvedValue({ ok: false, reason: 'offline' });
    await openList();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Product'), 'milk');
    await user.press(screen.getByRole('button', { name: 'Add' }));

    await screen.findByText('Adding a product needs a connection.');
    expectAssertiveAlert('Adding a product needs a connection.');
    expect(screen.getByLabelText('Product')).toHaveDisplayValue('milk');
  });
});

describe('<ListScreen /> suggesting remembered products', () => {
  const OAT_MILK: Product = { id: 'product-3', name: 'Oat milk', zoneId: BAKERY.id };
  const MILK_BUTTON = { name: 'Milk, Dairy' };
  const OAT_MILK_BUTTON = { name: 'Oat milk, Bakery' };

  beforeEach(() => {
    mockFetchProducts.mockResolvedValue({ ok: true, data: [MILK, OAT_MILK] });
  });

  test('picking one fills in its name, and Add uses its remembered zone', async () => {
    await openList();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Product'), 'mi');
    await user.press(screen.getByRole('button', MILK_BUTTON));

    expect(screen.getByLabelText('Product')).toHaveDisplayValue('Milk');
    expect(screen.getByText('Zone: Dairy')).toBeOnTheScreen();
    expect(screen.queryByLabelText('New zone')).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', OAT_MILK_BUTTON)).not.toBeOnTheScreen();
    expect(mockAddListItem).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Quantity (optional)'), '2');
    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(mockAddListItem).toHaveBeenCalledWith({
      listId: 'list-1',
      name: 'Milk',
      quantity: '2',
      zone: null,
    });
  });

  test('editing the name after a pick brings the suggestions back', async () => {
    await openList();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Product'), 'mi');
    await user.press(screen.getByRole('button', MILK_BUTTON));

    await user.clear(screen.getByLabelText('Product'));
    await user.type(screen.getByLabelText('Product'), 'milk');

    // A full name typed by hand may still be the start of a search for another product.
    expect(screen.getByText('Zone: Dairy')).toBeOnTheScreen();
    expect(screen.getByRole('button', OAT_MILK_BUTTON)).toBeOnTheScreen();
  });

  test('a product already on the list says so and cannot be picked', async () => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM] });
    await openList();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Product'), 'mi');
    const listed = screen.getByRole('button', { name: 'Milk, On this list' });
    expect(listed).toBeDisabled();
    await user.press(listed);

    expect(screen.getByLabelText('Product')).toHaveDisplayValue('mi');
    expect(screen.getByRole('button', OAT_MILK_BUTTON)).toBeEnabled();
  });

  test('a name that only resembles a remembered one can still be added as new', async () => {
    await openList();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Product'), 'mi');
    expect(screen.getByRole('button', MILK_BUTTON)).toBeOnTheScreen();
    await user.press(screen.getByRole('radio', { name: 'Bakery' }));
    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(mockAddListItem).toHaveBeenCalledWith({
      listId: 'list-1',
      name: 'mi',
      quantity: '',
      zone: { zoneId: BAKERY.id },
    });
  });
});

describe('<ListScreen /> adding a new product', () => {
  const NO_ZONE = 'Choose a zone or type a new one.';

  async function typeNewProduct(name: string) {
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Product'), name);
    return user;
  }

  test('offers the zones in route order and refuses to add without one', async () => {
    await openList();
    const user = await typeNewProduct('Butter');

    expect(screen.getByText('Zone for Butter')).toBeOnTheScreen();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    const zoneNames = screen.getAllByText(/^(Dairy|Bakery)$/);
    expect(zoneNames.map((node) => node.props.children)).toEqual(['Dairy', 'Bakery']);

    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(screen.getByText(NO_ZONE)).toBeOnTheScreen();
    expect(mockAddListItem).not.toHaveBeenCalled();
  });

  test('is added with the chosen zone', async () => {
    await openList();
    const user = await typeNewProduct('Butter');

    await user.press(screen.getByRole('radio', { name: 'Dairy' }));
    expect(screen.getByRole('radio', { name: 'Dairy' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Bakery' })).not.toBeChecked();
    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(mockAddListItem).toHaveBeenCalledWith({
      listId: 'list-1',
      name: 'Butter',
      quantity: '',
      zone: { zoneId: DAIRY.id },
    });
  });

  test('a typed zone replaces the chosen chip, and a chip clears the typed zone', async () => {
    await openList();
    const user = await typeNewProduct('Ice cream');

    await user.type(screen.getByLabelText('New zone'), 'Froz');
    await user.press(screen.getByRole('radio', { name: 'Dairy' }));
    expect(screen.getByLabelText('New zone')).toHaveDisplayValue('');

    await user.type(screen.getByLabelText('New zone'), 'Frozen');
    expect(screen.getByRole('radio', { name: 'Dairy' })).not.toBeChecked();
    await user.press(screen.getByRole('button', { name: 'Add' }));

    expect(mockAddListItem).toHaveBeenCalledWith({
      listId: 'list-1',
      name: 'Ice cream',
      quantity: '',
      zone: { newZoneName: 'Frozen' },
    });
  });

  test('with no zones yet only the new-zone field is offered', async () => {
    mockFetchStore.mockResolvedValue({ ok: true, data: { ...STORE, zones: [] } });
    await openList();
    await typeNewProduct('Butter');

    expect(screen.getByLabelText('New zone')).toBeOnTheScreen();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });
});

describe('<ListScreen /> store states', () => {
  test('without a store the form is replaced by a prompt that leads to the Store tab', async () => {
    mockFetchStore.mockResolvedValue({ ok: true, data: null });
    const router = await openList();

    expect(await screen.findByText('Set up your store before adding products.')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Product')).not.toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Go to Store' }));

    expect(await screen.findByText('Store screen')).toBeOnTheScreen();
    expect(router.getPathname()).toBe('/store');
  });

  test('a store that fails to load shows the problem in place of the form, and Retry loads it', async () => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM] });
    mockFetchStore.mockResolvedValueOnce({ ok: false, reason: 'offline' });
    await openList();

    expect(
      await screen.findByText("You're offline — your store will load when you're back online.")
    ).toBeOnTheScreen();
    expect(screen.getByText('Milk')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Product')).not.toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByLabelText('Product')).toBeOnTheScreen();
    expect(mockFetchStore).toHaveBeenCalledTimes(2);
  });
});

describe('<ListScreen /> changing a quantity', () => {
  beforeEach(() => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM] });
  });

  test('a quantity can be set on an item without one, and the row shows it', async () => {
    await openList();
    const user = userEvent.setup();

    await user.press(await screen.findByRole('button', { name: 'Quantity for Bread' }));
    await user.type(screen.getByLabelText('Quantity for Bread'), '300g');
    mockFetchListItems.mockResolvedValue({
      ok: true,
      data: [MILK_ITEM, { ...BREAD_ITEM, quantity: '300g' }],
    });
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(mockSetItemQuantity).toHaveBeenCalledTimes(1);
    expect(mockSetItemQuantity).toHaveBeenCalledWith('item-2', '300g');
    expect(await screen.findByText('300g')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeOnTheScreen();
  });

  test('editing starts from the current quantity, and saving a blank one clears it', async () => {
    await openList();
    const user = userEvent.setup();

    await user.press(await screen.findByRole('button', { name: 'Quantity for Milk' }));
    expect(screen.getByLabelText('Quantity for Milk')).toHaveDisplayValue('2');
    await user.clear(screen.getByLabelText('Quantity for Milk'));
    mockFetchListItems.mockResolvedValue({ ok: true, data: [{ ...MILK_ITEM, quantity: null }] });
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(mockSetItemQuantity).toHaveBeenCalledWith('item-1', '');
    expect(await screen.findByText('Add quantity')).toBeOnTheScreen();
    expect(screen.queryByText('2')).not.toBeOnTheScreen();
  });

  test('one row is edited at a time, and Cancel saves nothing', async () => {
    await openList();
    const user = userEvent.setup();

    await user.press(await screen.findByRole('button', { name: 'Quantity for Milk' }));
    await user.press(screen.getByRole('button', { name: 'Quantity for Bread' }));
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Quantity for Milk' })).toBeOnTheScreen();

    await user.type(screen.getByLabelText('Quantity for Bread'), '5');
    await user.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: 'Quantity for Bread' })).toBeOnTheScreen();
    expect(screen.queryByText('5')).not.toBeOnTheScreen();
    expect(mockSetItemQuantity).not.toHaveBeenCalled();
  });

  test('offline it says a connection is needed and keeps what was typed', async () => {
    mockSetItemQuantity.mockResolvedValue({ ok: false, reason: 'offline' });
    await openList();
    const user = userEvent.setup();

    await user.press(await screen.findByRole('button', { name: 'Quantity for Bread' }));
    await user.type(screen.getByLabelText('Quantity for Bread'), '5');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText('Changing the quantity needs a connection.');
    expectAssertiveAlert('Changing the quantity needs a connection.');
    expect(screen.getByLabelText('Quantity for Bread')).toHaveDisplayValue('5');
  });
});

describe('<ListScreen /> changing the zone of a product', () => {
  const MARKED_MILK: ListItem = {
    ...MILK_ITEM,
    mark: 'bought',
    markedAt: '2026-12-29T12:00:00Z',
  };
  const PEAS_ITEM: ListItem = {
    ...BREAD_ITEM,
    id: 'item-3',
    product: { id: 'product-4', name: 'Peas' },
    zone: DAIRY,
  };

  beforeEach(() => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MARKED_MILK, BREAD_ITEM, PEAS_ITEM] });
  });

  async function openPicker(product = 'Milk') {
    await openList();
    const user = userEvent.setup();
    await user.press(await screen.findByRole('button', { name: `Change zone for ${product}` }));
    return user;
  }

  /** Later loads fail, so what is shown comes from the confirmed change alone. */
  function goOffline() {
    mockFetchListItems.mockResolvedValue({ ok: false, reason: 'offline' });
    mockFetchProducts.mockResolvedValue({ ok: false, reason: 'offline' });
    mockFetchStore.mockResolvedValue({ ok: false, reason: 'offline' });
  }

  test('moves it under the new heading with its quantity and mark, also if the refresh fails', async () => {
    const user = await openPicker();
    expect(screen.getByRole('radio', { name: 'Dairy' })).toBeChecked();

    await user.press(screen.getByRole('radio', { name: 'Bakery' }));
    goOffline();
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(mockSetProductZone).toHaveBeenCalledTimes(1);
    expect(mockSetProductZone).toHaveBeenCalledWith('product-1', { zoneId: BAKERY.id });
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(shownOutline()).toEqual(['Dairy', 'Peas', 'Bakery', 'Milk', 'Bread']);
    expect(screen.getByLabelText('Milk, Bakery, Bought')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Quantity for Milk' })).toHaveTextContent('2');

    // The add form knows the new zone as well.
    await user.type(screen.getByLabelText('Product'), 'milk');
    expect(screen.getByText('Zone: Bakery')).toBeOnTheScreen();
  });

  test('closes the picker before a slow refresh has answered', async () => {
    const user = await openPicker();
    await user.press(screen.getByRole('radio', { name: 'Bakery' }));
    mockFetchListItems.mockReturnValue(new Promise(() => {}));

    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(shownOutline()).toEqual(['Dairy', 'Peas', 'Bakery', 'Milk', 'Bread']);
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeOnTheScreen();
  });

  test('to a new zone puts it last, and a zone without products loses its heading', async () => {
    const FROZEN: Zone = { id: 'zone-3', name: 'Frozen', position: 3 };
    mockSetProductZone.mockResolvedValue({ ok: true, data: FROZEN });
    const user = await openPicker('Bread');

    await user.type(screen.getByLabelText('New zone'), 'Frozen');
    expect(screen.getByRole('radio', { name: 'Bakery' })).not.toBeChecked();
    mockFetchListItems.mockResolvedValue({
      ok: true,
      data: [MARKED_MILK, { ...BREAD_ITEM, zone: FROZEN }, PEAS_ITEM],
    });
    mockFetchStore.mockResolvedValue({
      ok: true,
      data: { ...STORE, zones: [DAIRY, BAKERY, FROZEN] },
    });
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(mockSetProductZone).toHaveBeenCalledWith('product-2', { newZoneName: 'Frozen' });
    expect(shownOutline()).toEqual(['Dairy', 'Milk', 'Peas', 'Frozen', 'Bread']);

    // No row picker is open, so this is the add form's choice.
    await user.type(screen.getByLabelText('Product'), 'Ice cream');
    expect(screen.getByRole('radio', { name: 'Frozen' })).toBeOnTheScreen();
  });

  test('saving the zone it is already in sends nothing and closes the picker', async () => {
    const user = await openPicker();

    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(mockSetProductZone).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeOnTheScreen();
  });

  test('with no zone chosen it is refused on the field', async () => {
    const user = await openPicker();

    await user.type(screen.getByLabelText('New zone'), 'F');
    await user.clear(screen.getByLabelText('New zone'));
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByText('Choose a zone or type a new one.')).toBeOnTheScreen();
    expect(mockSetProductZone).not.toHaveBeenCalled();
  });

  test.each([
    ['offline', 'Changing the zone needs a connection.', 1],
    ['error', "Couldn't change the zone. Try again.", 2],
  ] as const)('%s keeps the choice and says why', async (reason, message, loads) => {
    mockSetProductZone.mockResolvedValue({ ok: false, reason });
    const user = await openPicker();

    await user.press(screen.getByRole('radio', { name: 'Bakery' }));
    await user.press(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText(message);
    expectAssertiveAlert(message);
    expect(screen.getByRole('radio', { name: 'Bakery' })).toBeChecked();
    expect(screen.getByLabelText('Milk, Dairy, Bought')).toBeOnTheScreen();
    // After an error the zone may be gone, so the items and zones are loaded again.
    expect(mockFetchListItems).toHaveBeenCalledTimes(loads);
    expect(mockFetchStore).toHaveBeenCalledTimes(loads);
  });

  test('one editor is open at a time', async () => {
    const user = await openPicker();

    await user.press(screen.getByRole('button', { name: 'Quantity for Bread' }));
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);

    await user.press(screen.getByRole('button', { name: 'Change zone for Milk' }));
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1);
    expect(screen.getByRole('radio', { name: 'Dairy' })).toBeChecked();
  });

  test('waits for the zones to load', async () => {
    mockFetchStore.mockResolvedValue({ ok: false, reason: 'offline' });
    await openList();

    expect(await screen.findByRole('button', { name: 'Change zone for Milk' })).toBeDisabled();
  });
});

describe('<ListScreen /> removing a product', () => {
  beforeEach(() => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM] });
  });

  test('Remove asks first: Cancel keeps the item, confirming takes it off the list', async () => {
    await openList();
    const user = userEvent.setup();

    const alert = answerConfirmation('Cancel');
    await user.press(await screen.findByRole('button', { name: 'Remove Milk' }));
    expect(alert).toHaveBeenCalledWith(
      'Remove Milk from this list?',
      'You can add it again later.',
      expect.anything(),
      expect.anything()
    );
    expect(mockRemoveListItem).not.toHaveBeenCalled();
    expect(screen.getByText('Milk')).toBeOnTheScreen();

    answerConfirmation('Remove');
    mockFetchListItems.mockResolvedValue({ ok: true, data: [BREAD_ITEM] });
    await user.press(screen.getByRole('button', { name: 'Remove Milk' }));

    expect(mockRemoveListItem).toHaveBeenCalledTimes(1);
    expect(mockRemoveListItem).toHaveBeenCalledWith('item-1');
    expect(screen.queryByText('Milk')).not.toBeOnTheScreen();
    expect(screen.getByText('Bread')).toBeOnTheScreen();
  });

  test('offline it says a connection is needed and the item stays', async () => {
    mockRemoveListItem.mockResolvedValue({ ok: false, reason: 'offline' });
    await openList();

    answerConfirmation('Remove');
    await userEvent.setup().press(await screen.findByRole('button', { name: 'Remove Milk' }));

    await screen.findByText('Removing needs a connection.');
    expectAssertiveAlert('Removing needs a connection.');
    expect(screen.getByText('Milk')).toBeOnTheScreen();
  });
});

describe('<ListScreen /> saved copy', () => {
  const OFFLINE = { ok: false, reason: 'offline' } as const;
  const OFFLINE_LINE = "You're offline. Showing the list saved on this phone.";
  const ERROR_LINE = "Couldn't refresh this list. Showing the copy saved on this phone.";

  // Removed lists are remembered for as long as the app runs, so each test opens its own list.
  let listNumber = 100;
  let list: ShoppingList;

  async function open() {
    const app = await renderRouter({
      _layout: () => <Stack />,
      index: () => <Text>My lists screen</Text>,
      'lists/[id]': ListScreen,
      store: () => <Text>Store screen</Text>,
    });
    await testRouter.push(`/lists/${list.id}`);
    return app;
  }

  /** Opens the list once online, then closes the app; only the device storage is kept. */
  async function openOnlineOnce() {
    const app = await open();
    await screen.findByLabelText('Product');
    await app.unmount();
  }

  function goOffline() {
    mockFetchList.mockResolvedValue(OFFLINE);
    mockFetchListItems.mockResolvedValue(OFFLINE);
    mockFetchProducts.mockResolvedValue(OFFLINE);
    mockFetchStore.mockResolvedValue(OFFLINE);
  }

  beforeEach(() => {
    listNumber += 1;
    list = { ...LIST, id: `list-${listNumber}` };
    mockFetchList.mockResolvedValue({ ok: true, data: list });
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM] });
  });

  test('opens offline after a fresh start with one message and no form, and Retry loads it', async () => {
    await openOnlineOnce();
    goOffline();
    await open();

    expect(await screen.findByText(OFFLINE_LINE)).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(screen.getByText('Weekend')).toBeOnTheScreen();
    expect(screen.getByText('Milk')).toBeOnTheScreen();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
    expect(screen.queryByLabelText('Product')).not.toBeOnTheScreen();

    mockFetchList.mockResolvedValue({ ok: true, data: list });
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM] });
    mockFetchProducts.mockResolvedValue({ ok: true, data: [MILK] });
    mockFetchStore.mockResolvedValue({ ok: true, data: STORE });
    await userEvent.setup().press(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByLabelText('Product')).toBeOnTheScreen();
    expect(screen.getByText('Bread')).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  });

  test('from an earlier version, without route order, still shows every item under its zone', async () => {
    const oldBread = { ...BREAD_ITEM, zone: { id: BAKERY.id, name: BAKERY.name } };
    const oldMilk = { ...MILK_ITEM, zone: { id: DAIRY.id, name: DAIRY.name } };
    storage.set(
      `follow:v1:user-1:opened-list:${list.id}`,
      JSON.stringify({ list, items: [oldBread, oldMilk] })
    );
    goOffline();
    await open();

    expect(await screen.findByText(OFFLINE_LINE)).toBeOnTheScreen();
    expect(shownOutline()).toEqual(['Bakery', 'Bread', 'Dairy', 'Milk']);
  });

  test('says so when refreshing it fails', async () => {
    await openOnlineOnce();
    mockFetchListItems.mockResolvedValue({ ok: false, reason: 'error' });
    await open();

    expect(await screen.findByText(ERROR_LINE)).toBeOnTheScreen();
    expect(screen.getByText('Milk')).toBeOnTheScreen();
  });

  test('shows before a slow answer without a spinner, and is then replaced', async () => {
    await openOnlineOnce();
    let answer: (result: RequestResult<ListItem[]>) => void = () => {};
    mockFetchListItems.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await open();

    expect(await screen.findByText('Milk')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Loading list')).not.toBeOnTheScreen();

    await act(async () => answer({ ok: true, data: [BREAD_ITEM] }));
    expect(await screen.findByText('Bread')).toBeOnTheScreen();
    expect(screen.queryByText('Milk')).not.toBeOnTheScreen();
    expect(readOpenedList('user-1', list.id)?.items).toEqual([BREAD_ITEM]);
  });

  test('a list never opened here says so offline', async () => {
    goOffline();
    await open();

    expect(await screen.findByText(NEVER_OPENED)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeOnTheScreen();
  });

  test('items are shown and saved when only the products fail', async () => {
    mockFetchProducts.mockResolvedValue({ ok: false, reason: 'error' });
    await open();

    expect(await screen.findByText('Milk')).toBeOnTheScreen();
    expect(screen.getByText(ERROR_LINE)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Product')).not.toBeOnTheScreen();
    expect(readOpenedList('user-1', list.id)?.items).toEqual([MILK_ITEM]);
  });

  test('a list deleted elsewhere loses its copy and its waiting marks', async () => {
    await openOnlineOnce();
    setWaitingMark('user-1', { itemId: MILK_ITEM.id, listId: list.id, mark: 'bought' });
    mockFetchList.mockResolvedValue({ ok: true, data: null });
    mockFetchListItems.mockResolvedValue({ ok: true, data: [] });
    await open();

    expect(await screen.findByText('This list no longer exists.')).toBeOnTheScreen();
    expect(readOpenedList('user-1', list.id)).toBeNull();
    expect(readMyLists('user-1')).toEqual([]);
    expect(readWaitingMarks('user-1')).toEqual([]);
  });

  test.each([
    ['no session', null],
    ["another user's session", 'user-2'],
  ])('a list not found under %s keeps its copy and marks', async (_case, sessionUser) => {
    await openOnlineOnce();
    setWaitingMark('user-1', { itemId: MILK_ITEM.id, listId: list.id, mark: 'bought' });
    const before = new Map(storage);
    signInAs('user-1', sessionUser);
    mockFetchList.mockResolvedValue({ ok: true, data: null });
    mockFetchListItems.mockResolvedValue({ ok: true, data: [] });
    await open();

    expect(await screen.findByText(ERROR_LINE)).toBeOnTheScreen();
    expect(screen.getByText('Milk')).toBeOnTheScreen();
    expect(storage).toEqual(before);
  });

  test('another account does not see it', async () => {
    await openOnlineOnce();
    goOffline();
    signInAs('user-2');
    await open();

    expect(await screen.findByText(NEVER_OPENED)).toBeOnTheScreen();
    expect(screen.queryByText('Milk')).not.toBeOnTheScreen();
  });

  test('another account that signs in while the list is open does not see it', async () => {
    await open();
    await screen.findByText('Milk');
    goOffline();

    signInAs('user-2');
    await act(() => router.setParams({ again: '1' }));

    expect(await screen.findByText(NEVER_OPENED)).toBeOnTheScreen();
    expect(screen.queryByText('Milk')).not.toBeOnTheScreen();
  });

  // Without the user's session the server deletes nothing, but answers as if it had.
  test.each([
    ['Delete list', 'Delete', "Couldn't delete the list. Try again."],
    ['Remove Milk', 'Remove', "Couldn't remove the product. Try again."],
  ] as const)(
    '%s after the session ended says it failed and keeps the copy and marks',
    async (button, answer, message) => {
      await open();
      await screen.findByLabelText('Product');
      setWaitingMark('user-1', { itemId: MILK_ITEM.id, listId: list.id, mark: 'bought' });
      const before = new Map(storage);
      signInAs('user-1', null);

      answerConfirmation(answer);
      await userEvent.setup().press(screen.getByRole('button', { name: button }));

      expect(await screen.findByText(message)).toBeOnTheScreen();
      expect(screen.getByText('Milk')).toBeOnTheScreen();
      expect(storage).toEqual(before);
    }
  );

  test('deleting removes it only once the server confirmed', async () => {
    mockDeleteList.mockResolvedValueOnce(OFFLINE);
    await open();
    await screen.findByLabelText('Product');
    const user = userEvent.setup();

    answerConfirmation('Delete');
    await user.press(screen.getByRole('button', { name: 'Delete list' }));
    await screen.findByText('Deleting needs a connection.');
    expect(readOpenedList('user-1', list.id)).not.toBeNull();

    answerConfirmation('Delete');
    await user.press(screen.getByRole('button', { name: 'Delete list' }));
    expect(await screen.findByText('My lists screen')).toBeOnTheScreen();
    expect(readOpenedList('user-1', list.id)).toBeNull();
    expect(readMyLists('user-1')).toEqual([]);
  });

  test('a removed item leaves the copy with its mark, also when the refresh fails', async () => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM] });
    await open();
    await screen.findByLabelText('Product');
    setWaitingMark('user-1', { itemId: MILK_ITEM.id, listId: list.id, mark: 'bought' });
    mockFetchListItems.mockResolvedValue(OFFLINE);

    answerConfirmation('Remove');
    await userEvent.setup().press(screen.getByRole('button', { name: 'Remove Milk' }));

    expect(await screen.findByText(OFFLINE_LINE)).toBeOnTheScreen();
    expect(screen.queryByText('Milk')).not.toBeOnTheScreen();
    expect(readOpenedList('user-1', list.id)?.items).toEqual([BREAD_ITEM]);
    expect(readWaitingMarks('user-1')).toEqual([]);
  });

  describe('marking', () => {
    /** Uses a screen-reader action on a product's row, found by all that is read out for it. */
    async function mark(label: string, actionName: string) {
      await fireEvent(screen.getByLabelText(label), 'accessibilityAction', {
        nativeEvent: { actionName },
      });
    }

    function actionLabels(label: string) {
      const actions: { label: string }[] = screen.getByLabelText(label).props.accessibilityActions;
      return actions.map((action) => action.label);
    }

    beforeEach(() => {
      mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM] });
    });

    test('a screen-reader action shows the mark at once, offline as well', async () => {
      await openOnlineOnce();
      goOffline();
      await open();
      await screen.findByText(OFFLINE_LINE);
      expect(actionLabels('Milk, Dairy')).toEqual(['Mark bought', 'Mark unavailable']);

      await mark('Milk, Dairy', 'bought');
      expect(screen.getByText('Bought')).toHaveStyle({ color: Colors.light.bought });
      expect(screen.getByLabelText('Milk, Dairy, Bought').parent).toHaveStyle({
        backgroundColor: Colors.light.boughtBackground,
      });
      expect(actionLabels('Milk, Dairy, Bought')).toEqual(['Mark unavailable', 'Clear mark']);

      await mark('Milk, Dairy, Bought', 'unavailable');
      expect(screen.queryByText('Bought')).not.toBeOnTheScreen();
      expect(screen.getByText('Unavailable')).toHaveStyle({ color: Colors.light.error });
      expect(screen.getByLabelText('Milk, Dairy, Unavailable').parent).toHaveStyle({
        backgroundColor: Colors.light.unavailableBackground,
      });
      expect(actionLabels('Milk, Dairy, Unavailable')).toEqual(['Mark bought', 'Clear mark']);

      await mark('Milk, Dairy, Unavailable', 'clear');
      expect(screen.getByLabelText('Milk, Dairy')).toBeOnTheScreen();
      expect(screen.queryByText('Unavailable')).not.toBeOnTheScreen();
    });

    test('marked items stay in place, without a reload or a word about waiting', async () => {
      await open();
      await screen.findByLabelText('Product');
      const loads = mockFetchListItems.mock.calls.length;

      await mark('Milk, Dairy', 'bought');
      await mark('Bread, Bakery', 'unavailable');

      const names = screen.getAllByText(/^(Milk|Bread)$/);
      expect(names.map((node) => node.props.children)).toEqual(['Milk', 'Bread']);
      expect(readWaitingMarks('user-1')).toHaveLength(2);
      expect(mockFetchListItems).toHaveBeenCalledTimes(loads);
      expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
      expect(screen.queryByText(/wait|sync|pending|sent|sending/i)).not.toBeOnTheScreen();
    });

    test('a mark made offline is there after a fresh start and is sent once', async () => {
      await openOnlineOnce();
      goOffline();
      mockSetItemMark.mockResolvedValue({ data: null, error: { message: 'offline' }, status: 0 });
      const stopFirst = startMarkSender('user-1');
      const app = await open();
      await screen.findByText(OFFLINE_LINE);
      await mark('Milk, Dairy', 'bought');
      await act(() => sendWaitingMarks('user-1'));
      stopFirst();
      await app.unmount();

      await open();
      expect(await screen.findByLabelText('Milk, Dairy, Bought')).toBeOnTheScreen();
      expect(readWaitingMarks('user-1')).toHaveLength(1);

      mockSetItemMark.mockReset().mockResolvedValue({ data: true, error: null, status: 200 });
      const stopSecond = startMarkSender('user-1');
      await act(() => sendWaitingMarks('user-1'));
      await act(() => sendWaitingMarks('user-1'));
      stopSecond();

      expect(mockSetItemMark).toHaveBeenCalledTimes(1);
      expect(mockSetItemMark).toHaveBeenCalledWith(
        expect.objectContaining({ p_item_id: MILK_ITEM.id, p_mark: 'bought' })
      );
      expect(readWaitingMarks('user-1')).toEqual([]);
      expect(screen.getByLabelText('Milk, Dairy, Bought')).toBeOnTheScreen();
    });

    test('a new mark is later than the one the item was loaded with', async () => {
      const markedAt = '2099-01-01T00:00:00.000Z';
      const item: ListItem = { ...MILK_ITEM, id: 'item-later', mark: 'bought', markedAt };
      mockFetchListItems.mockResolvedValue({ ok: true, data: [item] });
      await open();
      await screen.findByLabelText('Product');

      await mark('Milk, Dairy, Bought', 'clear');

      expect(screen.getByLabelText('Milk, Dairy')).toBeOnTheScreen();
      expect(readWaitingMarks('user-1')).toEqual([
        { itemId: item.id, listId: list.id, mark: null, markedAt: '2099-01-01T00:00:00.001Z' },
      ]);
    });

    test('is off while the quantity is being edited', async () => {
      await open();
      await userEvent
        .setup()
        .press(await screen.findByRole('button', { name: 'Quantity for Milk' }));

      expect(actionLabels('Milk, Dairy')).toEqual([]);
      await mark('Milk, Dairy', 'bought');
      expect(readWaitingMarks('user-1')).toEqual([]);
    });

    test('without a known user id the mark is shown but not stored', async () => {
      signInAs(null);
      await open();
      await screen.findByLabelText('Product');

      await mark('Milk, Dairy', 'bought');

      expect(screen.getByLabelText('Milk, Dairy, Bought')).toBeOnTheScreen();
      expect(storage.size).toBe(0);
    });
  });
});
