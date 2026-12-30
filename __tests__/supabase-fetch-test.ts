import { createSupabaseFetch } from '@/lib/supabase-fetch';

const URL_WITH_QUERY = 'http://supabase.test/rest/v1/stores?name=eq.secret-name';

let fetchMock: jest.SpyInstance;
let warn: jest.SpyInstance;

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
    createSupabaseFetch()(URL_WITH_QUERY, { headers: { apikey: 'secret-key' } })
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

  const result = await createSupabaseFetch()(URL_WITH_QUERY);

  expect(result).toBe(response);
  expect(await result.text()).toBe(body ?? '');
  expect(warn).not.toHaveBeenCalled();
});

test('a rejected fetch passes through unchanged', async () => {
  const failure = new TypeError('Network request failed');
  fetchMock.mockRejectedValue(failure);

  await expect(createSupabaseFetch()(URL_WITH_QUERY)).rejects.toBe(failure);
  expect(warn).not.toHaveBeenCalled();
});

test('the request reaches fetch unchanged, abort signal included', async () => {
  fetchMock.mockResolvedValue(new Response('[]'));
  const init = { method: 'POST', body: '{}', signal: new AbortController().signal };

  await createSupabaseFetch()(URL_WITH_QUERY, init);

  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [input, passedInit] = fetchMock.mock.calls[0];
  expect(input).toBe(URL_WITH_QUERY);
  expect(passedInit).toBe(init);
  expect(passedInit.signal).toBe(init.signal);
});
