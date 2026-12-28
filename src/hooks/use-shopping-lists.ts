import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { openedListIds, readMyLists, saveMyLists } from '@/lib/saved-lists';
import { confirmSession } from '@/lib/session-check';
import { fetchLists, type ShoppingList } from '@/lib/shopping-lists';

export type ShoppingListsState = 'loading' | 'ready' | 'offline' | 'error';

export type ShoppingListsValue = {
  state: ShoppingListsState;
  /** The saved copy until a load succeeds; kept during `reload()` and after a failed load. */
  lists: ShoppingList[];
  reload(): void;
};

/**
 * The user's lists, loaded when the screen gains focus (so returning to it refreshes). The copy saved on
 * the device is shown until the server answers. Mount the screen anew for another user (`key`).
 */
export function useShoppingLists(userId: string | null): ShoppingListsValue {
  const [state, setState] = useState<ShoppingListsState>('loading');
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const latestRequest = useRef(0);

  // useFocusEffect re-runs whenever its callback changes, so both callbacks must be stable. This is
  // the hook's contract, not a performance memo (the React Compiler does not run under Jest).
  const load = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    const openedBefore = openedListIds(userId);
    const result = await confirmSession(userId, await fetchLists());
    if (request !== latestRequest.current) {
      return; // A newer load started meanwhile; its result wins.
    }
    if (result.ok) {
      setLists(saveMyLists(userId, result.data, openedBefore));
      setState('ready');
    } else {
      setState(result.reason);
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      // Read on every focus: a list opened or deleted since the last load changed the saved copy.
      const saved = readMyLists(userId);
      if (saved) {
        setLists(saved);
      }
      if (saved && saved.length > 0) {
        setState((current) => (current === 'loading' ? 'ready' : current));
      }
      load();
    }, [userId, load])
  );

  function reload() {
    setState('loading');
    load();
  }

  return { state, lists, reload };
}
