import {
  addListItem,
  fetchListItems,
  removeListItem,
  sendItemMark,
  setItemQuantity,
} from '@/lib/list-items';

type Response = { data: unknown; error: unknown; status: number };

/** A postgrest-like query builder: every method chains, and awaiting it yields `settled`. */
function fakeQuery(settled: Promise<Response>) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {
    // biome-ignore lint/suspicious/noThenProperty: the builder is awaited like postgrest-js's.
    then: (resolve: (value: Response) => unknown, reject: (reason: unknown) => unknown) =>
      settled.then(resolve, reject),
  };
  for (const method of [
    'select',
    'update',
    'delete',
    'eq',
    'order',
    'single',
    'retry',
    'abortSignal',
  ]) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    };
  }
  return { builder, calls };
}

let query: ReturnType<typeof fakeQuery>;
const mockFrom = jest.fn();
const mockRpc = jest.fn();

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ from: mockFrom, rpc: mockRpc }),
}));

function respond(response: Response) {
  query = fakeQuery(Promise.resolve(response));
  mockFrom.mockReturnValue(query.builder);
  mockRpc.mockReturnValue(query.builder);
}

function argsOf(method: string) {
  return query.calls.filter((call) => call.method === method).map((call) => call.args);
}

let warn: jest.SpyInstance;

beforeEach(() => {
  mockFrom.mockReset();
  mockRpc.mockReset();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe('fetchListItems', () => {
  test('loads the items of one list in the order added, each with its product, zone, route position and mark', async () => {
    respond({
      data: [
        {
          id: 'item-1',
          quantity: '2',
          mark: 'bought',
          marked_at: '2026-12-28T12:00:00.123456+00:00',
          products: {
            id: 'product-1',
            name: 'Milk',
            zones: { id: 'zone-1', name: 'Dairy', position: 3 },
          },
        },
        {
          id: 'item-2',
          quantity: null,
          mark: 'a mark from a newer version',
          marked_at: null,
          products: {
            id: 'product-2',
            name: 'Bread',
            zones: { id: 'zone-2', name: 'Bakery', position: 1 },
          },
        },
      ],
      error: null,
      status: 200,
    });

    const result = await fetchListItems('list-1');

    expect(mockFrom).toHaveBeenCalledWith('list_items');
    expect(argsOf('select')).toEqual([
      ['id, quantity, mark, marked_at, products(id, name, zones(id, name, position))'],
    ]);
    expect(argsOf('eq')).toEqual([['list_id', 'list-1']]);
    expect(argsOf('order')).toEqual([['created_at'], ['id']]);
    expect(argsOf('retry')).toEqual([[false]]);
    expect(result).toEqual({
      ok: true,
      data: [
        {
          id: 'item-1',
          quantity: '2',
          product: { id: 'product-1', name: 'Milk' },
          zone: { id: 'zone-1', name: 'Dairy', position: 3 },
          mark: 'bought',
          markedAt: '2026-12-28T12:00:00.123456+00:00',
        },
        {
          id: 'item-2',
          quantity: null,
          product: { id: 'product-2', name: 'Bread' },
          zone: { id: 'zone-2', name: 'Bakery', position: 1 },
          mark: null,
          markedAt: null,
        },
      ],
    });
  });
});

describe('addListItem', () => {
  // The arguments left out here fall back to the SQL function's `default null`.
  test.each([
    ['a remembered product', null, {}],
    ['a chosen zone', { zoneId: 'zone-1' }, { p_zone_id: 'zone-1' }],
    ['a new zone', { newZoneName: ' Dairy ' }, { p_new_zone_name: 'Dairy' }],
  ])('sends %s and returns the new item id', async (_case, zone, zoneArgs) => {
    respond({ data: 'item-1', error: null, status: 200 });

    const result = await addListItem({
      listId: 'list-1',
      name: ' Milk ',
      quantity: ' 300g ',
      zone,
    });

    expect(mockRpc).toHaveBeenCalledWith('add_list_item', {
      p_list_id: 'list-1',
      p_name: 'Milk',
      p_quantity: '300g',
      ...zoneArgs,
    });
    expect(result).toEqual({ ok: true, data: 'item-1' });
  });

  test('a blank quantity is not sent', async () => {
    respond({ data: 'item-1', error: null, status: 200 });

    await addListItem({ listId: 'list-1', name: 'Milk', quantity: '  ', zone: null });

    expect(mockRpc).toHaveBeenCalledWith('add_list_item', { p_list_id: 'list-1', p_name: 'Milk' });
  });

  test('a product already on the list is a duplicate and is not logged', async () => {
    respond({
      data: null,
      error: {
        message:
          'duplicate key value violates unique constraint "list_items_list_id_product_id_key"',
        code: '23505',
      },
      status: 409,
    });

    expect(await addListItem({ listId: 'list-1', name: 'Milk', quantity: '', zone: null })).toEqual(
      { ok: false, reason: 'duplicate' }
    );
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('setItemQuantity', () => {
  test.each([
    [' 300g ', '300g'],
    ['   ', null],
  ])('%j is saved as %j on that item only', async (typed, saved) => {
    respond({ data: { quantity: saved }, error: null, status: 200 });

    const result = await setItemQuantity('item-1', typed);

    expect(mockFrom).toHaveBeenCalledWith('list_items');
    expect(argsOf('update')).toEqual([[{ quantity: saved }]]);
    expect(argsOf('eq')).toEqual([['id', 'item-1']]);
    expect(result).toEqual({ ok: true, data: saved });
  });
});

describe('removeListItem', () => {
  test('deletes that item only', async () => {
    respond({ data: null, error: null, status: 204 });

    const result = await removeListItem('item-1');

    expect(mockFrom).toHaveBeenCalledWith('list_items');
    expect(argsOf('delete')).toHaveLength(1);
    expect(argsOf('eq')).toEqual([['id', 'item-1']]);
    expect(result).toEqual({ ok: true, data: undefined });
  });
});

describe('sendItemMark', () => {
  test.each(['bought', 'unavailable', null] as const)(
    'sends %s with its time and a signal that cancels it',
    async (mark) => {
      respond({ data: true, error: null, status: 200 });

      const result = await sendItemMark({
        itemId: 'item-1',
        listId: 'list-1',
        mark,
        markedAt: '2026-12-28T12:00:00.000Z',
      });

      expect(mockRpc).toHaveBeenCalledWith('set_item_mark', {
        p_item_id: 'item-1',
        p_mark: mark,
        p_marked_at: '2026-12-28T12:00:00.000Z',
      });
      expect(argsOf('abortSignal')).toEqual([[expect.any(AbortSignal)]]);
      expect(result).toEqual({ ok: true, data: true });
    }
  );
});
