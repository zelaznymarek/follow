import type { PostgrestSingleResponse } from '@supabase/supabase-js';

import { LOAD_TIMEOUT_MS, run, runInUse, runUnique } from '@/lib/request';

type Response = PostgrestSingleResponse<unknown>;

function answer(response: unknown): () => PromiseLike<Response> {
  return () => Promise.resolve(response as Response);
}

const OFFLINE_RESPONSE = {
  data: null,
  error: { message: 'TypeError: Network request failed', details: '', hint: '', code: '' },
  status: 0,
};

let warn: jest.SpyInstance;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe('run', () => {
  test('maps the data of a successful response', async () => {
    const result = await run(
      'tag',
      'load',
      answer({ data: [1, 2], error: null, status: 200 }),
      (data) => (data as number[]).map((n) => n * 10)
    );

    expect(result).toEqual({ ok: true, data: [10, 20] });
    expect(warn).not.toHaveBeenCalled();
  });

  test('a status 0 response is offline', async () => {
    expect(await run('tag', 'load', answer(OFFLINE_RESPONSE), () => null)).toEqual({
      ok: false,
      reason: 'offline',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  test('an error response is an error and is logged with the tag and action', async () => {
    const error = { message: 'permission denied for table stores', code: '42501' };

    const result = await run('tag', 'load', answer({ data: null, error, status: 403 }), () => null);

    expect(result).toEqual({ ok: false, reason: 'error' });
    expect(warn).toHaveBeenCalledWith('[tag] load failed', error);
  });

  test('a thrown error is logged and reported as error', async () => {
    const result = await run(
      'tag',
      'load',
      () => {
        throw new TypeError('boom');
      },
      () => null
    );

    expect(result).toEqual({ ok: false, reason: 'error' });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('an error thrown by map is reported as error', async () => {
    const result = await run(
      'tag',
      'load',
      answer({ data: null, error: null, status: 200 }),
      () => {
        throw new Error('bad row');
      }
    );

    expect(result).toEqual({ ok: false, reason: 'error' });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('a unique violation (23505) is a logged error, because run callers cannot cause one', async () => {
    const error = {
      message: 'duplicate key value violates unique constraint "zones_store_id_position_key"',
      code: '23505',
    };

    const result = await run('tag', 'move', answer({ data: null, error, status: 409 }), () => null);

    expect(result).toEqual({ ok: false, reason: 'error' });
    expect(warn).toHaveBeenCalledWith('[tag] move failed', error);
  });

  describe('runUnique', () => {
    test('a unique violation (23505) is duplicate and is not logged', async () => {
      const error = {
        message: 'duplicate key value violates unique constraint "zones_store_id_name_key"',
        code: '23505',
      };

      const result = await runUnique(
        'tag',
        'add',
        answer({ data: null, error, status: 409 }),
        () => null
      );

      expect(result).toEqual({ ok: false, reason: 'duplicate' });
      expect(warn).not.toHaveBeenCalled();
    });

    test('any other error is still a logged error', async () => {
      const error = { message: 'permission denied for table zones', code: '42501' };

      const result = await runUnique(
        'tag',
        'add',
        answer({ data: null, error, status: 403 }),
        () => null
      );

      expect(result).toEqual({ ok: false, reason: 'error' });
      expect(warn).toHaveBeenCalledWith('[tag] add failed', error);
    });

    test('maps the data of a successful response', async () => {
      expect(
        await runUnique('tag', 'add', answer({ data: 2, error: null, status: 201 }), (n) => n)
      ).toEqual({ ok: true, data: 2 });
    });
  });

  describe('runInUse', () => {
    const IN_USE_ERROR = {
      message: 'update or delete on table "zones" violates foreign key constraint',
      code: '23503',
    };

    test('a foreign-key violation (23503) is inUse and is not logged', async () => {
      const result = await runInUse(
        'tag',
        'delete',
        answer({ data: null, error: IN_USE_ERROR, status: 409 }),
        () => null
      );

      expect(result).toEqual({ ok: false, reason: 'inUse' });
      expect(warn).not.toHaveBeenCalled();
    });

    test('a unique violation (23505) is still a logged error', async () => {
      const error = { message: 'duplicate key value', code: '23505' };

      const result = await runInUse(
        'tag',
        'delete',
        answer({ data: null, error, status: 409 }),
        () => null
      );

      expect(result).toEqual({ ok: false, reason: 'error' });
      expect(warn).toHaveBeenCalledWith('[tag] delete failed', error);
    });

    test.each([
      ['run', run],
      ['runUnique', runUnique],
    ])('%s reports a foreign-key violation as a logged error', async (_name, runner) => {
      const result = await runner(
        'tag',
        'save',
        answer({ data: null, error: IN_USE_ERROR, status: 409 }),
        () => null
      );

      expect(result).toEqual({ ok: false, reason: 'error' });
      expect(warn).toHaveBeenCalledWith('[tag] save failed', IN_USE_ERROR);
    });
  });

  describe('when the server does not answer in time', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    test('resolves offline after the load timeout', async () => {
      const pending = run(
        'tag',
        'load',
        () => new Promise<Response>(() => {}),
        () => null
      );

      jest.advanceTimersByTime(LOAD_TIMEOUT_MS);

      expect(await pending).toEqual({ ok: false, reason: 'offline' });
      expect(warn).not.toHaveBeenCalled();
    });

    test('aborts the request at the deadline, not before', async () => {
      let signal: AbortSignal | undefined;
      const pending = run(
        'tag',
        'save',
        (requestSignal) => {
          signal = requestSignal;
          return new Promise<Response>(() => {});
        },
        () => null
      );

      await jest.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS - 1);
      expect(signal?.aborted).toBe(false);

      await jest.advanceTimersByTimeAsync(1);
      await pending;
      expect(signal?.aborted).toBe(true);
    });

    test('an answered request is not aborted later', async () => {
      let signal: AbortSignal | undefined;
      await run(
        'tag',
        'save',
        (requestSignal) => {
          signal = requestSignal;
          return answer({ data: null, error: null, status: 200 })();
        },
        () => null
      );

      await jest.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);

      expect(signal?.aborted).toBe(false);
    });
  });
});
