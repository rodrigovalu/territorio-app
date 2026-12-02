import { Text } from 'react-native';

import { colors } from '@/theme';

/** Selo dos corredores de demonstração */
export function DemoTag({ small }: { small?: boolean }) {
  return (
    <Text
      accessibilityLabel="corredor de demonstração"
      style={{
        color: colors.mute,
        borderColor: colors.mute,
        borderWidth: 1,
        borderRadius: 4,
        fontSize: small ? 8.5 : 10,
        fontWeight: '800',
        paddingHorizontal: small ? 3 : 4,
        overflow: 'hidden',
        letterSpacing: 0.5,
      }}>
      DEMO
    </Text>
  );
}
