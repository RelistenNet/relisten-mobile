import type { ComponentProps } from 'react';
import { TextInput } from 'react-native';
import { tw } from '@/relisten/util/tw';

export function RelistenTextInput({ className, ...props }: ComponentProps<typeof TextInput>) {
  return (
    <TextInput
      placeholderTextColor="#9ca3af"
      className={tw('rounded-lg bg-relisten-blue-800 px-3 py-3 text-base text-white', className)}
      {...props}
    />
  );
}
