import { AppState, Platform } from 'react-native';

import { sendItemMark } from '@/lib/list-items';
import { LOAD_TIMEOUT_MS, timeout } from '@/lib/request';
import { getSupabase } from '@/lib/supabase';
import {
  dropWaitingMark,
  readWaitingMarks,
  subscribe,
  type WaitingMark,
} from '@/lib/waiting-marks';

/** How often waiting marks are sent again while the app is in the foreground. */
export const RETRY_INTERVAL_MS = 30_000;

type DeliveredListener = (userId: string, delivered: WaitingMark) => void;

const deliveredListeners = new Set<DeliveredListener>();

/** The run in progress per user. */
const runs = new Map<string, Promise<void>>();

/**
 * Calls `listener` with each mark the account confirmed, while that mark is still waiting: whatever the
 * listener updates already holds the mark when the waiting one disappears. Returns the function that
 * stops it. If a listener throws, the mark keeps waiting and is sent again later.
 */
export function subscribeDelivered(listener: DeliveredListener): () => void {
  deliveredListeners.add(listener);
  return () => {
    deliveredListeners.delete(listener);
  };
}

/** Whether requests are now made as this user. Without a session supabase-js sends them anonymously. */
async function hasSession(userId: string): Promise<boolean> {
  const limit = timeout(LOAD_TIMEOUT_MS);
  try {
    // An expired access token is refreshed first, which offline can take ~25 s.
    const result = await Promise.race([getSupabase().auth.getSession(), limit.promise]);
    return result !== 'timeout' && result.data.session?.user.id === userId;
  } catch (error) {
    console.warn('[mark-sender] reading the session failed', error);
    return false;
  } finally {
    limit.cancel();
  }
}

/** Sends one mark and drops it if that is safe. Returns whether the run may go on. */
async function deliver(userId: string, waiting: WaitingMark): Promise<boolean> {
  const result = await sendItemMark(waiting);
  if (!result.ok) {
    // Any other error may concern this mark only, so the next ones still get their turn.
    return result.reason !== 'offline';
  }
  if (result.data) {
    // Announced before it is dropped, or the row would show its old state until the next load.
    for (const listener of deliveredListeners) {
      listener(userId, waiting);
    }
  } else if (!(await hasSession(userId))) {
    // After a sign-out the user's own item looks gone too, so the answer proves nothing.
    return false;
  }
  dropWaitingMark(userId, waiting);
  return true;
}

async function sendAll(userId: string): Promise<void> {
  // Each mark is tried once per run, so one that keeps failing waits for the next run.
  const tried = new Set<string>();
  const next = () =>
    readWaitingMarks(userId).find(({ itemId, markedAt }) => !tried.has(`${itemId} ${markedAt}`));

  try {
    while (next()) {
      // Checked before every mark: the user can change between two of them.
      if (!(await hasSession(userId))) {
        return;
      }
      // Read again, because the mark can change during the check.
      const waiting = next();
      if (!waiting) {
        return;
      }
      tried.add(`${waiting.itemId} ${waiting.markedAt}`);
      try {
        if (!(await deliver(userId, waiting))) {
          return;
        }
      } catch (error) {
        console.warn('[mark-sender] handling a delivered mark failed', error);
      }
    }
  } finally {
    // In the same step as the last check for marks, so a mark set after it starts a new run.
    runs.delete(userId);
  }
}

/**
 * Sends the user's waiting marks, oldest first and one at a time, and never rejects. A mark is dropped
 * only once the account confirmed it or its item is gone; otherwise it waits for the next run. Calls
 * made during a run share it, and marks set during a run are sent by it.
 */
export function sendWaitingMarks(userId: string): Promise<void> {
  const current = runs.get(userId);
  if (current) {
    return current;
  }
  if (readWaitingMarks(userId).length === 0) {
    return Promise.resolve();
  }
  const run = sendAll(userId);
  runs.set(userId, run);
  return run;
}

/**
 * Keeps sending the user's waiting marks: now, after each new mark, when the app or the connection comes
 * back, and every 30 s in the foreground. Returns the function that stops it.
 */
export function startMarkSender(userId: string): () => void {
  const send = () => {
    sendWaitingMarks(userId);
  };

  const unsubscribe = subscribe((change) => {
    if (change.type === 'set' && change.userId === userId) {
      send();
    }
  });
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      send();
    }
  });
  const retry = setInterval(() => {
    if (AppState.currentState === 'active') {
      send();
    }
  }, RETRY_INTERVAL_MS);
  if (Platform.OS === 'web') {
    window.addEventListener('online', send);
  }
  send();

  return () => {
    unsubscribe();
    appState.remove();
    clearInterval(retry);
    if (Platform.OS === 'web') {
      window.removeEventListener('online', send);
    }
  };
}
