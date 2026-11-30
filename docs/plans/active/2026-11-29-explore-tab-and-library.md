# Explore tab and one Library

The tab bar changes from **Artists · My Library · Offline · Relisten · Search** to **Artists · Library · Explore · Search · Relisten**:
- **Library** gains one row, **Downloads › Shows**. It opens what the Offline tab showed: artists with downloads, then each artist's downloaded shows.
- **Explore** is a new tab. It previews three feeds, each with "See all": Today in History across all artists, popular public playlists, and how many people are listening right now. It also has the Random Show button.

The app work uses routes the server already serves (`/v4/shows/on-date`, `/v4/live/summary`, `/v1/public-playlists`), so no server change is needed.

Alec decided the shape on 2026-11-29:
- **Library before Explore.**
- **Downloaded shows are a single row in Library**, not a filter on the Artists tab. If heavy downloaders miss the one-tap Offline tab, add the filter later. Nothing measures this, so the signal is feedback.
- **Public playlists are reordered, not filtered**, so playlists by the listener's artists come first.
- **Search sits left of Relisten**, and Relisten is the last tab.

Four choices go beyond what was discussed. Each says what rejecting it would mean.

| Choice | Plan | If rejected |
| --- | --- | --- |
| **Search on iOS** | Drop `role="search"` from the Search tab and give it a magnifier icon and label like the other tabs. On 2026-11-22 Alec chose a Search tab with that role. The role makes iOS draw Search at the trailing edge, so it can't sit before Relisten. Search itself is unaffected: the screen owns its search bar (`search_tab_screen.tsx`). iOS 26+ may also lose its search-tab-specific treatment; I'll compare the two on the simulator in step 2. Android already uses a plain tab. | Keep the role. Search stays last on iOS, and Relisten sits before it. |
| **Today in History** | All artists, ranked by the 30-day plays that each show in the `/v4/shows/on-date` response already carries. The Artists tab already shows "Shows on this day" for favorite artists, so Explore covers the rest of the catalog. | Favorites first. Explore would largely repeat the Artists tab tray. |
| **Downloaded browsing depth** | Artists with downloads, then that artist's downloaded shows. The shows use the same list component as Favorites › Shows, which sorts by date and has search. The Offline tab's year screen goes. | Keep years: one more Library screen, plus downloaded-only versions of the year hooks. |
| **Downloaded-only playback** | Queue only downloaded tracks when the device can't stream: Always Offline, no network, or a network with no internet (NetInfo's `isInternetReachable === false`). Shows opened from Downloaded while online queue every track and stream the rest. Today, the Offline tab queues only downloaded tracks even when online. | Pass a downloaded-only flag through every link from Downloaded to the show screen. That is the tab-wide flag this plan removes. |

## What the listener sees

**Library** (renamed from My Library):
- **Top to bottom:** the downloads-in-progress banner, Playlists, Favorites (Shows, Venues), **Downloads (Shows)**, Recent Listening. The Downloads section copies Favorites: a header, then a "Shows" row whose subtitle reads "12 shows · 3 artists", or "0 shows" when there are none.
- **Shows › artists:** artists that have downloaded tracks, each with its downloaded show and source counts. The empty state is today's Offline empty state.
- **An artist › shows:** that artist's downloaded shows in the Favorites › Shows list.
- **Badge:** the badge for downloads in progress stays on the Library tab.

**Explore**, in this order:
1. **Today in History.** A horizontal tray of the 15 shows from this date with the most plays over the last 30 days, across all artists. "See all" lists every show from today, grouped by artist, in the existing show list.
2. **Playlists.** The first page of public playlists by 30-day plays (25 playlists) is reordered so those whose top artist the listener has favorited or played come first. Play-count order holds within each group. The section then shows the first five, with rows like Discover Playlists. "See all" opens Discover Playlists.
3. **Live.** "~N listening now" and the top three artists by listeners, each with its top show. "See all" opens **Live**, which replaces the Relisten tab's Recently Played screen. It shows every artist by listeners, then the existing real-time feed.
4. **Random Show.** One button, moved from the Relisten tab.

Shows, playlists and artists opened from Explore stay in the Explore stack. Explore hides catalog rows deleted upstream, the same as Artists and Search.

**Relisten:** account, storage, settings, about and updates. Its Explore section moves to the new tab. The "Show Offline tab" setting is deleted.

**Explore without a connection** shows one message with a button to Library › Downloads.

## Where Explore's data comes from

| Section | Request | Fields used | If it fails |
| --- | --- | --- | --- |
| Today | `GET /v4/shows/on-date?month&day`, all artists, cached in Realm by `useTodayShows` | Show fields, plus Realm's `popularity.windows.days30d.plays` | Shows already in Realm for today; otherwise the section hides |
| Playlists | User Service `GET /v1/public-playlists?sort=plays&limit=25`, anonymous | `name`, `owner.username`, `follower_count`, `popularity`, `artist_ids[0]` | Section hides |
| Live | `GET /v4/live/summary?minutes=15&sort=plays&artists_limit=50&shows_limit=1&max_per_artist=1&month_day=MM-DD`, cached by Cloudflare until the next minute | `window_minutes`, `listened_seconds`, and per artist `artist_id`, `listened_seconds`, `show_count`, `top_show` | Section hides |
| Random | `GET /v4/artists/{id}/shows/random` for a random artist in Realm, as today | Show ID | As today |

