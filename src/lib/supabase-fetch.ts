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
 * The `fetch` of both Supabase clients. When the answer means that the backend is unreachable, it
 * rejects with a `TypeError`, as a missing network does: auth-js then keeps the stored session and
 * `run` reports `offline`. The status is logged here, because `offline` results are not.
 */
export function createSupabaseFetch(): typeof fetch {
  return async (input, init) => {
    const response = await globalThis.fetch(input, init);
    if (isUnreachableStatus(response.status) || (await isEmptyNotFound(response))) {
      console.warn(`[supabase-fetch] backend unreachable: ${response.status} ${pathOf(input)}`);
      throw new TypeError(`Backend unreachable (HTTP ${response.status})`);
    }
    return response;
  };
}
