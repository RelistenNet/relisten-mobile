import type { WebRoute } from './web_route';
import { useRelistenApi } from '@/relisten/api/context';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import { useRootLibraryIndex } from '@/relisten/realm/root_services';
import { useRealm } from '@/relisten/realm/schema';
import { openTrackLink } from '@/relisten/realm/track_links';
import { AutoplayDeepLinkToTrackSetting } from '@/relisten/realm/models/user_settings';
import { useUserSettings } from '@/relisten/realm/models/user_settings_repo';
import { log } from '@/relisten/util/logging';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { usePushShowRespectingUserSettings } from '@/relisten/util/push_show';
import { playbackOptions } from '@/relisten/util/track_link';
import { useLocalSearchParams, useRouter, useIsFocused } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';

const logger = log.extend('deep-links');

export default function ShowLink({
  slug: artistSlug,
  date,
  trackSlug,
}: Extract<WebRoute, { kind: 'show' }>) {
  const params = useLocalSearchParams();
  const show = params.show?.toString();
  const source = params.source?.toString();
  const tid = params.tid?.toString();
  const t = params.t?.toString();
  const router = useRouter();
  const { apiClient } = useRelistenApi();
  const settings = useUserSettings();
  const { pushShow } = usePushShowRespectingUserSettings();
  const realm = useRealm();
  const libraryIndex = useRootLibraryIndex();
  const api = useShouldMakeNetworkRequests() ? apiClient : null;
  const focused = useIsFocused();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  const navigate = useEffectEvent(pushShow);

  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    const link = { artistSlug, date, trackSlug, show, source, tid };
    void openTrackLink(realm, api, link, { libraryIndex, signal })
      .then((target) => {
        if (signal.aborted) return;
        if (!target) return setFailed(true);
        const { trackUuid, ...show } = target;
        const autoplay =
          settings.autoplayDeepLinkToTrackWithDefault() ===
          AutoplayDeepLinkToTrackSetting.PlayTrack;
        router.replace('/relisten/tabs');
        navigate({
          ...show,
          overrideGroupSegment: '(artists)',
          ...playbackOptions(trackUuid, autoplay, t),
        });
      })
      .catch((error) => {
        if (signal.aborted) return;
        logger.error('Could not open show', error);
        setFailed(true);
      });
    return () => controller.abort();
  }, [
    focused,
    realm,
    api,
    artistSlug,
    date,
    trackSlug,
    show,
    source,
    tid,
    t,
    libraryIndex,
    attempt,
    router,
    settings,
  ]);

  return (
    <WebRewriteLoader
      unavailable={failed ? 'Show unavailable' : undefined}
      retry={() => setAttempt((value) => value + 1)}
    />
  );
}
