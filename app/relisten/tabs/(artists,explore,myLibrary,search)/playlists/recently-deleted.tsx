import { playlistsGatedRoute } from '@/relisten/feature_gates/playlists_gate';
import Screen from '@/relisten/pages/playlists/recently_deleted_page';

export default playlistsGatedRoute(Screen);
