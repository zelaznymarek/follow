import { LOAD_TIMEOUT_MS, type RequestResult, timeout } from '@/lib/request';
import { getSupabase } from '@/lib/supabase';

/** Whether requests are now made as this user. Without a session supabase-js sends them anonymously. */
export async function hasSession(userId: string): Promise<boolean> {
  const limit = timeout(LOAD_TIMEOUT_MS);
  try {
    // An expired access token is refreshed first, which offline can take ~25 s.
    const result = await Promise.race([getSupabase().auth.getSession(), limit.promise]);
    return result !== 'timeout' && result.data.session?.user.id === userId;
  } catch (error) {
    console.warn('[session-check] reading the session failed', error);
    return false;
  } finally {
    limit.cancel();
  }
}

/**
 * Checks after a successful answer that it was given to this user. Under another account's session the
 * user's own lists look empty or gone, so such an answer is reported as an error: it must not replace or
 * remove what is saved on the device. Without a user id nothing is saved, and the answer is passed on.
 */
export async function confirmSession<T>(
  userId: string | null,
  result: RequestResult<T>
): Promise<RequestResult<T>> {
  if (!result.ok || userId === null || (await hasSession(userId))) {
    return result;
  }
  return { ok: false, reason: 'error' };
}
