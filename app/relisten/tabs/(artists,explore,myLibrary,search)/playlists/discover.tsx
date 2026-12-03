import { playlistsGatedRoute } from '@/relisten/feature_gates/playlists_gate';
import Screen from '@/relisten/pages/playlists/discover_playlists_page';

export default playlistsGatedRoute(Screen);
