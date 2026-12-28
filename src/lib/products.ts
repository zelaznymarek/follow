import type { Tables } from '@/lib/database.types';
import { type RequestResult, run } from '@/lib/request';
import { getSupabase } from '@/lib/supabase';

/** Longest product name; matches the database check on `products.name`. */
export const PRODUCT_NAME_MAX_LENGTH = 80;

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
 * The remembered product with this name, ignoring case and surrounding spaces. Only decides what the
 * form shows: `add_list_item` does its own matching, and its answer wins.
 */
export function findProduct(products: Product[], name: string): Product | undefined {
  const wanted = normalize(name);
  return products.find((product) => normalize(product.name) === wanted);
}
