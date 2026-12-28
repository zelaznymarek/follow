import type { PostgrestSingleResponse } from '@supabase/supabase-js';

type ExpectedRefusal = 'duplicate' | 'inUse';

/**
 * What a data-module call reports to a screen. `Extra` adds a refusal the user can cause: `duplicate`
 * for calls made with `runUnique` (e.g. a zone name that already exists), `inUse` for calls made with
 * `runInUse` (e.g. deleting a zone that products use).
 */
export type RequestResult<T, Extra extends ExpectedRefusal = never> =
  | { ok: true; data: T }
  | { ok: false; reason: 'offline' | 'error' | Extra };

/**
 * How long a request may take before the screens show the offline message. With an expired access
 * token supabase-js first awaits an auth refresh that retries for ~25 s offline before the request is
 * even sent; this deadline bounds that wait. For writes it means "we don't know whether it landed",
 * which still shows the offline message — the user can retry.
 */
export const LOAD_TIMEOUT_MS = 5000;

const OFFLINE = { ok: false, reason: 'offline' } as const;
const ERROR = { ok: false, reason: 'error' } as const;

/** Postgres `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

/** Postgres `foreign_key_violation`. */
const FOREIGN_KEY_VIOLATION = '23503';

/**
 * Makes one request. `signal` is aborted at the deadline; a write that must not land after it was
 * reported as offline passes the signal on.
 */
export type Query<T> = (signal: AbortSignal) => PromiseLike<PostgrestSingleResponse<T>>;

export function timeout(ms: number): { promise: Promise<'timeout'>; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms);
  });
  return { promise, cancel: () => clearTimeout(timer) };
}

async function execute<T, U, Extra extends ExpectedRefusal>(
  tag: string,
  action: string,
  query: Query<T>,
  map: (data: T) => U,
  expected: { code: string; reason: Extra } | null
): Promise<RequestResult<U, Extra>> {
  const limit = timeout(LOAD_TIMEOUT_MS);
  const controller = new AbortController();
  try {
    const response = await Promise.race([query(controller.signal), limit.promise]);
    if (response === 'timeout') {
      controller.abort();
      return OFFLINE;
    }
    if (response.status === 0) {
      return OFFLINE;
    }
    if (response.error) {
      if (expected !== null && response.error.code === expected.code) {
        return { ok: false, reason: expected.reason };
      }
      console.warn(`[${tag}] ${action} failed`, response.error);
      return ERROR;
    }
    return { ok: true, data: map(response.data) };
  } catch (error) {
    console.warn(`[${tag}] ${action} failed`, error);
    return ERROR;
  } finally {
    limit.cancel();
  }
}

/**
 * Runs one query and turns its response into a result the screens can show. postgrest-js reports a
 * failed `fetch` as `status: 0` instead of throwing, so that (or the deadline) is the offline signal;
 * any error, or anything thrown — including by `map` — is a bug, logged under `[tag]` and reported as
 * an error.
 */
export function run<T, U>(
  tag: string,
  action: string,
  query: Query<T>,
  map: (data: T) => U
): Promise<RequestResult<U>> {
  return execute<T, U, never>(tag, action, query, map, null);
}

/**
 * `run` for a write the user can repeat into a unique constraint: a unique violation (23505) is the
 * expected `duplicate` outcome and is not logged.
 */
export function runUnique<T, U>(
  tag: string,
  action: string,
  query: Query<T>,
  map: (data: T) => U
): Promise<RequestResult<U, 'duplicate'>> {
  return execute(tag, action, query, map, { code: UNIQUE_VIOLATION, reason: 'duplicate' });
}

/**
 * `run` for deleting a row that others may still reference: a foreign-key violation (23503) is the
 * expected `inUse` outcome and is not logged.
 */
export function runInUse<T, U>(
  tag: string,
  action: string,
  query: Query<T>,
  map: (data: T) => U
): Promise<RequestResult<U, 'inUse'>> {
  return execute(tag, action, query, map, { code: FOREIGN_KEY_VIOLATION, reason: 'inUse' });
}
