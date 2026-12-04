import { describe, expect, it, vi } from 'vitest';

vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() }) },
}));

import type { RelistenApiResponse } from '@/relisten/api/client';
import { withResponseData } from '@/relisten/api/response_data';

describe('withResponseData', () => {
  it('still reports a request superseded after its data was replaced', () => {
    let superseded = false;
    const response = { data: [1, 2] } as RelistenApiResponse<number[]>;
    Object.defineProperty(response, 'superseded', { get: () => superseded });

    const filtered = withResponseData(response, [1]);
    superseded = true;

    expect(filtered.data).toEqual([1]);
    expect(filtered.superseded).toBe(true);
  });
});
