import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useEffect as mockUseEffect } from 'react';

import { useListItems } from '@/hooks/use-list-items';
import type { ListItem } from '@/lib/list-items';
import { sendWaitingMarks } from '@/lib/mark-sender';
import type { Product } from '@/lib/products';
import type { RequestResult } from '@/lib/request';
import { readOpenedList } from '@/lib/saved-lists';
import { type Mark, readWaitingMarks, setWaitingMark } from '@/lib/waiting-marks';

// The marks are not shown on the screen yet, so what the screen gets is tested here.

const mockFetchListItems = jest.fn<Promise<RequestResult<ListItem[]>>, []>();
const mockFetchProducts = jest.fn<Promise<RequestResult<Product[]>>, []>();
const mockSendItemMark = jest.fn<Promise<RequestResult<boolean>>, []>();

jest.mock('expo-router', () => ({
  // Focused from the start and never blurred.
  useFocusEffect: (effect: () => void) => mockUseEffect(effect, [effect]),
}));

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }) },
  }),
}));

jest.mock('@/lib/list-items', () => ({
  fetchListItems: () => mockFetchListItems(),
  sendItemMark: () => mockSendItemMark(),
}));

jest.mock('@/lib/products', () => ({
  fetchProducts: () => mockFetchProducts(),
}));

const LIST = { id: 'list-1', name: 'Weekend', createdAt: '2026-11-20T12:00:00Z' };
const MILK: ListItem = {
  id: 'milk',
  quantity: null,
  product: { id: 'product-1', name: 'Milk' },
  zone: { id: 'zone-1', name: 'Dairy' },
  mark: null,
  markedAt: null,
};

const storage = new Map<string, string>();

function mark(value: Mark) {
  return setWaitingMark('user-1', { itemId: 'milk', listId: 'list-1', mark: value });
}

/** Makes the next loads of `fetch` wait until the returned function answers them. */
function hold<T>(fetch: jest.Mock<Promise<RequestResult<T>>, []>) {
  let answer: (result: RequestResult<T>) => void = () => {};
  fetch.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  return (result: RequestResult<T>) => answer(result);
}

/** Renders the hook and records every mark the row had, so a flash of an old one is seen. */
async function renderItems() {
  const shown: (Mark | undefined)[] = [];
  const hook = await renderHook(() => {
    const value = useListItems('user-1', 'list-1', LIST);
    shown.push(value.items?.[0].mark);
    return value;
  });
  await waitFor(() => expect(hook.result.current.items).not.toBeNull());
  return { ...hook, shown };
}

beforeEach(() => {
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
  mockFetchListItems.mockReset().mockResolvedValue({ ok: true, data: [MILK] });
  mockFetchProducts.mockReset().mockResolvedValue({ ok: true, data: [] });
  mockSendItemMark.mockReset().mockResolvedValue({ ok: true, data: true });
});

test('a waiting mark shows at once and stays after a refresh returns the old value', async () => {
  const { result } = await renderItems();

  await act(async () => void mark('bought'));
  expect(result.current.items?.[0].mark).toBe('bought');

  await act(() => result.current.refresh());
  expect(result.current.items?.[0].mark).toBe('bought');
});

test('a waiting mark shows on the saved copy after a fresh start', async () => {
  const { unmount } = await renderItems();
  await unmount();
  mark('unavailable');
  mockFetchListItems.mockResolvedValue({ ok: false, reason: 'offline' });

  const { result } = await renderItems();

  await waitFor(() => expect(result.current.state).toBe('offline'));
  expect(result.current.items?.[0].mark).toBe('unavailable');
});

test('a delivered mark stays on the row and in the copy, with its time', async () => {
  const { result, shown } = await renderItems();
  let markedAt = '';
  await act(async () => {
    markedAt = mark('bought').markedAt;
  });
  shown.length = 0;

  await act(() => sendWaitingMarks('user-1'));

  expect(readWaitingMarks('user-1')).toEqual([]);
  expect(new Set(shown)).toEqual(new Set(['bought']));
  expect(result.current.items).toEqual([{ ...MILK, mark: 'bought', markedAt }]);
  expect(readOpenedList('user-1', 'list-1')?.items).toEqual(result.current.items);
});

describe('products that answer after the items', () => {
  test('do not hold back the items or their saved copy', async () => {
    const answerProducts = hold(mockFetchProducts);
    const { result } = await renderItems();

    expect(result.current).toMatchObject({ state: 'ready', items: [MILK], products: null });
    expect(readOpenedList('user-1', 'list-1')?.items).toEqual([MILK]);

    await act(async () => answerProducts({ ok: false, reason: 'offline' }));
    expect(result.current).toMatchObject({ state: 'offline', items: [MILK], products: null });
  });

  test('are still waited for by refresh', async () => {
    const { result } = await renderItems();
    const answerProducts = hold(mockFetchProducts);
    const settled = jest.fn();

    await act(async () => void result.current.refresh().then(settled));
    expect(settled).not.toHaveBeenCalled();

    await act(async () => answerProducts({ ok: true, data: [] }));
    expect(settled).toHaveBeenCalledTimes(1);
  });

  test('keep their failure in place during a background reload', async () => {
    mockFetchProducts.mockResolvedValue({ ok: false, reason: 'error' });
    const { result } = await renderItems();
    await waitFor(() => expect(result.current.state).toBe('error'));
    const answerProducts = hold(mockFetchProducts);
    const newer = { ...MILK, quantity: '2' };
    mockFetchListItems.mockResolvedValue({ ok: true, data: [newer] });

    await act(async () => void result.current.refresh());
    expect(result.current).toMatchObject({ state: 'error', items: [newer] });

    await act(async () => answerProducts({ ok: true, data: [] }));
    expect(result.current.state).toBe('ready');
  });

  test('do not undo marks delivered before or after the items arrived', async () => {
    const { result } = await renderItems();
    const answerItems = hold(mockFetchListItems);
    const answerProducts = hold(mockFetchProducts);
    let markedAt = '';

    await act(async () => {
      result.current.refresh();
      markedAt = mark('bought').markedAt;
      await sendWaitingMarks('user-1');
    });
    await act(async () => answerItems({ ok: true, data: [{ ...MILK, quantity: '2' }] }));
    expect(result.current.items).toEqual([{ ...MILK, quantity: '2', mark: 'bought', markedAt }]);

    await act(async () => {
      mark('unavailable');
      await sendWaitingMarks('user-1');
    });
    await act(async () => answerProducts({ ok: true, data: [] }));
    expect(readWaitingMarks('user-1')).toEqual([]);
    expect(result.current.items?.[0]).toMatchObject({ quantity: '2', mark: 'unavailable' });
    expect(readOpenedList('user-1', 'list-1')?.items).toEqual(result.current.items);
  });
});

