import { playlistsGatedRoute } from '@/relisten/feature_gates/playlists_gate';
import Screen from '@/relisten/playlists/ui/report_playlist_sheet';

export default playlistsGatedRoute(Screen);
