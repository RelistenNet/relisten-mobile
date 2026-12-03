import { playlistsGatedRoute } from '@/relisten/feature_gates/playlists_gate';
import Screen from '@/relisten/pages/playlists/public_playlist_page';

export default playlistsGatedRoute(Screen);