describe('a load that a mark was delivered during', () => {
  async function loadDuringDelivery(answerWith: (markedAt: string) => ListItem) {
    const { result } = await renderItems();
    let answer: (loaded: RequestResult<ListItem[]>) => void = () => {};
    mockFetchListItems.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    let markedAt = '';
    await act(async () => {
      markedAt = mark('bought').markedAt;
      const refreshed = result.current.refresh();
      await sendWaitingMarks('user-1');
      answer({ ok: true, data: [answerWith(markedAt)] });
      await refreshed;
    });
    return { items: result.current.items, markedAt };
  }

  test('does not bring back the old mark', async () => {
    const { items, markedAt } = await loadDuringDelivery(() => MILK);

    expect(items).toEqual([{ ...MILK, mark: 'bought', markedAt }]);
    expect(readOpenedList('user-1', 'list-1')?.items).toEqual(items);
  });

  test('still brings a later mark of another device', async () => {
    const { items } = await loadDuringDelivery((markedAt) => ({
      ...MILK,
      mark: 'unavailable',
      markedAt: new Date(Date.parse(markedAt) + 1000).toISOString(),
    }));

    expect(items?.[0].mark).toBe('unavailable');
  });
});

test('a load started after the delivery is trusted, also when the phone clock is ahead', async () => {
  const { result } = await renderItems();
  await act(async () => void mark('bought'));
  await act(() => sendWaitingMarks('user-1'));
  // Marked by another device later, at a time the server's clock puts before the phone's.
  const other = { ...MILK, mark: 'unavailable' as const, markedAt: '2026-01-01T00:00:00Z' };
  mockFetchListItems.mockResolvedValue({ ok: true, data: [other] });

  await act(() => result.current.refresh());

  expect(result.current.items).toEqual([other]);
  expect(readOpenedList('user-1', 'list-1')?.items).toEqual([other]);
});

describe('moving a product to another zone', () => {
  const BAKERY = { id: 'zone-2', name: 'Bakery', position: 2 };
  const BREAD: ListItem = { ...MILK, id: 'bread', product: { id: 'product-2', name: 'Bread' } };
  const PRODUCTS: Product[] = [
    { id: 'product-1', name: 'Milk', zoneId: 'zone-1' },
    { id: 'product-2', name: 'Bread', zoneId: 'zone-1' },
  ];
  const MOVED = [{ ...MILK, zone: BAKERY }, BREAD];

  beforeEach(() => {
    mockFetchListItems.mockResolvedValue({ ok: true, data: [MILK, BREAD] });
    mockFetchProducts.mockResolvedValue({ ok: true, data: PRODUCTS });
  });

  test('changes its item, the remembered product and the saved copy', async () => {
    const { result } = await renderItems();
    await waitFor(() => expect(result.current.products).toEqual(PRODUCTS));

    await act(async () => result.current.moveProduct('product-1', BAKERY));

    expect(result.current.items).toEqual(MOVED);
    expect(result.current.products).toEqual([{ ...PRODUCTS[0], zoneId: 'zone-2' }, PRODUCTS[1]]);
    expect(readOpenedList('user-1', 'list-1')?.items).toEqual(MOVED);
  });

  test('is kept in the saved copy also when the items have not loaded since', async () => {
    const { unmount } = await renderItems();
    await unmount();
    mockFetchListItems.mockResolvedValue({ ok: false, reason: 'offline' });
    const { result } = await renderItems();

    await act(async () => result.current.moveProduct('product-1', BAKERY));

    expect(result.current.items).toEqual(MOVED);
    expect(readOpenedList('user-1', 'list-1')?.items).toEqual(MOVED);
  });

  test('is not undone by an older load that answers later, or by a failed refresh', async () => {
    const { result } = await renderItems();
    const answerOldLoad = hold(mockFetchListItems);
    await act(async () => void result.current.refresh());
    mockFetchListItems.mockResolvedValue({ ok: false, reason: 'offline' });

    await act(async () => {
      result.current.moveProduct('product-1', BAKERY);
      await result.current.refresh();
    });
    await act(async () => answerOldLoad({ ok: true, data: [MILK, BREAD] }));

    expect(result.current.state).toBe('offline');
    expect(result.current.items).toEqual(MOVED);
  });
});
