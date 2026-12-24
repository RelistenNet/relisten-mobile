import { useEffect, useState } from 'react';
import { matchingIds, type MatchedFile } from './files';
import type { useResults } from './use_results';

export function useFinderSelection(results: ReturnType<typeof useResults>, online: boolean) {
  const { rows, cursor, loading, error, load, stop } = results;
  const [checked, setChecked] = useState<Set<string>>();
  const [collecting, setCollecting] = useState(false);

  // Retry and reconnect continue the same request. Keep the previous selection
  // until the last page arrives so Stop never leaves a partial bulk selection.
  useEffect(() => {
    if (!collecting || !online || loading || error) return;
    if (cursor) load();
    else {
      setChecked(matchingIds(rows));
      setCollecting(false);
    }
  }, [collecting, online, loading, error, cursor, load, rows]);

  function stopCollecting() {
    if (collecting) stop();
    setCollecting(false);
  }

  function cancel() {
    stopCollecting();
    setChecked(undefined);
  }

  function toggle(files: MatchedFile[]) {
    if (!checked || collecting) return;
    const next = new Set(checked);
    const remove = files.every((file) => next.has(file.track.id));
    for (const { track } of files) {
      if (remove) next.delete(track.id);
      else next.add(track.id);
    }
    setChecked(next);
  }

  return {
    selection: checked && !error?.restart ? { checked, toggle } : undefined,
    start: () => setChecked(matchingIds(rows)),
    setChecked,
    cancel,
    collecting,
    selectAll: () => setCollecting(true),
    stopCollecting,
  };
}
