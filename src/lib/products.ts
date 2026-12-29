import type { Tables } from '@/lib/database.types';
import type { ZoneChoice } from '@/lib/list-items';
import { type RequestResult, run } from '@/lib/request';
import type { Zone } from '@/lib/store';
import { getSupabase } from '@/lib/supabase';

/** Longest product name; matches the database check on `products.name`. */
export const PRODUCT_NAME_MAX_LENGTH = 80;

/** Most products suggested at once; typing more narrows them down. */
export const SUGGESTION_LIMIT = 5;

export type Product = { id: string; name: string; zoneId: string };

type ProductRow = Pick<Tables<'products'>, 'id' | 'name' | 'zone_id'>;

const PRODUCT_COLUMNS = 'id, name, zone_id';

function toProduct(row: ProductRow): Product {
  return { id: row.id, name: row.name, zoneId: row.zone_id };
}

function normalize(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/** All the products the signed-in user has used, by name. */
export function fetchProducts(): Promise<RequestResult<Product[]>> {
  return run(
    'products',
    'fetchProducts',
    () =>
      getSupabase()
        .from('products')
        .select(PRODUCT_COLUMNS)
        .order('name')
        // postgrest-js otherwise retries a failed GET 3 times (1 s, 2 s, 4 s) before reporting offline.
        .retry(false),
    (rows) => rows.map(toProduct)
  );
}

/**
 * Moves a remembered product to another zone in one database call, creating the zone when it is new, and
 * returns the zone it is in now. Every list with the product follows.
 */
export function setProductZone(
  productId: string,
  zone: NonNullable<ZoneChoice>
): Promise<RequestResult<Zone>> {
  return run(
    'products',
    'setProductZone',
    (signal) =>
      getSupabase()
        .rpc('set_product_zone', {
          p_product_id: productId,
          ...('zoneId' in zone
            ? { p_zone_id: zone.zoneId }
            : { p_new_zone_name: zone.newZoneName.trim() }),
        })
        .abortSignal(signal),
    ({ id, name, position }) => ({ id, name, position })
  );
}

/**
 * The remembered product with this name, ignoring case and surrounding spaces. Only decides what the
 * form shows: `add_list_item` does its own matching, and its answer wins.
 */
export function findProduct(products: Product[], name: string): Product | undefined {
  const wanted = normalize(name);
  return products.find((product) => normalize(product.name) === wanted);
}

const PLAIN_LETTERS: Record<string, string> = {
  ą: 'a',
  ć: 'c',
  ę: 'e',
  ł: 'l',
  ń: 'n',
  ó: 'o',
  ś: 's',
  ź: 'z',
  ż: 'z',
};

function withoutAccents(name: string): string {
  return normalize(name).replace(/[ąćęłńóśźż]/g, (letter) => PLAIN_LETTERS[letter]);
}

/**
 * The remembered products whose name contains the text, ignoring case and Polish accents: first those that
 * start with it, otherwise in the order given. Looser than `findProduct`, which decides what is the same
 * product.
 */
export function suggestProducts(products: Product[], text: string): Product[] {
  const wanted = withoutAccents(text);
  if (!wanted) {
    return [];
  }
  const starting: Product[] = [];
  const containing: Product[] = [];
  for (const product of products) {
    const index = withoutAccents(product.name).indexOf(wanted);
    if (index === 0) {
      starting.push(product);
    } else if (index > 0) {
      containing.push(product);
    }
  }
  return [...starting, ...containing].slice(0, SUGGESTION_LIMIT);
}
