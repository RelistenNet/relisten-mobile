import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogApiBase } from './catalog_config';

describe('catalog configuration', () => {
  beforeEach(() => {
    vi.stubGlobal('__DEV__', true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('uses production in development unless local services are chosen', () => {
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_CATALOG_ORIGIN', '');
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_SERVICES', '');
    expect(catalogApiBase()).toBe('https://api.relisten.net/api');

    vi.stubEnv('EXPO_PUBLIC_RELISTEN_SERVICES', 'local');
    expect(catalogApiBase()).toBe('http://localhost:3823/api');
  });

  it('ignores the local switch in a release build', () => {
    vi.stubGlobal('__DEV__', false);
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_CATALOG_ORIGIN', '');
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_SERVICES', 'local');
    expect(catalogApiBase()).toBe('https://api.relisten.net/api');
  });

  it('keeps the configured origin pathless and appends only api', () => {
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_CATALOG_ORIGIN', 'http://127.0.0.1:43823/');
    expect(catalogApiBase()).toBe('http://127.0.0.1:43823/api');

    vi.stubEnv('EXPO_PUBLIC_RELISTEN_CATALOG_ORIGIN', 'http://127.0.0.1:43823/api');
    expect(() => catalogApiBase()).toThrow('must not contain a path');
  });
});
