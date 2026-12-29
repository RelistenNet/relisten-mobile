import { Redirect, useLocalSearchParams } from 'expo-router';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import { CatalogLink } from '@/relisten/pages/web/catalog_link';
import ArtistLink from '@/relisten/pages/web/artist_link';
import CollectionLink from '@/relisten/pages/web/collection_link';
import ShowLink from '@/relisten/pages/web/show_link';
import { webRoute } from '@/relisten/pages/web/web_route';

export default function Page() {
  const { path, q } = useLocalSearchParams<{ path: string[]; q?: string }>();
  const route = webRoute(path);
  switch (route.kind) {
    case 'tab':
      if (path[0] === 'search' && typeof q === 'string') {
        return <Redirect withAnchor href={{ pathname: route.href, params: { q } }} />;
      }
      return <Redirect withAnchor href={route.href} />;
    case 'playlist':
      return (
        <Redirect
          withAnchor
          href={{
            pathname: '/relisten/tabs/(myLibrary)/playlists/[playlistId]',
            params: { playlistId: route.playlistId, edit: route.edit ? '1' : undefined },
          }}
        />
      );
    case 'venue':
      return <CatalogLink section="venues" slug={route.slug} />;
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
