import type { Href } from 'expo-router';
import { decodeUuidCatalogId, encodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { CatalogReferenceRequest } from '@/relisten/api/catalog/resolve';
import { validateResolverResponse } from '@/relisten/api/catalog/resolve_validation';
import type { RelistenApiClient } from '@/relisten/api/client';
import { withResponseData } from '@/relisten/api/response_data';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';

export type CatalogDetail = {
  slug: string;
} & (
  | { section: 'venues'; artistUuid?: string }
  | { section: 'songs' | 'tours'; artistUuid: string }
);

function references({ section, slug, artistUuid }: CatalogDetail): CatalogReferenceRequest[] {
  if (section === 'venues') {
    if (parseUuidTypedId(slug, 'imported_venue')) {
      return [{ kind: 'imported_venue', scheme: 'v4', id: slug }];
    }
    return [{ kind: 'venue', scheme: 'legacy_slug', id: slug }];
  }
  const artist_id = encodeUuidCatalogId(artistUuid, 'artist');
  if (section === 'tours') return [{ kind: 'tour', scheme: 'legacy_slug', id: slug, artist_id }];
  if (parseUuidTypedId(slug, 'imported_song'))
    return [{ kind: 'imported_song', scheme: 'v4', id: slug }];
  if (/^song_[0-9a-hjkmnp-tv-z]{8}$/.test(slug)) return [{ kind: 'song', scheme: 'v4', id: slug }];
  // A setlist entry and its canonical song can share a slug.
  return [
    { kind: 'song', scheme: 'legacy_slug', id: slug, artist_id },
    { kind: 'imported_song', scheme: 'legacy_slug', id: slug, artist_id },
  ];
}

export async function catalogDestination(api: RelistenApiClient, detail: CatalogDetail) {
  const request = references(detail);
  const response = await api.resolveCatalogReferences(request);
  const data = response.data;
  if (!data) return withResponseData(response, undefined);
  validateResolverResponse(request, data);
  const target = data.references.find(
    (r) => r.availability === 'available' || r.availability === 'redirected'
  )?.target;
  let href: Href | null = null;
  const { artistUuid } = detail;
  if (target && detail.section === 'songs') {
    const song =
      target.kind === 'song'
        ? data.entities.songs.find((s) => s.id === target.id)
        : data.entities.imported_songs.find((s) => s.id === target.id);
    if (song && song.artist_id === encodeUuidCatalogId(detail.artistUuid, 'artist')) {
      const songUuid =
        'normalized_song_id' in song ? (song.normalized_song_id ?? song.id) : song.id;
      href = {
        pathname: '/relisten/tabs/(artists)/[artistUuid]/song/[songUuid]/',
        params: { artistUuid, songUuid },
      };
    }
  } else if (target && detail.section === 'tours') {
    href = {
      pathname: '/relisten/tabs/(artists)/[artistUuid]/tour/[tourUuid]/',
      params: { artistUuid, tourUuid: decodeUuidCatalogId(target.id, 'tour') },
    };
  } else if (target && detail.section === 'venues') {
    // Imported venues belong to one artist even on the site's global venue page.
    const imported = data.entities.imported_venues.find((v) => v.id === target.id);
    const owner = imported ? decodeUuidCatalogId(imported.artist_id, 'artist') : artistUuid;
    if (owner && (!artistUuid || owner === artistUuid)) {
      href = {
        pathname: '/relisten/tabs/(artists)/[artistUuid]/venue/[venueUuid]/',
        params: { artistUuid: owner, venueUuid: target.id },
      };
    } else if (!owner && target.kind === 'venue') {
      href = {
        pathname: '/relisten/tabs/(artists)/venue/[venueId]/',
        params: { venueId: target.id },
      };
    }
  }
  return withResponseData(response, href);
}
