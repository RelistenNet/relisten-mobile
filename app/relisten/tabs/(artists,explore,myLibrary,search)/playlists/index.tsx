import { playlistsGatedRoute } from '@/relisten/feature_gates/playlists_gate';
import Screen from '@/relisten/pages/playlists/playlists_page';

export default playlistsGatedRoute(Screen);
