import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import maskCatalogClientKey from '../../../tooling/catalog_client_key.cjs';
import {
  CatalogFetch,
  CatalogNetworkError,
  CatalogParseError,
  CatalogProtocolError,
  CatalogTransport,
} from './transport';

function response(body: string | null, init: ResponseInit) {
  return new Response(body, init);
}

const clientKey = 'api_key_01' + 'a'.repeat(24);
const keyHeader = 'X-Relisten-Client-Key';
const apiBase = 'https://api.relisten.net/api';

describe('production catalog client key', () => {
  beforeEach(() => {
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_CLIENT_KEY_BYTES', maskCatalogClientKey(clientKey));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it.each([undefined, '', 'api_key_short', clientKey.toUpperCase(), clientKey + 'x'])(
    'rejects missing or malformed release input (%s)',
    (value) => {
      expect(() => maskCatalogClientKey(value)).toThrow('RELISTEN_MOBILE_CLIENT_KEY');
    }
  );

  it('sends the key on ordinary GETs and every forced refresh attempt', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn<CatalogFetch>()
      .mockResolvedValueOnce(response('[]', { status: 200 }))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(response(null, { status: 503 }))
      .mockResolvedValueOnce(response(null, { status: 429, headers: { 'Retry-After': '1' } }))
      .mockResolvedValueOnce(response('[]', { status: 200 }));
    const transport = new CatalogTransport({ apiBase, fetch });
    await transport.getJson('/artists');
    const refresh = transport.getJson('/artists', true);
    await vi.runAllTimersAsync();
    await refresh;

    expect(fetch).toHaveBeenCalledTimes(5);
    fetch.mock.calls.forEach(([url, init], index) => {
      expect(url).toBe(apiBase + '/v4/artists');
      const headers = new Headers(init?.headers);
      expect(headers.get(keyHeader)).toBe(clientKey);
      expect(headers.get('Accept')).toBe('application/json');
      expect(headers.get('Cache-Control')).toBe(index === 0 ? null : 'max-age=0');
      expect(init?.redirect).toBe('manual');
    });
  });

  it.each(['/catalog/resolve', '/live/play', '/artists/artist_id/shows/search'])(
    'keeps the POST body, cancellation and headers for %s',
    async (path) => {
      const fetch = vi.fn<CatalogFetch>(async () => response('{}', { status: 200 }));
      const { signal } = new AbortController();
      const body = { tracks: ['track_id'] };
      await new CatalogTransport({ apiBase, fetch }).requestJson(path, body, signal);
      const [url, init] = fetch.mock.calls[0]!;
      expect(url).toBe(apiBase + '/v4' + path);
      expect(init?.method).toBe('POST');
      expect(init?.signal).toBe(signal);
      expect(init?.body).toBe(JSON.stringify(body));
      const headers = new Headers(init?.headers);
      expect(headers.get(keyHeader)).toBe(clientKey);
      expect(headers.get('Content-Type')).toBe('application/json');
      expect(headers.get('Accept')).toBe('application/json');
      expect(init?.redirect).toBe('manual');
    }
  );

  it.each([undefined, {}])(
    'returns a catalog 401 without recovery or replay (%j)',
    async (body) => {
      const fetch = vi.fn<CatalogFetch>(async () => response('unauthorized', { status: 401 }));
      const transport = new CatalogTransport({ apiBase, fetch });
      await expect(transport.requestJson('/artists', body)).rejects.toMatchObject({
        name: 'CatalogHttpError',
        status: 401,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(new Headers(fetch.mock.calls[0]![1]?.headers).get(keyHeader)).toBe(clientKey);
    }
  );

  it.each([
    ['http://localhost:3823/api', '/artists'],
    ['http://api.relisten.net/api', '/artists'],
    ['https://accounts.relisten.net/api', '/artists'],
    ['https://api.relisten.net.example.org/api', '/artists'],
    ['https://api.relisten.net@other.test/api', '/artists'],
    ['https://api.relisten.net:444/api', '/artists'],
    ['https://api.relisten.net/other', '/artists'],
    [apiBase, '/%2e%2e/accounts'],
  ])('omits the key outside production v4 at %s%s', async (base, path) => {
    const fetch = vi.fn<CatalogFetch>(async () => response('{}', { status: 200 }));
    const transport = new CatalogTransport({ apiBase: base, fetch });
    await transport.getJson(path);
    await transport.requestJson(path, {});
    for (const [, init] of fetch.mock.calls) {
      expect(new Headers(init?.headers).has(keyHeader)).toBe(false);
    }
  });

  it('allows development without release credentials', async () => {
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_CLIENT_KEY_BYTES', undefined);
    const fetch = vi.fn<CatalogFetch>(async () => response('[]', { status: 200 }));
    await new CatalogTransport({ apiBase, fetch }).getJson('/artists');
    expect(new Headers(fetch.mock.calls[0]![1]?.headers).has(keyHeader)).toBe(false);
  });
});

describe('CatalogTransport', () => {
  it('parses a direct response without changing Unicode text', async () => {
    const transport = new CatalogTransport({
      apiBase: 'https://catalog.test/api',
      fetch: async () =>
        response('{"name":"Beyoncé"}', {
          status: 200,
          headers: { ETag: 'W/"artist"' },
        }),
    });

    await expect(transport.getJson<{ name: string }>('/artists/artist_id')).resolves.toEqual({
      name: 'Beyoncé',
    });
  });

  it('does not send If-None-Match without an applied validator', async () => {
    const fetch = vi.fn<CatalogFetch>(async () =>
      response('[]', { status: 200, headers: { ETag: 'W/"empty"' } })
    );
    const transport = new CatalogTransport({ apiBase: 'https://catalog.test/api', fetch });

    await transport.getJson('/artists');

    const request = fetch.mock.calls[0]![1];
    expect(new Headers(request!.headers).has('If-None-Match')).toBe(false);
  });

  it.each(['getJson', 'requestJson'] as const)(
    '%s returns typed HTTP, network, and parse failures',
    async (method) => {
      const http = new CatalogTransport({
        apiBase: 'https://catalog.test/api',
        fetch: async () => response('{"code":"unavailable"}', { status: 503 }),
      });
      await expect(http[method]('/artists')).rejects.toMatchObject({
        name: 'CatalogHttpError',
        status: 503,
        responseBody: '{"code":"unavailable"}',
      });

      const network = new CatalogTransport({
        apiBase: 'https://catalog.test/api',
        fetch: async () => {
          throw new TypeError('offline');
        },
      });
      await expect(network[method]('/artists')).rejects.toBeInstanceOf(CatalogNetworkError);

      const parse = new CatalogTransport({
        apiBase: 'https://catalog.test/api',
        fetch: async () => response('not json', { status: 200, headers: { ETag: 'W/"bad"' } }),
      });
      await expect(parse[method]('/artists')).rejects.toBeInstanceOf(CatalogParseError);

      const missingEtag = new CatalogTransport({
        apiBase: 'https://catalog.test/api',
        fetch: async () => response('[]', { status: 200 }),
      });
      await expect(missingEtag[method]('/artists')).resolves.toEqual([]);
    }
  );

  it('rejects paths that could escape the configured catalog origin', async () => {
    const transport = new CatalogTransport({
      apiBase: 'https://catalog.test/api',
      fetch: vi.fn(),
    });

    await expect(transport.getJson('https://other.test/artists')).rejects.toBeInstanceOf(
      CatalogProtocolError
    );
    await expect(transport.getJson('//other.test/artists')).rejects.toBeInstanceOf(
      CatalogProtocolError
    );
  });
  it('bounds network retries and leaves permanent failures and POSTs single-attempt', async () => {
    const fetch = vi.fn<CatalogFetch>(async () => {
      throw new TypeError('connection reset');
    });
    const transport = new CatalogTransport({ apiBase: 'https://catalog.test/api', fetch });
    await expect(transport.getJson('/artists')).rejects.toBeInstanceOf(CatalogNetworkError);
    expect(fetch).toHaveBeenCalledTimes(4);
    fetch.mockClear();
    fetch.mockImplementation(async () => response('missing', { status: 404 }));
    await expect(transport.getJson('/artists')).rejects.toMatchObject({ status: 404 });
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockClear();
    fetch.mockImplementation(async () => response('unavailable', { status: 503 }));
    await expect(transport.requestJson('/live/play', {})).rejects.toMatchObject({ status: 503 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('honors Retry-After before retrying a throttled GET', async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi
        .fn<CatalogFetch>()
        .mockResolvedValueOnce(
          response('throttled', { status: 429, headers: { 'Retry-After': '1' } })
        )
        .mockResolvedValueOnce(response('[]', { status: 200, headers: { ETag: '"ok"' } }));
      const pending = new CatalogTransport({ apiBase: 'https://catalog.test/api', fetch }).getJson(
        '/artists'
      );
      await vi.advanceTimersByTimeAsync(999);
      expect(fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toEqual([]);
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
