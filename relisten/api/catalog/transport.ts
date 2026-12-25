import { catalogApiBase, PRODUCTION_CATALOG_ORIGIN } from '@/relisten/api/catalog_config';

export class CatalogHttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
    readonly responseBody: string,
    readonly retryAfterMs?: number
  ) {
    super(
      status === 401
        ? 'Relisten catalog rejected the app configuration (HTTP 401)'
        : `Relisten catalog request failed with HTTP ${status}`
    );
    this.name = 'CatalogHttpError';
  }
}

export class CatalogNetworkError extends Error {
  constructor(
    readonly url: string,
    options?: ErrorOptions
  ) {
    super('Relisten catalog request failed before receiving a response', options);
    this.name = 'CatalogNetworkError';
  }
}

export class CatalogParseError extends Error {
  constructor(
    readonly url: string,
    options?: ErrorOptions
  ) {
    super('Relisten catalog returned invalid JSON', options);
    this.name = 'CatalogParseError';
  }
}

export class CatalogProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CatalogProtocolError';
  }
}

function retryDelay(response: Response) {
  const header = response.headers.get('Retry-After');
  if (!header) return;
  const ms = Number.isFinite(Number(header))
    ? Number(header) * 1000
    : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

export type CatalogFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface CatalogTransportOptions {
  apiBase?: string;
  fetch?: CatalogFetch;
}

export class CatalogTransport {
  private readonly apiBase: string;

  private readonly fetch: CatalogFetch;

  constructor(options: CatalogTransportOptions = {}) {
    this.apiBase = (options.apiBase ?? catalogApiBase()).replace(/\/$/, '');
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private prepareRequest(path: string) {
    if (!path.startsWith('/') || path.startsWith('//')) {
      throw new CatalogProtocolError('Catalog paths must be origin-relative');
    }
    const url = `${this.apiBase}/v4${path}`;
    const headers = new Headers({ Accept: 'application/json' });
    const encoded = process.env.EXPO_PUBLIC_RELISTEN_CLIENT_KEY_BYTES;
    // Normalize dot segments before checking the full origin and path boundary.
    if (encoded && new URL(url).href.startsWith(`${PRODUCTION_CATALOG_ORIGIN}/api/v4/`)) {
      const [mask, bytes]: [number[], number[]] = JSON.parse(encoded);
      const key = String.fromCharCode(...bytes.map((byte, i) => byte ^ mask[i]));
      headers.set('X-Relisten-Client-Key', key);
      // Fetch can forward custom headers to a redirect outside the catalog.
      return { url, headers, redirect: 'manual' as const };
    }
    return { url, headers };
  }

  /** GETs share decoding and retries; POST commands are sent once. */
  async requestJson<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
    if (body === undefined) return this.getJson<T>(path);
    const { url, headers, redirect } = this.prepareRequest(path);
    headers.set('Content-Type', 'application/json');
    const response = await this.fetch(url, {
      method: 'POST',
      signal,
      headers,
      redirect,
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new CatalogHttpError(url, response.status, await response.text(), retryDelay(response));
    }
    return response.json() as Promise<T>;
  }

  /** Retry transient GET failures only; commands must not be duplicated. */
  private async fetchGet(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt += 1) {
      let delay = 100 * 2 ** attempt;
      try {
        const response = await this.fetch(url, init);
        const transient =
          response.status === 408 || response.status === 429 || response.status >= 500;
        if (!transient || attempt === 3) return response;
        const ms = retryDelay(response);
        if (ms !== undefined) {
          // Leave longer server-directed waits to a later refresh, rather than retry early.
          if (ms > 30_000) return response;
          delay = Math.max(delay, ms);
        }
        // Release failed bodies before the next attempt, especially for large responses.
        await response.body?.cancel();
      } catch (error) {
        if (attempt === 3) throw new CatalogNetworkError(url, { cause: error });
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  async getJson<T>(path: string, force = false): Promise<T> {
    const { url, headers, redirect } = this.prepareRequest(path);
    // On iOS no-cache returned fresh data but left the old response in URLCache.
    // Revalidate the same URL so reopening the screen also gets the new body.
    if (force) headers.set('Cache-Control', 'max-age=0');
    const response = await this.fetchGet(url, { headers, redirect, method: 'GET' });

    if (!response.ok) {
      let responseBody = '';
      try {
        responseBody = await response.text();
      } catch {
        // The status and URL still identify the failed request when its body cannot be read.
      }
      throw new CatalogHttpError(url, response.status, responseBody);
    }

    const responseBody = await response.text();
    let data: T;
    try {
      data = JSON.parse(responseBody) as T;
    } catch (error) {
      throw new CatalogParseError(url, { cause: error });
    }

    return data;
  }
}
