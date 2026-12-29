import {
  fetchProducts,
  findProduct,
  type Product,
  setProductZone,
  suggestProducts,
} from '@/lib/products';
import { LOAD_TIMEOUT_MS } from '@/lib/request';

type Response = { data: unknown; error: unknown; status: number };

/** A postgrest-like query builder: every method chains, and awaiting it yields `settled`. */
function fakeQuery(settled: Promise<Response>) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {
    // biome-ignore lint/suspicious/noThenProperty: the builder is awaited like postgrest-js's.
    then: (resolve: (value: Response) => unknown, reject: (reason: unknown) => unknown) =>
      settled.then(resolve, reject),
  };
  for (const method of ['select', 'order', 'retry', 'abortSignal']) {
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
}

/** The same for a database function; a call that never answers is given as a pending promise. */
function respondToRpc(settled: Promise<Response>) {
  query = fakeQuery(settled);
  mockRpc.mockReturnValue(query.builder);
}

function argsOf(method: string) {
  return query.calls.filter((call) => call.method === method).map((call) => call.args);
}

beforeEach(() => {
  mockFrom.mockReset();
  mockRpc.mockReset();
});

describe('fetchProducts', () => {
  test('loads the remembered products by name, each with its zone', async () => {
    respond({
      data: [
        { id: 'product-1', name: 'Bread', zone_id: 'zone-2' },
        { id: 'product-2', name: 'Milk', zone_id: 'zone-1' },
      ],
      error: null,
      status: 200,
    });

    const result = await fetchProducts();

    expect(mockFrom).toHaveBeenCalledWith('products');
    expect(argsOf('order')).toEqual([['name']]);
    expect(argsOf('retry')).toEqual([[false]]);
    expect(result).toEqual({
      ok: true,
      data: [
        { id: 'product-1', name: 'Bread', zoneId: 'zone-2' },
        { id: 'product-2', name: 'Milk', zoneId: 'zone-1' },
      ],
    });
  });
});

describe('setProductZone', () => {
  const FROZEN_ROW = {
    id: 'zone-3',
    name: 'Frozen',
    position: 3,
    store_id: 'store-1',
    user_id: 'user-1',
    created_at: '2026-12-29T12:00:00Z',
  };

  test.each([
    [{ zoneId: 'zone-3' }, { p_product_id: 'product-2', p_zone_id: 'zone-3' }],
    [{ newZoneName: ' Frozen ' }, { p_product_id: 'product-2', p_new_zone_name: 'Frozen' }],
  ])('%j moves the product and returns its zone', async (zone, args) => {
    respondToRpc(Promise.resolve({ data: FROZEN_ROW, error: null, status: 200 }));

    const result = await setProductZone('product-2', zone);

    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('set_product_zone', args);
    expect(result).toEqual({ ok: true, data: { id: 'zone-3', name: 'Frozen', position: 3 } });
  });

  // Otherwise a request still waiting to be sent moves the product after the user was told it did not.
  test('is cancelled when it is reported as offline', async () => {
    jest.useFakeTimers();
    try {
      respondToRpc(new Promise(() => {}));

      const result = setProductZone('product-2', { zoneId: 'zone-3' });
      const [[signal]] = argsOf('abortSignal') as [[AbortSignal]];
      expect(signal.aborted).toBe(false);
      jest.advanceTimersByTime(LOAD_TIMEOUT_MS);

      expect(await result).toEqual({ ok: false, reason: 'offline' });
      expect(signal.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('findProduct', () => {
  const MILK: Product = { id: 'product-2', name: 'Milk', zoneId: 'zone-1' };
  const ZUREK: Product = { id: 'product-3', name: 'Żurek', zoneId: 'zone-3' };
  const PRODUCTS = [MILK, ZUREK];

  test.each([
    ['milk', MILK],
    ['  MILK ', MILK],
    ['żurek', ZUREK],
  ])('%j matches ignoring case and surrounding spaces', (name, expected) => {
    expect(findProduct(PRODUCTS, name)).toBe(expected);
  });

  test.each(['Mil', 'Oat milk', 'zurek', '', '  '])('%j matches nothing', (name) => {
    expect(findProduct(PRODUCTS, name)).toBeUndefined();
  });
});

// The expected names are written by hand, in the order they should be shown.
describe('suggestProducts', () => {
  /** Products with these names, given in the order the server returns them. */
  function remembered(...names: string[]): Product[] {
    return names.map((name) => ({ id: `product-${name}`, name, zoneId: 'zone-1' }));
  }

  function suggestedNames(products: Product[], text: string) {
    return suggestProducts(products, text).map(({ name }) => name);
  }

  test('finds the text anywhere in the name, with names that start with it first', () => {
    const products = remembered('Bread', 'Mazurek', 'Milk', 'Milk chocolate', 'Oat milk', 'Żurek');

    expect(suggestedNames(products, 'zur')).toEqual(['Żurek', 'Mazurek']);
    expect(suggestedNames(products, 'milk')).toEqual(['Milk', 'Milk chocolate', 'Oat milk']);
    expect(suggestedNames(products, 'xyz')).toEqual([]);
  });

  test.each([
    ['MIL', 'Milk'],
    ['  mil ', 'Milk'],
    ['zol', 'Żółty ser'],
    ['żur', 'Zurek'],
    ['zazolc gesla jazn', 'Zażółć gęślą jaźń'],
  ])('%j finds %j, ignoring case, surrounding spaces and Polish accents', (text, name) => {
    expect(suggestedNames(remembered(name), text)).toEqual([name]);
  });

  test.each(['', '  '])('%j suggests nothing', (text) => {
    expect(suggestedNames(remembered('Milk'), text)).toEqual([]);
  });

  test('stops at five, keeping the names that start with the text', () => {
    const products = remembered('Aser', 'Ser 1', 'Ser 2', 'Ser 3', 'Ser 4', 'Ser 5');

    expect(suggestedNames(products, 'ser')).toEqual(['Ser 1', 'Ser 2', 'Ser 3', 'Ser 4', 'Ser 5']);
  });
});
