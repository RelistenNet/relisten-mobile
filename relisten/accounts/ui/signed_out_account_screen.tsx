import { useSyncedLibraryDescription } from '@/relisten/feature_gates/playlists_gate';
import { AccountErrorNotice } from '@/relisten/accounts/ui/account_error_notice';
import type { AccountProvider } from '@/relisten/accounts/auth/account_auth_types';
import { ProviderButton } from '@/relisten/accounts/ui/provider_button';
import Flex from '@/relisten/components/flex';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenText } from '@/relisten/components/relisten_text';
import { ScrollView, View } from 'react-native';

type SignedOutAccountScreenProps = {
  /** What signing in is for, when it was asked for by an action. */
  title?: string;
  busy: boolean;
  errorMessage?: string;
  onSignIn: (provider: AccountProvider) => Promise<void>;
  openingProvider: AccountProvider | null;
  /** Shown as Not Now, for the sign-in sheet. */
  onCancel?: () => void;
};

export function SignedOutAccountScreen({
  title = 'Sign in to Relisten',
  busy,
  errorMessage,
  onSignIn,
  openingProvider,
  onCancel,
}: SignedOutAccountScreenProps) {
  const syncedLibrary = useSyncedLibraryDescription();
  return (
    <ScrollView
      className="flex-1 bg-relisten-blue-900"
      contentContainerStyle={{ padding: 24, paddingTop: 40 }}
      keyboardShouldPersistTaps="handled"
    >
      <Flex column>
        <View className="mb-6">
          <RelistenText className="text-3xl font-bold">{title}</RelistenText>
          <RelistenText className="mt-2 text-gray-300">
            Save your {syncedLibrary} to your account and use them on your other devices. Everything
            keeps working on this phone without an account.
          </RelistenText>
        </View>

        {errorMessage && (
          <View className="mb-5">
            <AccountErrorNotice message={errorMessage} />
          </View>
        )}

        <View className="mb-3">
          <ProviderButton
            disabled={busy}
            opening={openingProvider === 'apple'}
            onPress={() => onSignIn('apple')}
            provider="apple"
          />
        </View>
        <ProviderButton
          disabled={busy}
          opening={openingProvider === 'google'}
          onPress={() => onSignIn('google')}
          provider="google"
        />
        {onCancel && (
          <RelistenButton className="mt-6" intent="outline" disabled={busy} onPress={onCancel}>
            Not Now
          </RelistenButton>
        )}
      </Flex>
    </ScrollView>
  );
}
