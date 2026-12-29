import { Redirect, useLocalSearchParams } from 'expo-router';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import ArtistLink from '@/relisten/pages/web/artist_link';
import CollectionLink from '@/relisten/pages/web/collection_link';
import ShowLink from '@/relisten/pages/web/show_link';
import { webRoute } from '@/relisten/pages/web/web_route';

export default function Page() {
  const { path, ...query } = useLocalSearchParams<{ path: string[] }>();
  const route = webRoute(path, Object.keys(query).length > 0);
  switch (route.kind) {
    case 'tab':
      return <Redirect withAnchor href={route.href} />;
    case 'artist':
      return <ArtistLink {...route} />;
    case 'collection':
      return <CollectionLink {...route} />;
    case 'show':
      return <ShowLink {...route} />;
    case 'web':
      return <WebRewriteLoader unavailable="Open this page on the web" />;
  }
}
