import { playlistsGatedRoute } from '@/relisten/feature_gates/playlists_gate';
import Screen from '@/relisten/playlists/guide/guide_text_editor';

export default playlistsGatedRoute(Screen);
