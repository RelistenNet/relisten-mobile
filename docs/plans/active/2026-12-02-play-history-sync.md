# Play history across devices

Status (2026-12-02): the server route is deployed (RelistenApi `codex/play-history-sync`). Mobile steps 2–4 are built on `fix/resolver-unplayable-tracks`, uncommitted. Step 5's Rewind half waits for Rewind itself, and downloaded Sonos plays get `routeAtQualification` once Rewind step 1 adds the field.

A signed-in listener's history should be the same on every device they sign in to: plays from this phone, from their other phones, and from Sonos. This plan adds the missing half of history sync. Each device downloads the account's plays into the Realm table it already reads. On sign-in, the device's signed-out history is saved to the account without asking, the way playlists are. Recent Listening and Rewind then read one table and need no merge logic.

**The sync itself can follow the launch build. Capturing what it will need later cannot.** Everything below is JavaScript plus User Service changes, so it can ship by over-the-air update in December with Rewind steps 2–4. A later import or backfill reads rows the device already has, so it covers plays made after launch, but only data those rows recorded. Rewind step 1 must therefore be in the launch build as planned: a recorder that subscribes to play events directly, so two events can't collapse into one, plus measured listened seconds and the output route on each row. The one launch change this plan adds is to *drop* work: the remote-output plan's local Sonos rows become unnecessary.

## Where things stand

- **Upload is built and in `main`** (`715f2857`, 2026-11-19), but no store build has it yet. `PlaybackHistoryReporter` binds each new row when it is recorded. A row recorded while signed in gets `destinationUserId` and a `play_` ID and uploads to `POST /v1/history/plays:batch`. A row recorded while signed out goes to `/live/play`. `publishedAt` marks either destination as done, including a play the account `rejected`. Uploads always send `origin: "live"`. The server already accepts `anonymous_import` and leaves it out of popularity counts. No client sends it yet.
- **The server stores plays and can't read them back.** `user_data.plays` has primary key `(user_id, qualified_at, play_id)`. Both writers stamp `received_at` from the app clock before the transaction commits, so `received_at` order isn't commit order. Sonos plays are written server-side by `WriteSonosAsync` (app type 3), with a server-generated `play_id`, `qualified_at` set to when the report was processed, and `started_at` set to that time minus the milliseconds played.
- **Sonos plays reach the account independently of the phone.** Sonos control requires an account, and the server records each qualifying Sonos report whatever the phone's history setting is. A report that never arrives, or arrives after the Sonos login that created the session was revoked, leaves a gap.
- **Every reader treats history as device-wide.** Recent Listening, recently played shows, top artists (cached at module level), listening time and CarPlay all read every `PlaybackHistoryEntry`, whoever recorded it. Clear History deletes every row. Account deletion deletes that account's unsent rows and keeps sent ones as device history. Turning history off deletes every unsent row, for any account.
- **The two sync precedents differ.** Favorites ask before importing signed-out favorites (`post_sign_in_prompts.ts`, with a deferral receipt). Playlists, the newer design (Alec, 2026-11-17), claim unowned playlists silently on sign-in. They use a *visible owner*: the signed-in account or, while signed out, the last account signed in on the device (`PlaylistDeviceState.lastSignedInUserId`). Another account's playlists stay on the device, hidden. This plan follows playlists.

## Decisions for Alec

