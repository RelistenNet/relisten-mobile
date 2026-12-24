import { expect, it, vi } from 'vitest';
import { nextPage } from './pages';
import type { FinderPage } from '@/relisten/api/catalog/show_finder';
import fixture from './fixtures/response.json';

const page = fixture as FinderPage;
it('ignores a superseded response before the catalog write', async () => {
  const apply = vi.fn(() => []);
  let current = true;
  const pending = nextPage(
    new Set(),
    undefined,
    async () => page,
    () => current,
    apply
  );
  current = false;
  expect(await pending).toBeUndefined();
  expect(apply).not.toHaveBeenCalled();
});
it('skips moved shows even on a duplicate-only page and retries failed writes', async () => {
  const seen = new Set([page.items[0].show.id]);
  const moved = { ...page, next_cursor: 'next' };
  const fresh = { ...page.items[0], show: { ...page.items[0].show, id: 'show_other' as const } };
  const load = (fail: boolean) =>
    nextPage(
      seen,
      'start',
      async (cursor) => (cursor === 'start' ? moved : { ...page, items: [fresh] }),
      () => true,
      (items) => {
        if (fail) throw new Error('storage unavailable');
        return items;
      }
    );
  await expect(load(true)).rejects.toThrow('storage unavailable');
  expect((await load(false))?.rows).toEqual([fresh]);
});
