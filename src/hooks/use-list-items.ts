import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { fetchListItems, type ListItem } from '@/lib/list-items';
import { fetchProducts, type Product } from '@/lib/products';

export type ListItemsState = 'loading' | 'ready' | 'offline' | 'error';

export type ListItemsValue = {
  state: ListItemsState;
  /**
   * The items last loaded successfully, `null` until a load succeeds. Like `products`, they are kept
   * during `reload()` and after a failed load, so screens decide on `state` first.
   */
  items: ListItem[] | null;
  /** The user's remembered products, loaded together with the items. */
  products: Product[] | null;
  /** Loads again behind the spinner (Retry). */
  reload(): void;
  /**
   * Loads again while the current items stay visible (after a change). Resolves once that load has
   * settled, so a screen can wait for the new data before re-enabling its controls.
   */
  refresh(): Promise<void>;
};

/** One list's items and the user's remembered products, loaded when the screen gains focus. */
export function useListItems(listId: string): ListItemsValue {
  const [state, setState] = useState<ListItemsState>('loading');
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [products, setProducts] = useState<Product[] | null>(null);
  const latestRequest = useRef(0);

  // useFocusEffect re-runs whenever its callback changes, so both callbacks must be stable. This is
  // the hook's contract, not a performance memo (the React Compiler does not run under Jest).
  const load = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    const [itemsResult, productsResult] = await Promise.all([
      fetchListItems(listId),
      fetchProducts(),
    ]);
    if (request !== latestRequest.current) {
      return; // A newer load started meanwhile; its result wins.
    }
    if (!itemsResult.ok) {
      setState(itemsResult.reason);
    } else if (!productsResult.ok) {
      setState(productsResult.reason);
    } else {
      setItems(itemsResult.data);
      setProducts(productsResult.data);
      setState('ready');
    }
  }, [listId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  function reload() {
    setState('loading');
    load();
  }

  function refresh() {
    return load();
  }

  return { state, items, products, reload, refresh };
}