| Choice | Plan | If rejected |
| --- | --- | --- |
| **Import without asking** | On sign-in, the device's signed-out history is claimed for the account and uploaded as `anonymous_import`, like playlists. There's no prompt, just a line in the existing one-time "saved to your account" notice. This drops the cloud-history plan's "after an explicit confirmation." History is private to the listener, the list looks the same afterward, and the audience shouldn't have to reason about local versus synced. The risk is a shared family iPad whose signed-out plays belong to someone else. | A third post-sign-in prompt after username review and favorites, with a deferral receipt like `AnonymousFavoriteImport`. Unclaimed rows stay unowned and visible until the listener accepts. |
| **The owner is fixed early; the upload waits for `/live/play`** | A signed-out play still reports to `/live/play`, unchanged. Each signed-out row gets an intended owner as early as one is known. A play recorded after an account has signed in on this device gets that account when recorded, as a playlist created in that state belongs to it. Rows recorded before any sign-in get the first account to sign in, in the same Realm write that makes it the signed-in account. A row is claimed only after `/live/play` acknowledges it, so the claim never adds a second popularity count. A lost `/live/play` acknowledgment can still count twice on retry, as the upload plan already accepts. | Bind signed-out plays to the last account at recording and upload them as `live`. That gives one fewer origin, but popularity waits until that account signs in again and never counts the play if it doesn't. |
| **No 25,000-play cap** | Claim every acknowledged row that still links to a track. The server's 24-month window still applies: older plays come back `rejected`, stay on the device, and aren't retried. A heavy listener's import is a few dozen 500-play batches through the existing queue. | Keep the cap: newest 25,000 first, the rest device-only. |
| **A step of library sync, with its own errors and retry** | The play pull is the last step of `LibrarySyncService.run`, so it runs on library sync's triggers (sign-in, account switch, foreground, network return) and uses that run's captured account scope. Its code lives in `relisten/history/account_play_pull.ts`; the sync service only calls it. Each step of the run keeps its own failure state and retry deadline. A favorites failure doesn't skip the play pull, and a play-pull failure doesn't mark favorites as needing attention. The cost is that a favorite tapped during a long first download (thousands of plays, many resolver batches) syncs when the pull finishes, seconds later; incremental pulls are a page or less. Plays stay out of the library feed itself: that feed is a gapless per-user revision log with snapshots, so every upload batch would add a library revision and every snapshot would need history. Playlists split the same way. | A separate `PlayHistoryPull` service fed the same environment by the same coordinator, with its own one-at-a-time lock, retry timer and status. Favorites never wait behind a first download, at the cost of a second service with its own retry logic. |
| **Store downloaded plays in Realm** | Downloaded plays become ordinary `PlaybackHistoryEntry` rows. Every existing reader, CarPlay and Rewind's snapshot keep working, offline included. | Merge at read time: every hook pages two sources, and nothing works offline. |
| **Visible owner for history too** | History shows unowned rows plus the visible owner's rows. Signing out changes nothing. Signing in as B hides A's rows until A returns. Today two accounts on one device see one combined history, so this changes what a second account sees. | Keep history device-wide and download only for the signed-in account. Two accounts on one device then see each other's plays, including plays downloaded from their other devices. |
| **No local Sonos rows** | The account already records Sonos plays, so the phone downloads them like any other device's plays. Remote-output stage 3 keeps dispatching the play event (Last.fm, Statsig) and stops writing a history row. That removes fuzzy matching between a local Sonos row (no `play_id`) and the server's copy. Sonos plays appear after the next pull. The remote-output and Rewind plans need the matching edit. | Keep stage 3's rows as placeholders. On download, delete the nearest unmatched local Sonos row for the same account and track within 15 minutes of the server's `qualified_at`, one for one. Claiming never takes a row whose route is `sonos`. |
| **Listened seconds and route: recorded at launch, uploaded later** | Rewind step 1 records them locally from launch. The account gets them in 2027 (step 6), and each device backfills every row it still has. Rows cleared or lost before the backfill lose their values. | Add them to the upload now. That needs step 6's amend path anyway, because `listenedSeconds` keeps growing after the play uploads at qualification. |

## 1. Server: read the account's plays

**Ordering by a per-user history revision.** Ordering by `received_at` can miss plays for good: a write stamped 12:00:00 that stalls until 12:01:21 commits after a reader has already passed a 12:00:10 row, and pod clock skew does the same. A database sequence has the same flaw, because sequence values aren't handed out in commit order. Instead:

