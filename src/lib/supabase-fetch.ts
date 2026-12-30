/**
 * Answers that mean the backend is unreachable: gateway errors, Cloudflare's 520–530, and Supabase's
 * 540 (project paused) and 544 (gateway timeout). A plain 500 is not one: it can be a bug in a
 * database function.
 */
function isUnreachableStatus(status: number): boolean {
  return (
    (status >= 502 && status <= 504) ||
    (status >= 520 && status <= 530) ||
    status === 540 ||
    status === 544
  );
}

/** postgrest-js reads a 404 with an empty body as a success without data, i.e. "the row is gone". */
async function isEmptyNotFound(response: Response): Promise<boolean> {
  // Only a clone is read, so that the caller can still read the body.
  return response.status === 404 && (await response.clone().text()) === '';
}

function pathOf(input: RequestInfo | URL): string {
  return new URL(input instanceof Request ? input.url : String(input)).pathname;
}

/**
 * supabase-js sends the public key in place of the user's token when it has no usable session. Headers
 * in `init` replace those of a `Request`, as in `fetch` itself.
 */
function isDataRequestWithoutUser(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  publicKey: string
): boolean {
  if (!pathOf(input).startsWith('/rest/v1/')) {
    return false;
  }
  const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined);
  const authorization = new Headers(headers).get('Authorization');
  return authorization === null || authorization === `Bearer ${publicKey}`;
}

/**
 * The `fetch` of both Supabase clients. When the answer means that the backend is unreachable, it
 * rejects with a `TypeError`, as a missing network does: auth-js then keeps the stored session and
 * `run` reports `offline`. The status is logged here, because `offline` results are not.
 *
 * It rejects in the same way, without sending anything, when a data request would go out without the
 * user although a session is stored. That happens while an expired token cannot be refreshed: auth-js
 * waits 60 s after a failed refresh, and the database would refuse the request, which reads as an error.
 */
export function createSupabaseFetch(
  publicKey: string,
  hasStoredSession: () => boolean
): typeof fetch {
  return async (input, init) => {
    if (isDataRequestWithoutUser(input, init, publicKey) && hasStoredSession()) {
      throw new TypeError('Request not sent: the stored session is waiting to be refreshed');
    }
    const response = await globalThis.fetch(input, init);
    if (isUnreachableStatus(response.status) || (await isEmptyNotFound(response))) {
      console.warn(`[supabase-fetch] backend unreachable: ${response.status} ${pathOf(input)}`);
      throw new TypeError(`Backend unreachable (HTTP ${response.status})`);
    }
    return response;
  };
}
