import { userEvent } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, screen, testRouter } from 'expo-router/testing-library';
import { Alert, type AlertButton, Text } from 'react-native';

import ListScreen from '@/app/(app)/(lists)/lists/[id]';
import type { ListItem, NewListItem } from '@/lib/list-items';
import type { Product } from '@/lib/products';
import type { RequestResult } from '@/lib/request';
import type { ListsResult, ShoppingList } from '@/lib/shopping-lists';
import type { Store, Zone } from '@/lib/store';

const mockFetchList = jest.fn<Promise<ListsResult<ShoppingList | null>>, [string]>();
const mockDeleteList = jest.fn<Promise<ListsResult<null>>, [string]>();

jest.mock('@/lib/shopping-lists', () => ({
  fetchList: (id: string) => mockFetchList(id),
  deleteList: (id: string) => mockDeleteList(id),
}));

const mockFetchListItems = jest.fn<Promise<RequestResult<ListItem[]>>, [string]>();
const mockAddListItem = jest.fn<Promise<RequestResult<string, 'duplicate'>>, [NewListItem]>();
const mockFetchProducts = jest.fn<Promise<RequestResult<Product[]>>, []>();
const mockFetchStore = jest.fn<Promise<RequestResult<Store | null>>, []>();

jest.mock('@/lib/supabase', () => ({ getSupabase: jest.fn() }));

jest.mock('@/lib/list-items', () => ({
  QUANTITY_MAX_LENGTH: 20,
  fetchListItems: (listId: string) => mockFetchListItems(listId),
  addListItem: (item: NewListItem) => mockAddListItem(item),
}));

jest.mock('@/lib/products', () => ({
  // The name matching is pure, so the screen is tested with the real one.
  ...jest.requireActual<typeof import('@/lib/products')>('@/lib/products'),
  fetchProducts: () => mockFetchProducts(),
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
  zone: { id: DAIRY.id, name: DAIRY.name },
};
const BREAD_ITEM: ListItem = {
  id: 'item-2',
  quantity: null,
  product: { id: 'product-2', name: 'Bread' },
  zone: { id: BAKERY.id, name: BAKERY.name },
};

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
function answerConfirmation(answer: 'Cancel' | 'Delete') {
  jest.spyOn(Alert, 'alert').mockImplementationOnce((_title, _message, buttons?: AlertButton[]) => {
    buttons?.find((button) => button.text === answer)?.onPress?.();
  });
}

beforeEach(() => {
  jest.restoreAllMocks();
  mockFetchList.mockReset();
  mockDeleteList.mockReset();
  mockFetchList.mockResolvedValue({ ok: true, data: LIST });
  mockDeleteList.mockResolvedValue({ ok: true, data: null });
  mockFetchListItems.mockReset().mockResolvedValue({ ok: true, data: [] });
  mockAddListItem.mockReset().mockResolvedValue({ ok: true, data: 'item-new' });
  mockFetchProducts.mockReset().mockResolvedValue({ ok: true, data: [MILK] });
  mockFetchStore.mockReset().mockResolvedValue({ ok: true, data: STORE });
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

    expect(
      await screen.findByText("You're offline — this list will load when you're back online.")
    ).toBeOnTheScreen();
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
  test('shows the items in the order added, with their quantity and zone', async () => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK_ITEM, BREAD_ITEM] });
    await openList();

    const names = await screen.findAllByText(/^(Milk|Bread)$/);
    expect(names.map((node) => node.props.children)).toEqual(['Milk', 'Bread']);
    expect(screen.getByText('2')).toBeOnTheScreen();
    expect(screen.getByText('Dairy')).toBeOnTheScreen();
    expect(screen.getByText('Bakery')).toBeOnTheScreen();
    expect(screen.queryByText('No products yet')).not.toBeOnTheScreen();
    expect(mockFetchListItems).toHaveBeenCalledWith('list-1');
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
