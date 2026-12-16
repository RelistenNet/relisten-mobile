import { describe, expect, it, vi } from 'vitest';

vi.mock('@/relisten/util/logging', () => ({
  log: { extend: () => ({ info: vi.fn(), warn: vi.fn() }) },
}));

vi.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array) => bytes,
}));

import { formatUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { AccountsApiError } from '@/relisten/accounts/api/accounts_api_client';
import { fetchSonosPlayback, fetchSonosQueue, saveSonosQueue } from './sonos_playback_api';
import { handoffRequest, phoneMayResumeAfter, runSonosHandoff } from './sonos_handoff';

const UUID_A = '7f1d1d55-0000-4000-8000-000000000001';
const UUID_B = '7f1d1d55-0000-4000-8000-000000000002';

const request = {
  request_id: 'req-1',
  group_id: 'group-1',
  occurrences: [
    { occurrence_id: 'q1', track_id: 'track_a' },
    { occurrence_id: 'q2', track_id: 'track_b' },
  ],
  start_index: 1,
  position_millis: 12000,
};

function receipt(status: string, extra: Record<string, unknown> = {}) {
  return {
    request_id: 'req-1',
    status,
    playback_handle: status === 'loaded' ? UUID_A : null,
    ...extra,
  };
}

function api(...results: unknown[]) {
  const client = { request: vi.fn() };
  for (const result of results) {
    if (result instanceof Error) {
      client.request.mockRejectedValueOnce(result);
    } else {
      client.request.mockResolvedValueOnce(result);
    }
  }
  return client;
}

const timing = { wait: vi.fn().mockResolvedValue(undefined), maxPolls: 3, maxRetries: 1 };
const always = () => true;
const uncertain = { kind: 'uncertain', reconnect: false };

describe('handoffRequest', () => {
  it('starts at the playing occurrence when a recording is queued twice', () => {
    const tracks = [
      {
        identifier: 'q1',
        sourceTrack: { uuid: UUID_A },
        playlistContext: { segmentInstanceId: 's', endMs: 30_000 },
      },
      { identifier: 'q2', sourceTrack: { uuid: UUID_B } },
      {
        identifier: 'q3',
        sourceTrack: { uuid: UUID_A },
        playlistContext: { segmentInstanceId: 's', startMs: 60_000, endMs: 180_000 },
      },
    ];

    const result = handoffRequest({
      requestId: 'req-1',
      groupId: 'group-1',
      tracks,
      currentIdentifier: 'q3',
      positionSeconds: 30,
    });

    expect(result?.start_index).toBe(2);
    // Each occurrence keeps its own identifier, even when the recording repeats.
    expect(result?.occurrences.map((entry) => entry.occurrence_id)).toEqual(['q1', 'q2', 'q3']);
    expect(result?.occurrences[0].track_id).toBe(result?.occurrences[2].track_id);
    expect(result?.occurrences[0]).toMatchObject({ end_ms: 30_000 });
    expect(result?.occurrences[2]).toMatchObject({ start_ms: 60_000, end_ms: 180_000 });
    expect(result?.position_millis).toBe(30_000);
  });

  it('sends a playlist occurrence and leaves an ordinary occurrence unattributed', () => {
    const playlistId = formatUuidTypedId('playlist', '018f28a4-0000-7000-8000-000000000001');
    const entryId = formatUuidTypedId('playlist_entry', '018f28a4-0000-7000-8000-000000000002');
    const result = handoffRequest({
      requestId: 'req-1',
      groupId: 'group-1',
      currentIdentifier: 'q1',
      positionSeconds: 0,
      tracks: [
        {
          identifier: 'q1',
          sourceTrack: { uuid: UUID_A },
          playlistContext: { playlistId, entryId, segmentInstanceId: 'segment' },
        },
        { identifier: 'q2', sourceTrack: { uuid: UUID_A } },
      ],
    });
    expect(result?.occurrences[0]).toMatchObject({
      playlist_id: playlistId,
      playlist_entry_id: entryId,
    });
    expect(result?.occurrences[1]).not.toHaveProperty('playlist_id');
  });

  it('keeps a room’s effective bounds when another phone reads and reorders its queue', async () => {
    const clip = {
      occurrence_id: 'solo',
      item_id: 'item',
      track_id: 'track_a',
      start_ms: 60_000,
      end_ms: 180_000,
      duration_millis: 120_000,
    };
    const full = { occurrence_id: 'full', track_id: 'track_a' };
    const client = api(
      { playback_handle: 'h', group_id: 'g', status: 'active', current_occurrence: clip },
      { queue_version: 1, occurrences: [full, clip] },
      { queue_version: 2 }
    );
    const playback = await fetchSonosPlayback(client as never, 'h');
    expect(playback.occurrence).toMatchObject({
      startMs: 60_000,
      endMs: 180_000,
      durationMillis: 120_000,
    });
    const queue = await fetchSonosQueue(client as never, 'h');
    await saveSonosQueue(client as never, 'h', {
      commandId: 'cmd',
      expectedItemId: 'item',
      expectedVersion: queue.version,
      entries: queue.entries.reverse(),
    });
    expect(JSON.parse(client.request.mock.lastCall![1].body).occurrences).toEqual([
      { occurrence_id: 'solo', track_id: 'track_a', start_ms: 60_000, end_ms: 180_000 },
      full,
    ]);
  });

  it('has nothing to send when no occurrence is playing', () => {
    expect(
      handoffRequest({
        requestId: 'req-1',
        groupId: 'group-1',
        tracks: [{ identifier: 'q1', sourceTrack: { uuid: UUID_A } }],
        currentIdentifier: undefined,
        positionSeconds: 0,
      })
    ).toBeUndefined();
  });
});

describe('runSonosHandoff', () => {
  it('reports playing once the room loads the queue', async () => {
    const client = api(receipt('loaded'));

    const outcome = await runSonosHandoff(client as never, request, always, timing);

    expect(outcome).toEqual({ kind: 'playing', handle: UUID_A });
    expect(client.request).toHaveBeenCalledWith(
      '/v1/integrations/sonos/handoffs',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(request) })
    );
  });

  it('polls a dispatching handoff until it settles', async () => {
    const client = api(receipt('dispatching'), receipt('dispatching'), receipt('loaded'));

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toMatchObject({
      kind: 'playing',
    });
    expect(client.request).toHaveBeenLastCalledWith(
      '/v1/integrations/sonos/handoffs/req-1',
      expect.objectContaining({ timeoutMs: expect.any(Number) })
    );
  });

  it('leaves the outcome uncertain when the room never confirms', async () => {
    const client = api(
      receipt('dispatching'),
      receipt('dispatching'),
      receipt('dispatching'),
      receipt('dispatching')
    );

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toEqual(
      uncertain
    );
  });

  it('lets the phone resume when Sonos refuses before taking over', async () => {
    const client = api(receipt('failed'));

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toMatchObject({
      kind: 'refused',
      reconnect: false,
    });
  });

  it('asks to reconnect when the link needs renewing', async () => {
    const client = api(new AccountsApiError('', 409, 'sonos_reconnect_required', false));

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toMatchObject({
      kind: 'refused',
      reconnect: true,
    });
  });

  it('retries a lost submission with the same body', async () => {
    const client = api(new AccountsApiError('Offline', null, null, true), receipt('loaded'));

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toMatchObject({
      kind: 'playing',
    });
    const bodies = client.request.mock.calls.map(([, options]) => options?.body);
    expect(bodies).toEqual([JSON.stringify(request), JSON.stringify(request)]);
  });

  it('checks whether a lost submission arrived before giving up', async () => {
    const offline = new AccountsApiError('Offline', null, null, true);
    const client = api(offline, offline, receipt('loaded'));

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toMatchObject({
      kind: 'playing',
    });
    expect(client.request).toHaveBeenLastCalledWith(
      '/v1/integrations/sonos/handoffs/req-1',
      expect.objectContaining({ timeoutMs: expect.any(Number) })
    );
  });

  it('keeps local playback paused when a lost submission is followed by a missing receipt', async () => {
    const offline = new AccountsApiError('Offline', null, null, true);
    const client = api(offline, offline, new AccountsApiError('Not found', 404, null, false));

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toMatchObject({
      kind: 'uncertain',
    });
  });

  it.each(['evicted', 'interrupted', 'unknown'])(
    'keeps local playback paused after a %s handoff result',
    async (status) => {
      const client = api(receipt(status));
      await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toEqual(
        uncertain
      );
    }
  );

  it('keeps local playback paused and asks to reconnect when the link ended mid-handoff', async () => {
    const client = api(receipt('revoked'));

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toEqual({
      kind: 'uncertain',
      reconnect: true,
    });
  });

  it('doesn’t call a refusal after a lost attempt definite, since the first may have arrived', async () => {
    const client = api(
      new AccountsApiError('Offline', null, null, true),
      new AccountsApiError('Busy', 409, 'sonos_handoff_busy', false)
    );

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toEqual(
      uncertain
    );
  });

  it('keeps waiting through a status check whose response was lost', async () => {
    const client = api(
      receipt('dispatching'),
      new AccountsApiError('Offline', null, null, true),
      receipt('loaded')
    );

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toEqual({
      kind: 'playing',
      handle: UUID_A,
    });
  });

  it('stops following a handoff when the account changes while it settles', async () => {
    const client = api(receipt('dispatching'), receipt('loaded'));
    let current = true;
    const outcome = await runSonosHandoff(client as never, request, () => current, {
      ...timing,
      wait: async () => {
        current = false;
      },
    });

    expect(outcome).toEqual(uncertain);
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it.each([{ playback_handle: null }, { request_id: 'wrong-request' }])(
    'treats an inconsistent loaded receipt as uncertain',
    async (fields) => {
      const client = api(receipt('loaded', fields));
      await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toEqual(
        uncertain
      );
    }
  );

  it('stops a handoff retry when the account changes', async () => {
    const client = api(new AccountsApiError('Offline', null, null, true), receipt('loaded'));
    let current = true;
    const outcome = await runSonosHandoff(client as never, request, () => current, {
      ...timing,
      wait: async () => {
        current = false;
      },
    });
    expect(outcome).toEqual(uncertain);
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('explains a queue Sonos cannot stream', async () => {
    const client = api(new AccountsApiError('Invalid', 422, null, false));

    await expect(runSonosHandoff(client as never, request, always, timing)).resolves.toMatchObject({
      kind: 'refused',
      message: 'Some tracks in your queue can’t play on Sonos.',
    });
  });
});

describe('phoneMayResumeAfter', () => {
  it('lets the handoff’s starter resume the phone only when the room refused the queue', () => {
    expect(phoneMayResumeAfter({ kind: 'refused', message: '', reconnect: false })).toBe(true);
    expect(phoneMayResumeAfter({ kind: 'playing', handle: UUID_A })).toBe(false);
    expect(phoneMayResumeAfter({ kind: 'uncertain', reconnect: false })).toBe(false);
    // After a cancel, whoever cancelled decides (`SonosSession.transferToPhone`).
    expect(phoneMayResumeAfter({ kind: 'cancelled' })).toBe(false);
  });
});
