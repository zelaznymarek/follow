import { createSupabaseFetch } from '@/lib/supabase-fetch';

const URL_WITH_QUERY = 'http://supabase.test/rest/v1/stores?name=eq.secret-name';
const PUBLIC_KEY = 'public-key';

type RequestCase = [name: string, input: string | Request, init: RequestInit | undefined];

let fetchMock: jest.SpyInstance;
let warn: jest.SpyInstance;

/** The wrapper as the clients create it; by default nobody is signed in on this device. */
function createFetch(hasStoredSession = false) {
  return createSupabaseFetch(PUBLIC_KEY, () => hasStoredSession);
}

beforeEach(() => {
  fetchMock = jest.spyOn(globalThis, 'fetch');
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

test.each([
  [502, 'bad gateway'],
  [503, '{"message":"unavailable"}'],
  [504, ''],
  [520, ''],
  [530, ''],
  [540, '{"message":"paused"}'],
  [544, '{"message":"timeout"}'],
  [404, ''],
])('a %i with body "%s" rejects like a missing network and is logged', async (status, body) => {
  fetchMock.mockResolvedValue(new Response(body, { status }));

  await expect(
    createFetch()(URL_WITH_QUERY, { headers: { apikey: 'secret-key' } })
  ).rejects.toBeInstanceOf(TypeError);

  expect(warn).toHaveBeenCalledTimes(1);
  const logged = warn.mock.calls[0].map(String).join(' ');
  expect(logged).toContain('[supabase-fetch]');
  expect(logged).toContain(String(status));
  expect(logged).toContain('/rest/v1/stores');
  expect(logged).not.toContain('secret');
  if (body !== '') {
    expect(logged).not.toContain(body);
  }
});

test.each([
  [200, '[{"id":"store-1"}]'],
  [200, '<html>Wi-Fi login</html>'],
  [204, null],
  [400, '{"message":"bad request"}'],
  [401, '{"message":"no token"}'],
  [404, '{"code":"PGRST205"}'],
  [409, '{"code":"23505"}'],
  [500, '{"code":"XX000"}'],
  [501, '{"message":"not implemented"}'],
  [519, ''],
  [531, ''],
])('a %i with body %j is returned unchanged and readable', async (status, body) => {
  const response = new Response(body, { status });
  fetchMock.mockResolvedValue(response);

  const result = await createFetch()(URL_WITH_QUERY);

  expect(result).toBe(response);
  expect(await result.text()).toBe(body ?? '');
  expect(warn).not.toHaveBeenCalled();
});

test('a rejected fetch passes through unchanged', async () => {
  const failure = new TypeError('Network request failed');
  fetchMock.mockRejectedValue(failure);

  await expect(createFetch()(URL_WITH_QUERY)).rejects.toBe(failure);
  expect(warn).not.toHaveBeenCalled();
});

test('the request reaches fetch unchanged, abort signal included', async () => {
  fetchMock.mockResolvedValue(new Response('[]'));
  const init = { method: 'POST', body: '{}', signal: new AbortController().signal };

  await createFetch()(URL_WITH_QUERY, init);

  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [input, passedInit] = fetchMock.mock.calls[0];
  expect(input).toBe(URL_WITH_QUERY);
  expect(passedInit).toBe(init);
  expect(passedInit.signal).toBe(init.signal);
});

describe('a request without the user while a session is stored', () => {
  const withoutUser: RequestCase[] = [
    [
      'the public key in a Headers object',
      URL_WITH_QUERY,
      { headers: new Headers({ Authorization: `Bearer ${PUBLIC_KEY}` }) },
    ],
    [
      'the public key in a plain object',
      URL_WITH_QUERY,
      { headers: { authorization: `Bearer ${PUBLIC_KEY}` } },
    ],
    [
      'the public key in an array',
      URL_WITH_QUERY,
      { headers: [['Authorization', `Bearer ${PUBLIC_KEY}`]] },
    ],
    [
      'the public key on a Request',
      new Request(URL_WITH_QUERY, { headers: { Authorization: `Bearer ${PUBLIC_KEY}` } }),
      undefined,
    ],
    ['no Authorization', URL_WITH_QUERY, { headers: { apikey: PUBLIC_KEY } }],
    ['no headers', URL_WITH_QUERY, undefined],
  ];

  test.each(withoutUser)('is not sent, with %s', async (_case, input, init) => {
    fetchMock.mockResolvedValue(new Response('[]'));

    await expect(createFetch(true)(input, init)).rejects.toBeInstanceOf(TypeError);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each(withoutUser)('is sent if no session is stored, with %s', async (_case, input, init) => {
    const response = new Response('[]');
    fetchMock.mockResolvedValue(response);

    expect(await createFetch(false)(input, init)).toBe(response);
  });
});

test.each<RequestCase>([
  [
    "a data request with the user's token",
    URL_WITH_QUERY,
    { headers: { apikey: PUBLIC_KEY, Authorization: 'Bearer user-token' } },
  ],
  [
    "a data request with the user's token on a Request",
    new Request(URL_WITH_QUERY, { headers: { Authorization: 'Bearer user-token' } }),
    undefined,
  ],
  [
    'an auth request with the public key',
    'http://supabase.test/auth/v1/token?grant_type=refresh_token',
    { headers: { apikey: PUBLIC_KEY, Authorization: `Bearer ${PUBLIC_KEY}` } },
  ],
])('%s is sent while a session is stored', async (_case, input, init) => {
  const response = new Response('{}');
  fetchMock.mockResolvedValue(response);

  expect(await createFetch(true)(input, init)).toBe(response);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
