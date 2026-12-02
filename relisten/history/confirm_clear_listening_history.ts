import { confirmDestructiveAction } from '@/relisten/components/menus/confirm_destructive_action';
import { lastSignedInUserId } from '@/relisten/accounts/visible_account';
import { clearVisibleHistory } from '@/relisten/history/play_history_rows';
import Realm from 'realm';

export function confirmClearListeningHistory(realm: Realm) {
  // The history on screen now is what gets cleared, even if the account changes meanwhile.
  const owner = lastSignedInUserId(realm);
  confirmDestructiveAction({
    confirmLabel: 'Clear History',
    message:
      'This clears listening history on this device. Plays already saved to your Relisten account stay there.',
    onConfirm: () => clearVisibleHistory(realm, owner),
    title: 'Clear Listening History?',
  });
}
