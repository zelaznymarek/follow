import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { readOpenedList, removeSavedList } from '@/lib/saved-lists';
import { confirmSession } from '@/lib/session-check';
import { fetchList, type ShoppingList } from '@/lib/shopping-lists';

export type ListState = 'loading' | 'ready' | 'missing' | 'offline' | 'error';

export type ListValue = {
  /** `missing` once the account confirmed that the list does not exist. */
  state: ListState;
  /** The saved copy until a load succeeds; kept during `reload()` and after a failed load. */
  list: ShoppingList | null;
  /** Loads again behind the spinner (Retry). */
  reload(): void;
  /** Loads again while the current list stays visible (after a change). */
  refresh(): Promise<void>;
};

/**
 * One list without its items, loaded when the screen gains focus. The copy saved on the device is shown
 * until the server answers. Mount the screen anew for another user or list (`key`).
 */
export function useList(userId: string | null, listId: string): ListValue {
  const [state, setState] = useState<ListState>('loading');
  const [list, setList] = useState<ShoppingList | null>(null);
  const latestRequest = useRef(0);

  // useFocusEffect re-runs whenever its callback changes, so both callbacks must be stable. This is
  // the hook's contract, not a performance memo (the React Compiler does not run under Jest).
  const load = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    const result = await confirmSession(userId, await fetchList(listId));
    if (request !== latestRequest.current) {
      return; // A newer load started meanwhile; its result wins.
    }
    if (!result.ok) {
      setState(result.reason);
    } else if (result.data) {
      setList(result.data);
      setState('ready');
    } else {
      removeSavedList(userId, listId);
      setList(null);
      setState('missing');
    }
  }, [userId, listId]);

  useFocusEffect(
    useCallback(() => {
      const saved = readOpenedList(userId, listId);
      if (saved) {
        setList((current) => current ?? saved.list);
        setState((current) => (current === 'loading' ? 'ready' : current));
      }
      load();
    }, [userId, listId, load])
  );

  function reload() {
    setState('loading');
    load();
  }

  function refresh() {
    return load();
  }

  return { state, list, reload, refresh };
}