- **The listener estimate** matches the web: listeners ≈ listened seconds ÷ 60 ÷ window minutes. For example, 291,600 seconds over 15 minutes is 324. A skipped track counts as fully played, so the figure runs high, and it's shown as "~324". The server ranks by plays, so the app re-sorts artists by listened seconds to keep the order consistent with the numbers shown.
- **IDs:** `artist_id` and `artist_ids` are typed `artist_…` IDs. They're decoded with `decodeUuidCatalogId` before matching Realm artists. Live drops any artist missing from Realm.
- **"The listener's artists"** means favorited artists plus artists in playback history.
- **New app code:** a `liveSummary` client method with its types, and `artist_ids` on the Discover playlists `Card` type.

## Removing the Offline tab's flag

Offline browsing depends on which tab a screen sits in. `useIsOfflineTab()` is true inside the `(offline)` route group. A screen pushed in the Library stack can't inherit a flag from the screen that pushed it, because stack screens are siblings, so the flag goes rather than moving.

| Consumer | After |
| --- | --- |
| `ArtistsTabRootPage` offline branch; `artist_rows` `OfflineArtistListItem` | Move to the Downloaded artists screen. The row takes its link as a prop and points at `downloaded/[artistUuid]` |
| `useOfflineArtistMetadata(Map)` through `useRealmTabsFilter` | Always counts downloaded shows and sources. `useRealmTabsFilter` is deleted, because outside the Offline tab it would silently count everything |
| `useArtists`, `useYears`, `useYearShows`, `years_header`, `years_list`, `all.tsx`, the year page | Lose their offline branch. The offline year components are deleted |
| Source page queue (`[sourceUuid]/index.tsx`) and track rows (`source_sets_component.tsx`) | Both call one helper, `useQueuesDownloadedTracksOnly()`: Always Offline, network type `none`, or `isInternetReachable === false`. A null reachability at cold start counts as online |
| `useIncludesDeletedCatalog`, the tab title map, tab triggers and icons, `RELISTEN_TAB_GROUP_SEGMENTS`, the unused `util/tabs.ts` keys | Drop `(offline)`. Library still keeps deleted rows, so downloaded copies of shows the catalog dropped still open |
| `offline_tab_visibility.ts` and the settings row | Deleted. `UserSettings.showOfflineTab` stays in the Realm schema, unread, so this needs no schema bump |

CarPlay has its own offline scope and doesn't use the flag. The iPad sidebar has no Offline entry. Neither changes.

## Routes

- **Step 1** renames the shared folder `app/relisten/tabs/(artists,myLibrary,offline,search)` to `(artists,myLibrary,search)`. Otherwise Expo Router keeps generating `(offline)` routes with no layout, and Android's tab bar shows them. **Step 2** renames it to `(artists,explore,myLibrary,search)` and adds `(explore)` to `RELISTEN_TAB_GROUP_SEGMENTS`. One test and one comment name the folder.
- **Explore-only screens:** `app/relisten/tabs/(explore)/index`, `today` and `live`. Discover Playlists is already in the shared folder.
- **Library-only screens:** `downloaded` and `downloaded/[artistUuid]`, beside `shows.tsx`.
- **`ShowCard`'s `root`** today chooses only Artists or Library. It becomes a tab group, so a card in Explore opens in Explore.
- **`(relisten)/recently-played` is removed.** Its feed component moves into a shared module that Live renders.

## Delivery

Each step is one commit that leaves the app working.

| # | Change | Done when |
| --- | --- | --- |
| 1 | Downloads in Library. Remove the Offline tab, its flag and its setting. Add the downloaded-only queue helper. Rename the folder to drop `offline` | The queue-helper unit test passes. A grep for `(offline)` and `useIsOfflineTab` finds nothing. On the simulator, Downloads counts match what's on the device, and with the network off a partly downloaded show plays only its downloaded tracks |
| 2 | Explore tab with Random Show. Folder rename, tab order and labels, Library rename, icons for Explore and Search | Simulator shows the new order and labels on iOS. Random Show opens inside Explore. Search with and without the role, compared |
| 3 | Today section and Today screen. `useTodayShows` accepts all artists | Ranking unit test, simulator |
| 4 | Playlists section | Priority-order unit test, simulator |
| 5 | Live section and Live screen. Recently Played moves | Listener-mapping unit test, simulator |

Every step runs the focused tests, `yarn ts:check`, eslint through xargs on changed files, and the React Compiler bundle check.

## Tests worth shipping

Each test guards a rule with a plausible bug and a visible result:

| Test | Rule | Bug it catches |
| --- | --- | --- |
| Downloaded-only queueing | Always Offline, no network, or unreachable internet queue only downloaded tracks. Online or unknown queue all of them | Captive Wi-Fi queues tracks that can't stream, or online play loses the streamed tracks |
| Playlist priority | The listener's artists come first. Play-count order holds within each group. No history keeps the server order. The reorder happens before taking five | The sort drops rows, reverses order, or picks five before reordering |
| Live mapping | The estimate uses the response's window length. Artists sort by listeners. Unknown IDs drop | A hard-coded 15-minute window, an order that contradicts the numbers, or a crash on an artist missing from Realm |
| Today ranking | Shows rank by 30-day plays, and missing popularity sorts last | A null popularity throws or ranks first |

Screens get a simulator check, not snapshot tests. Android isn't checked on a device.