- Add `user_data.play_history_states (user_id text primary key references identity.users on delete cascade, revision bigint not null)`.
- Add `history_revision bigint NOT NULL DEFAULT 0` to `user_data.plays`, with no bulk update. Existing rows read as revision 0. Check the DDL against existing uncompressed and compressed chunks.
- Both writers take locks in one order: the user row (`FOR SHARE`, active users only), then the user's state row (`INSERT … ON CONFLICT DO NOTHING`, then `FOR UPDATE`), then, for Sonos only, the report claim, then the plays insert. Account purge locks the user before cascading, so taking the user first avoids a deadlock with purge. Today `WriteSonosAsync` runs after the report claim, so its transaction has to be reordered to take the user and state locks before claiming.
- When the insert returns rows, increment `revision` and stamp it on those rows in the same transaction. When every play was a duplicate, leave `revision` unchanged. Gaps are harmless.

Because one user's writes commit in revision order, a reader that has seen revision N has seen everything at or below N. An offline device's week-old play, an import, and a late Sonos report each get a new revision, so they arrive after the cursor even though their `qualified_at` is old.

**Generation.** Reuse the server-wide `user_data.history_generation`, which already rotates before traffic after a database restore. The cursor carries it, and a mismatch gets `410`.

**Index** `(user_id, history_revision, play_id, qualified_at)`. The hypertable is chunked by `qualified_at`, so this filter can't skip chunks, and a compressed chunk is ordered by `qualified_at`. Before rollout, time a first page and an incremental page for a heavy account, on uncompressed and compressed chunks.

**Deploy order.** Deploy the writer change first. Enable the GET route in a later deploy, once no pod runs the old writer, because an old pod can commit a revision-0 row after a reader has passed revision 0. If a rollback brings old writers back, rotate the generation so every device replays from the start.

### Contract: `GET /v1/history/plays`

- **Auth:** the library access policy, as `POST /v1/history/plays:batch` uses.
- **Query:** `after` (opaque string; omit it for the first page) and `limit` (integer 1–1,000; default 1,000). An unknown or out-of-range parameter gets `422` with `code: "invalid_request"`.
- **`200` body:**
  ```json
  {
    "contract_version": 1,
    "plays": [{
      "play_id": "play_…", "track_id": "track_…",
      "qualified_at": "2026-12-01T22:14:03.123456Z", "started_at": "2026-12-01T22:09:51.004000Z",
      "app_type": 1, "offline": false, "origin": "live",
      "playlist_id": null, "playlist_entry_id": null, "catalog_duration_ms": 412000
    }],
    "next_cursor": "…",
    "has_more": false
  }
  ```
  - Timestamps are UTC RFC 3339 at the database's microsecond precision.
  - `app_type` uses the upload's numbers (0 unknown, 1 iOS, 2 web, 3 Sonos, 4 Android), and `origin` is `"live"` or `"anonymous_import"`.
  - Every key is always present. The three nullable fields are `null` when unset.
- **Paging:** plays are ordered by `(history_revision, play_id, qualified_at)`, and the cursor resumes strictly after that tuple. The tuple includes `qualified_at` because storage allows one `play_id` at two qualification times. `next_cursor` is always present, including on an empty or final page. The client stores it and sends it on the next pull. The cursor is protected like `LibraryCursorProtector` and carries the user, the tuple and the generation. It never expires on its own.
- **`410`** with `code: "sync_cursor_expired"`: the cursor doesn't verify, belongs to another user, or has an old generation. The client restarts with no `after`.
- **Retryable:** `429`, `5xx` and network failures. `401` follows the account's usual signed-out flow.

**Done when** `TestPlayHistoryApi` shows:
- A play uploaded with an old `qualified_at` after a page was read appears on the next page.
- With one upload's transaction held open, a second upload or Sonos write for the same user waits, and a reader never returns the second before the first.
- An account purge running alongside uploads and Sonos writes for that user doesn't deadlock.
- An all-duplicate batch leaves the revision unchanged.
- Another user's plays never appear.
- A tampered, foreign or wrong-generation cursor gets `410`.

The contract also gets a JSON fixture in `Relisten.Accounts.Contracts` that the mobile tests copy.

## 2. Mobile: download into Realm

Schema bump, folded into Rewind's schema 30 if they ship together:

