import { fetchProducts, findProduct, type Product } from '@/lib/products';

type Response = { data: unknown; error: unknown; status: number };

/** A postgrest-like query builder: every method chains, and awaiting it yields `settled`. */
function fakeQuery(settled: Promise<Response>) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {
    // biome-ignore lint/suspicious/noThenProperty: the builder is awaited like postgrest-js's.
    then: (resolve: (value: Response) => unknown, reject: (reason: unknown) => unknown) =>
      settled.then(resolve, reject),
  };
  for (const method of ['select', 'order', 'retry']) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    };
  }
  return { builder, calls };
}

let query: ReturnType<typeof fakeQuery>;
const mockFrom = jest.fn();

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ from: mockFrom }),
}));

function respond(response: Response) {
  query = fakeQuery(Promise.resolve(response));
  mockFrom.mockReturnValue(query.builder);
}

function argsOf(method: string) {
  return query.calls.filter((call) => call.method === method).map((call) => call.args);
}

beforeEach(() => {
  mockFrom.mockReset();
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

  test.each(['Mil', 'Oat milk', '', '  '])('%j matches nothing', (name) => {
    expect(findProduct(PRODUCTS, name)).toBeUndefined();
  });
});
