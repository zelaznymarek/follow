import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useEffect as mockUseEffect } from 'react';

import { useList } from '@/hooks/use-list';
import { useListItems } from '@/hooks/use-list-items';
import { useShoppingLists } from '@/hooks/use-shopping-lists';
import type { ListItem } from '@/lib/list-items';
import type { Product } from '@/lib/products';
import type { RequestResult } from '@/lib/request';
import { readMyLists, readOpenedList } from '@/lib/saved-lists';
import type { ShoppingList } from '@/lib/shopping-lists';

// Two loads overlap and the older one answers last: its data must reach neither the screen nor the device.

const mockFetchList = jest.fn<Promise<RequestResult<ShoppingList | null>>, []>();
const mockFetchLists = jest.fn<Promise<RequestResult<ShoppingList[]>>, []>();
const mockFetchListItems = jest.fn<Promise<RequestResult<ListItem[]>>, []>();
const mockFetchProducts = jest.fn<Promise<RequestResult<Product[]>>, []>();

jest.mock('expo-router', () => ({
  // Focused from the start and never blurred.
  useFocusEffect: (effect: () => void) => mockUseEffect(effect, [effect]),
}));

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
  }),
}));

jest.mock('@/lib/shopping-lists', () => ({
  fetchList: () => mockFetchList(),
  fetchLists: () => mockFetchLists(),
}));

jest.mock('@/lib/list-items', () => ({ fetchListItems: () => mockFetchListItems() }));

jest.mock('@/lib/products', () => ({ fetchProducts: () => mockFetchProducts() }));

const OLD: ShoppingList = { id: 'list-1', name: 'Old', createdAt: '2026-11-20T12:00:00Z' };
const NEW: ShoppingList = { ...OLD, name: 'New' };
const MILK: ListItem = {
  id: 'milk',
  quantity: '1',
  product: { id: 'product-1', name: 'Milk' },
  zone: { id: 'zone-1', name: 'Dairy' },
  mark: null,
  markedAt: null,
};

const storage = new Map<string, string>();

/** Makes the next two loads wait; the returned function answers the second one first. */
function overlap<T>(fetch: jest.Mock<Promise<RequestResult<T>>, []>, older: T, newer: T) {
  const answers: ((result: RequestResult<T>) => void)[] = [];
  fetch.mockImplementation(() => new Promise((resolve) => void answers.push(resolve)));
  return async () => {
    expect(answers).toHaveLength(2);
    await act(async () => answers[1]({ ok: true, data: newer }));
    await act(async () => answers[0]({ ok: true, data: older }));
  };
}

beforeEach(() => {
  storage.clear();
  mockFetchProducts.mockReset().mockResolvedValue({ ok: true, data: [] });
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

test('My lists', async () => {
  mockFetchLists.mockResolvedValue({ ok: true, data: [OLD] });
  const { result } = await renderHook(() => useShoppingLists('user-1'));
  await waitFor(() => expect(result.current.state).toBe('ready'));

  const answer = overlap(mockFetchLists, [OLD], [NEW]);
  await act(async () => {
    result.current.reload();
    result.current.reload();
  });
  await answer();

  expect(result.current.lists).toEqual([NEW]);
  expect(readMyLists('user-1')).toEqual([NEW]);
});

test("a list's title", async () => {
  mockFetchList.mockResolvedValue({ ok: true, data: OLD });
  const { result } = await renderHook(() => useList('user-1', 'list-1'));
  await waitFor(() => expect(result.current.state).toBe('ready'));

  const answer = overlap<ShoppingList | null>(mockFetchList, OLD, NEW);
  await act(async () => {
    result.current.refresh();
    result.current.refresh();
  });
  await answer();

  expect(result.current.list).toEqual(NEW);
});

test("a list's items", async () => {
  mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK] });
  const { result } = await renderHook(() => useListItems('user-1', 'list-1', OLD));
  await waitFor(() => expect(result.current.state).toBe('ready'));

  const newer = { ...MILK, quantity: '2' };
  const answer = overlap(mockFetchListItems, [MILK], [newer]);
  await act(async () => {
    result.current.refresh();
    result.current.refresh();
  });
  await answer();

  expect(result.current.items).toEqual([newer]);
  expect(readOpenedList('user-1', 'list-1')?.items).toEqual([newer]);
});

test('the remembered products', async () => {
  const older: Product = { id: 'product-1', name: 'Milk', zoneId: 'zone-1' };
  const newer: Product = { ...older, zoneId: 'zone-2' };
  mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK] });
  const { result } = await renderHook(() => useListItems('user-1', 'list-1', OLD));
  await waitFor(() => expect(result.current.products).toEqual([]));

  const answer = overlap(mockFetchProducts, [older], [newer]);
  await act(async () => {
    result.current.refresh();
    result.current.refresh();
  });
  await answer();

  expect(result.current.products).toEqual([newer]);
});
