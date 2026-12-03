import { playlistsGatedRoute } from '@/relisten/feature_gates/playlists_gate';
import Screen from '@/relisten/playlists/ui/add_to_playlist_sheet';

export default playlistsGatedRoute(Screen);