- Index `playId`.
- Add `fromAccount` (`bool`): the row was downloaded, not recorded here.
- Add `uploadOrigin` (`string?`), `importedAt` (`date?`), `intendedOwnerUserId` (`string?`, indexed) and `importBlocked` (`bool`) for step 3.
- Add `AccountPlaySyncState`, keyed by user ID: the cursor, `completedAt` (the last time a pull reached the end of the feed), `clearedBefore` (step 4), and the play pull's last error and retry deadline.
- Add `PendingAccountPlay`, keyed by user ID, play ID and `qualified_at`: plays whose tracks didn't resolve, with the play's fields and a next-attempt time.

**Scheduling inside `LibrarySyncService`.** Today `requestRun` refuses to start while favorites' `retryAt` is in the future, reruns skip that deadline, and an armed timer never moves earlier. Change it so that each step has its own deadline. A trigger records which steps it wants. Each loop iteration runs the steps that are due. Each step catches its own failure, and the timer is rearmed at the earliest remaining deadline. The play pull checks the live account scope before each request and inside each write. It stops at a page boundary when the run has other work waiting, so a first download can't hold favorites for more than a page.

**The pull** pages until `has_more` is false. For each page:

1. Drop plays whose `playId` is already on the device (this covers this device's own uploads) and plays with `qualified_at <= clearedBefore`.
2. Resolve tracks Realm doesn't have through `resolveCatalogBatch`, 500 at a time, one request at a time, as Rewind step 2 does.
3. In one Realm write: recheck the account scope and `clearedBefore`, and dedupe by `playId` again inside the write. Then create a row for each play whose track resolved, store unresolved plays in `PendingAccountPlay`, and advance the cursor. A downloaded row has:
   - `destinationUserId` set to the account and the server's `playId`;
   - `publishedAt` set, so it is never uploaded, and `fromAccount: true`;
   - `createdAt` from `qualified_at` and `playbackStartedAt` from `started_at`;
   - the `Offline` flag from `offline`, and the playlist fields;
   - `routeAtQualification: sonos` when the app type is 3.
4. Yield to the UI between pages. A retryable failure stops the pull without advancing the cursor and sets the play pull's deadline 30 seconds out.

**Recovery.**
- Pending plays retry on the schedule Rewind step 2 uses for track outcomes: a failed request on the next pull, an `unavailable` track after 30 days. A retry still checks `clearedBefore`.
- When catalog startup repair deletes any row owned by an account, downloaded or uploaded from here, it resets that account's cursor and `completedAt`. The next pull replays the feed and recreates what the server has. Dedup by `playId` keeps the replay from duplicating anything.
- A `410` resets the cursor and `completedAt` and keeps `clearedBefore` and local rows.

**Done when** tests with a fake API and a fake resolver show:
- A page that repeats this device's own `playId` creates nothing.
- A `503` from the resolver leaves the cursor where it was.
- An unavailable track lands in `PendingAccountPlay` while the rest of the page is stored, and appears after a later retry resolves it.
- An account switch or Clear History during a page writes nothing from that page.
- A play-pull failure leaves favorites `Saved` and retries the pull after 30 seconds.
- A favorites failure, or a favorites retry deadline in the future, still lets the play pull run.

## 3. Mobile: claim signed-out history

**Fixing the owner.** A play recorded signed out, when an account has signed in on this device before, gets `intendedOwnerUserId` set to that account. It still reports to `/live/play`. When an account signs in, the reporter sets `intendedOwnerUserId` to it on every unowned row that has none, acknowledged or not, before it reports anything (`adoptUnownedPlays`, from `onAccountChanged`). Only rows recorded with no account ever signed in lack one, so in practice this is the first account to sign in. The over-the-air update that ships this does the same once for rows recorded before it, using `lastSignedInUserId` if there is one. After that, no signed-out row is ever left without an owner.

**Claiming.** The reporter runs its passes in the order anonymous, claim, account, under its existing one-at-a-time lock. The claim pass runs only while signed in, as account A, and rechecks the account scope inside its Realm write. It takes every row with all of these:
- `destinationUserId == null` and `intendedOwnerUserId == A`;
- `publishedAt != null` and a linked track;
- `importBlocked == false` and `fromAccount == false`;
- a route other than `sonos`.

For each, it sets `destinationUserId = A`, mints a `play_` ID, and sets `uploadOrigin = anonymous_import`. **`publishedAt` stays set.** It records that `/live/play` has the play, and every deletion path keys on its absence: history off, trackless cleanup and account deletion each delete rows with `publishedAt == null`. Clearing it would make claimed history deletable.

**Uploading.** The account pass also selects A's rows with `uploadOrigin == anonymous_import`, no `importedAt` and `importBlocked == false`. It sends them with their original `createdAt` and `playbackStartedAt` and sets `importedAt` on every result status. `playUploadOf` sends `origin` from `uploadOrigin`, defaulting to `live`. A claimed row whose track has since disappeared is marked `importBlocked` instead of stalling the batch.

**Who gets what.**
- The first account to sign in on a device gets the device's earlier history, including rows `/live/play` hasn't acknowledged yet. That is the import.
- A play recorded signed out after A goes only to A, even if B signs in before it's acknowledged.

Take the visible owner and the last signed-in account from one shared account helper, updated in the same write as the account switch. Playlists already read `lastSignedInUserId` from `PlaylistDeviceState`; history shouldn't reach into it.

**Done when** reporter tests show:
- An unsent signed-out row reports to `/live/play` first and then uploads as `anonymous_import`.
- A row recorded before any sign-in and still unacknowledged when A signs in goes to A, even when B signs in next.
- A row recorded signed out after A and acknowledged while B is signed in stays unclaimed until A signs in.
- Turning history off with a claimed, not-yet-imported row keeps the row and never uploads it.
- An account switch between the claim's read and its write claims nothing.

Separately from this plan: a permanent `/live/play` refusal, such as a 404 for a track the catalog dropped, currently stops the anonymous pass for every row behind it. That should be handled per row in the reporter.

## 4. Visibility and lifecycle

All history reads go through one helper, `visibleHistory(realm, owner)`. With an owner, it shows a row when its `destinationUserId` is the owner, or when it has no `destinationUserId` and its `intendedOwnerUserId` is null or the owner. With no owner (never signed in), it shows rows where both fields are null.
- Hooks filter in the Realm query, before sorting or slicing, and pass the owner as a `useQuery` dependency so mounted screens update on an account switch.
- The top-artists scan and its module cache reset when the owner changes.
- CarPlay rebuilds its history lists on owner change, and actions that open a history item by ID check that it's visible.
- Measure the history list, top artists and listening time on a 20,000-row history before shipping.

| Event | History |
| --- | --- |
| Signed out, never signed in | All rows are unowned and visible, as today. |
| Sign in as A | Rows get A as intended owner, acknowledged ones are claimed and upload, and A's plays from other devices and Sonos download. |
| Sign out of A | Nothing visible changes. New plays report to `/live/play`, carry A as intended owner, and are claimed when A signs in. |
| Sign in as B after A | A's rows are hidden, including downloaded ones and those intended for A. B's plays download. |
| Session ends without confirmed deletion | As for playlists, A stops being the visible owner, so A's rows are hidden until A signs in again. |
| A deletes the account (`202`) | Delete A's downloaded rows, A's unsent rows (as today), A's `PendingAccountPlay` rows and A's `AccountPlaySyncState`. Release A's rows recorded on this device: clear the owner fields and the play ID, keep `publishedAt`, and set `importBlocked`. They stay as device history and never upload to another account. Clear the last signed-in account through the same transition playlists use on confirmed deletion. |
| Clear History | Deletes the rows that were visible when the dialog opened, for that owner even if the account changed while it was open. In the same write it sets that owner's `clearedBefore` to now. Plays with `qualified_at` at or before it never come back to this device, including ones another device uploads later with an earlier `qualified_at`. A device clock running ahead suppresses a little more; that's accepted. A new device still downloads everything. The existing copy ("Plays already saved to your Relisten account stay there") stays true. |
| History setting off | Stops recording, discards unsent rows, and sets `importBlocked` on every signed-out row not yet imported, claimed or not, so it stays on the device and never uploads. Downloading continues. The setting's copy should say that it covers this device, and that Sonos plays are still saved to the account. |

## 5. What Recent Listening and Rewind read

- **Recent Listening** reads `visibleHistory`, newest `playbackStartedAt` first. Opening it requests a library sync run and doesn't wait. Another device's play appears once that device has uploaded it and this one has pulled. An optional "Sonos" label can come from app type 3.
- **Rewind** reads `visibleHistory` and assigns plays to a year by `playbackStartedAt`, in the device's time zone. For Sonos plays that is the server's estimate: report time minus milliseconds played. Its loading step requests a library sync run and waits up to 15 seconds for the play pull. The cover's coverage line depends on how far the pull got:
  - **Reached the end:** "across your devices."
  - **Didn't finish, but has finished before:** "across your devices as of" the last `completedAt` date.
  - **Never finished, or signed out:** "on this phone."

  When `PendingAccountPlay` has rows for the year, the song cards' coverage line counts them as unmatched. Sonos plays count because they were downloaded, and Sonos plays missing from the server stay missing. This replaces Rewind's "Sonos plays from the phone's own rows" decision with its "If rejected" column, minus the `app_type=sonos` filter, since there are no local Sonos rows to skip.

## 6. Later: listened seconds and route on the account

Before Rewind 2027 needs hours across devices:

- **Server.** Add nullable `listened_ms` and `output_route` to `user_data.plays`.
  - A resend with the play's original key, `(user_id, qualified_at, play_id)` with the same `qualified_at` as the first upload, may raise `listened_ms` and set `output_route` if it's null, and nothing else.
  - An amendment takes a new `history_revision` under the same locks, so other devices pull it again.
  - Only newly inserted rows may write `source_track_plays`. Today's `INSERT … RETURNING` feeds every returned row into the popularity insert, so an `ON CONFLICT DO UPDATE` must not return amended rows to it.
  - Amendments follow the same 24-month window as uploads. Verify `DO UPDATE` into a compressed chunk, as was done for `DO NOTHING`.
  - `WriteSonosAsync` fills `listened_ms` from the milliseconds Sonos reports and sets the route to `sonos`.
- **Mobile.** When a sent row's `listenedSeconds` is finalized at a track change or stop, mark it for a resend. A one-time backfill marks every owned row recorded on this device that has a value. Downloads update an existing row's two fields by `playId`.

## Ships when

| When | What |
| --- | --- |
| Launch build | Rewind step 1 as planned: the direct event subscription, listened seconds and route. Recommended: remote-output stage 3 keeps the event dispatch and drops the history row. If its rows ship anyway, the December OTA must also run the 15-minute matching from the Sonos decision's "If rejected" column, or Rewind counts those Sonos plays twice. Nothing else for sync. |
| December, server | The writer change (state table, revision column, lock order), then, once no old writer runs, the GET route. |
| December OTA, with Rewind steps 2–4 | Mobile steps 2–5. |
| If pulling on every trigger costs too much | Put one history summary in the library feed, as playlists have `playlist_summary`, and pull only when it changes. It adds a library revision per upload batch, which is why it waits. |
| 2027 | Step 6. Account-wide clear and an account-wide history switch. An account-wide clear needs a cleared-before mark that other devices apply and the upload route enforces, so an offline device can't re-upload cleared plays. |

## Not in scope

- **Two-way deletion of single plays.** History has no per-play delete today.
- **Exactly-once anonymous popularity.** `/live/play` has no play ID, so a retry after a lost acknowledgment can count twice. The upload plan accepts this, and this plan doesn't make it worse.
- **Resending uploads a database restore lost.** Devices keep those rows locally. After the generation rotates, they replay the feed and keep their own copies.
- **Old-app history.** Only rows already in the new app's Realm are claimed.
