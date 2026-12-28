import { userEvent, waitFor } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { act, renderRouter, screen } from 'expo-router/testing-library';
import { Text } from 'react-native';

import MyListsScreen from '@/app/(app)/(lists)/index';
import { readOpenedList, saveOpenedList } from '@/lib/saved-lists';
import type { ListsResult, ShoppingList } from '@/lib/shopping-lists';

const mockFetchLists = jest.fn<Promise<ListsResult<ShoppingList[]>>, []>();

jest.mock('@/lib/shopping-lists', () => ({
  fetchLists: () => mockFetchLists(),
}));

let mockUserId: string | null = 'user-1';
const mockGetSession = jest.fn();

jest.mock('@/hooks/use-session', () => ({ useSession: () => ({ userId: mockUserId }) }));

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ auth: { getSession: mockGetSession } }),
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

const THIS_YEAR = new Date().getFullYear();

const NEWER: ShoppingList = {
  id: 'list-2',
  name: 'Party',
  createdAt: `${THIS_YEAR}-11-20T12:00:00Z`,
};
const OLDER: ShoppingList = {
  id: 'list-1',
  name: 'Groceries',
  createdAt: `${THIS_YEAR}-11-19T12:00:00Z`,
};

async function renderScreen() {
  return renderRouter({
    _layout: () => <Stack />,
    index: MyListsScreen,
    'lists/new': () => <Text>New list screen</Text>,
    'lists/[id]': () => <Text>List screen</Text>,
  });
}

beforeEach(() => {
  storage.clear();
  signInAs('user-1');
  mockFetchLists.mockReset();
});

describe('<MyListsScreen />', () => {
  test('renders lists in the order they are fetched, newest first', async () => {
    mockFetchLists.mockResolvedValue({ ok: true, data: [NEWER, OLDER] });
    await renderScreen();

    const titles = await screen.findAllByText(/^(Party|Groceries)$/);

    expect(titles.map((node) => node.props.children)).toEqual(['Party', 'Groceries']);
  });

  test('a row opens its list', async () => {
    mockFetchLists.mockResolvedValue({ ok: true, data: [NEWER] });
    const router = await renderScreen();

    await userEvent.setup().press(await screen.findByText('Party'));

    expect(router.getPathname()).toBe('/lists/list-2');
  });

  test('empty state shows its text and a New list button', async () => {
    mockFetchLists.mockResolvedValue({ ok: true, data: [] });
    const router = await renderScreen();

    expect(await screen.findByText('No lists yet')).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'New list' }));

    expect(router.getPathname()).toBe('/lists/new');
  });

  test('offline shows the offline message and Retry loads again', async () => {
    mockFetchLists.mockResolvedValueOnce({ ok: false, reason: 'offline' });
    mockFetchLists.mockResolvedValueOnce({ ok: true, data: [OLDER] });
    await renderScreen();

    expect(
      await screen.findByText("You're offline — lists will load when you're back online.")
    ).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Groceries')).toBeOnTheScreen();
    expect(mockFetchLists).toHaveBeenCalledTimes(2);
  });

  test('an error shows the error message', async () => {
    mockFetchLists.mockResolvedValue({ ok: false, reason: 'error' });
    await renderScreen();

    expect(await screen.findByText("Couldn't load your lists.")).toBeOnTheScreen();
  });
});

describe('<MyListsScreen /> saved lists', () => {
  const OFFLINE_LINE = "You're offline. Showing your lists saved on this phone.";
  const ERROR_LINE = "Couldn't refresh your lists. Showing the copy saved on this phone.";

  /** Opens My lists once online, then closes the app; only the device storage is kept. */
  async function openOnlineOnce(lists: ShoppingList[]) {
    mockFetchLists.mockResolvedValue({ ok: true, data: lists });
    const app = await renderScreen();
    await screen.findByText(lists[0].name ?? '');
    await app.unmount();
  }

  test('open offline after a fresh start, and Retry loads them again', async () => {
    await openOnlineOnce([NEWER, OLDER]);
    mockFetchLists.mockResolvedValue({ ok: false, reason: 'offline' });
    await renderScreen();

    expect(await screen.findByText(OFFLINE_LINE)).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(screen.getByText('Party')).toBeOnTheScreen();
    expect(screen.getByText('Groceries')).toBeOnTheScreen();

    mockFetchLists.mockResolvedValue({ ok: true, data: [OLDER] });
    await userEvent.setup().press(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(screen.queryByText('Party')).not.toBeOnTheScreen());
    expect(screen.getByText('Groceries')).toBeOnTheScreen();
    expect(screen.queryByText(OFFLINE_LINE)).not.toBeOnTheScreen();
  });

  test('show before a slow answer without a loading state, and are then replaced', async () => {
    await openOnlineOnce([OLDER]);
    let answer: (result: ListsResult<ShoppingList[]>) => void = () => {};
    mockFetchLists.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await renderScreen();

    expect(await screen.findByText('Groceries')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Loading lists')).not.toBeOnTheScreen();

    await act(async () => answer({ ok: true, data: [NEWER] }));
    expect(await screen.findByText('Party')).toBeOnTheScreen();
    expect(screen.queryByText('Groceries')).not.toBeOnTheScreen();
  });

  test('another account sees nothing saved, also when it signs in while the screen is open', async () => {
    await openOnlineOnce([OLDER]);
    mockFetchLists.mockResolvedValue({ ok: false, reason: 'offline' });
    const app = await renderScreen();
    await screen.findByText('Groceries');

    signInAs('user-2');
    await act(() => router.setParams({ again: '1' }));

    expect(
      await screen.findByText("You're offline — lists will load when you're back online.")
    ).toBeOnTheScreen();
    expect(screen.queryByText('Groceries')).not.toBeOnTheScreen();
    await app.unmount();
  });

  test.each([
    ['no session', null],
    ["another user's session", 'user-2'],
  ])('an empty answer under %s removes nothing', async (_case, sessionUser) => {
    await openOnlineOnce([OLDER]);
    saveOpenedList('user-1', { list: OLDER, items: [] });
    const before = new Map(storage);
    signInAs('user-1', sessionUser);
    mockFetchLists.mockResolvedValue({ ok: true, data: [] });
    await renderScreen();

    expect(await screen.findByText(ERROR_LINE)).toBeOnTheScreen();
    expect(screen.getByText('Groceries')).toBeOnTheScreen();
    expect(storage).toEqual(before);
  });

  test('a list created and opened during a slow load is kept and shown', async () => {
    let answer: (result: ListsResult<ShoppingList[]>) => void = () => {};
    mockFetchLists.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await renderScreen();
    saveOpenedList('user-1', { list: NEWER, items: [] });

    await act(async () => answer({ ok: true, data: [OLDER] }));

    expect(await screen.findByText('Party')).toBeOnTheScreen();
    expect(screen.getByText('Groceries')).toBeOnTheScreen();
    expect(readOpenedList('user-1', NEWER.id)).not.toBeNull();
  });

  test('without a user id nothing is stored', async () => {
    signInAs(null);
    mockFetchLists.mockResolvedValue({ ok: true, data: [OLDER] });
    await renderScreen();

    expect(await screen.findByText('Groceries')).toBeOnTheScreen();
    expect(storage.size).toBe(0);
  });
});
