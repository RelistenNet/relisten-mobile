import type { RelistenApiResponse } from '@/relisten/api/client';

/**
 * The response with its data replaced. A spread would drop `superseded`, which
 * the client defines as a live getter, and let a stale reply overwrite a newer one.
 */
export function withResponseData<T, U>(
  response: RelistenApiResponse<T>,
  data: U
): RelistenApiResponse<U> {
  const replaced: RelistenApiResponse<U> = { ...response, data };
  Object.defineProperty(replaced, 'superseded', { get: () => response.superseded });
  return replaced;
}
