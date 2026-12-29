import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { fetchListItems, type ListItem } from '@/lib/list-items';
import { subscribeDelivered } from '@/lib/mark-sender';
import { fetchProducts, type Product } from '@/lib/products';
import {
  moveSavedProduct,
  readOpenedList,
  removeSavedItem,
  saveOpenedList,
} from '@/lib/saved-lists';
import { confirmSession } from '@/lib/session-check';
import type { ShoppingList } from '@/lib/shopping-lists';
import type { Zone } from '@/lib/store';
import { applyMarks, readWaitingMarks, subscribe, type WaitingMark } from '@/lib/waiting-marks';

export type ListItemsState = 'loading' | 'ready' | 'offline' | 'error';

export type ListItemsValue = {
  state: ListItemsState;
  /**
   * The items with the marks that wait to be sent drawn over them: the saved copy until a load succeeds,
   * `null` without either. Like `products`, they are kept during `reload()` and after a failed load.
   */
  items: ListItem[] | null;
  /**
   * The user's remembered products; `null` until they loaded once. Requested together with the items, but
   * they may answer later: `state` can be `ready` while they are still `null`.
   */
  products: Product[] | null;
  /** Loads again behind the spinner (Retry). */
  reload(): void;
  /**
   * Loads again while the current items stay visible (after a change). Resolves once that load has
   * settled, so a screen can wait for the new data before re-enabling its controls.
   */
  refresh(): Promise<void>;
  /** Leaves out an item the account confirmed as removed, here and on the device. */
  removeItem(itemId: string): void;
  /** Puts a product in the zone the account confirmed, on its item and among the products. */
  moveProduct(productId: string, zone: Zone): void;
};

/** `loaded` is false for the saved copy, which does not need to be saved again. */
type Rows = { items: ListItem[]; loaded: boolean };

/**
 * One list's items and the user's remembered products, loaded when the screen gains focus. The copy saved
 * on the device is shown until the server answers, and is renewed once both the items and `list` (its
 * title, from `useList`) are there. Mount the screen anew for another user or list (`key`).
 */
export function useListItems(
  userId: string | null,
  listId: string,
  list: ShoppingList | null
): ListItemsValue {
  const [state, setState] = useState<ListItemsState>('loading');
  const [rows, setRows] = useState<Rows | null>(null);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [waiting, setWaiting] = useState<WaitingMark[]>([]);
  const latestRequest = useRef(0);

  // useFocusEffect re-runs whenever its callback changes, so both callbacks must be stable. This is
  // the hook's contract, not a performance memo (the React Compiler does not run under Jest).
  const load = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;

    async function loadItems() {
      // The answer may have been read before a mark that is delivered during the load, and that mark no
      // longer waits when the answer arrives.
      const delivered: WaitingMark[] = [];
      const stopCollecting = subscribeDelivered((owner, mark) => {
        if (owner === userId) {
          delivered.push(mark);
        }
      });
      const result = await confirmSession(userId, await fetchListItems(listId));
      // No `await` from here until the rows are set: a mark delivered in between would be lost.
      stopCollecting();
      if (request === latestRequest.current && result.ok) {
        setRows({ items: applyMarks(result.data, delivered), loaded: true });
        // Only ends the spinner. The message of an earlier failure stays until the products answer too.
        setState((current) => (current === 'loading' ? 'ready' : current));
      }
      return result;
    }

    async function loadProducts() {
      const result = await confirmSession(userId, await fetchProducts());
      if (request === latestRequest.current && result.ok) {
        setProducts(result.data);
      }
      return result;
    }

    const [itemsResult, productsResult] = await Promise.all([loadItems(), loadProducts()]);
    if (request !== latestRequest.current) {
      return; // A newer load started meanwhile; its result wins.
    }
    if (!itemsResult.ok) {
      setState(itemsResult.reason);
    } else if (!productsResult.ok) {
      setState(productsResult.reason);
    } else {
      setState('ready');
    }
  }, [userId, listId]);

  useFocusEffect(
    useCallback(() => {
      const saved = readOpenedList(userId, listId);
      if (saved) {
        setRows((current) => current ?? { items: saved.items, loaded: false });
        setState((current) => (current === 'loading' ? 'ready' : current));
      }
      setWaiting(readWaitingMarks(userId));
      load();
    }, [userId, listId, load])
  );

  useEffect(() => {
    const stopWaiting = subscribe((change) => {
      if (change.userId === userId) {
        setWaiting(readWaitingMarks(userId));
      }
    });
    // Announced right before the mark stops waiting, so the row never shows its old state in between.
    const stopDelivered = subscribeDelivered((owner, mark) => {
      if (owner === userId) {
        setRows((current) => current && { ...current, items: applyMarks(current.items, [mark]) });
      }
    });
    return () => {
      stopWaiting();
      stopDelivered();
    };
  }, [userId]);

  useEffect(() => {
    if (list && rows?.loaded) {
      saveOpenedList(userId, { list, items: rows.items });
    }
  }, [userId, list, rows]);

  function reload() {
    setState('loading');
    load();
  }

  function refresh() {
    return load();
  }

  function removeItem(itemId: string) {
    removeSavedItem(userId, listId, itemId);
    setRows(
      (current) => current && { ...current, items: current.items.filter(({ id }) => id !== itemId) }
    );
  }

  function moveProduct(productId: string, zone: Zone) {
    // Rows that came from the saved copy are not saved by the effect above.
    moveSavedProduct(userId, listId, productId, zone);
    setRows(
      (current) =>
        current && {
          ...current,
          items: current.items.map((item) =>
            item.product.id === productId ? { ...item, zone } : item
          ),
        }
    );
    setProducts(
      (current) =>
        current?.map((product) =>
          product.id === productId ? { ...product, zoneId: zone.id } : product
        ) ?? null
    );
  }

  return {
    state,
    items: rows && applyMarks(rows.items, waiting),
    products,
    reload,
    refresh,
    removeItem,
    moveProduct,
  };
}
