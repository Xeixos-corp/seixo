import React from 'react';
import { Alert, Image, Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useIsPioneer } from '../pioneers/pioneers';
import { useAppTheme } from '../theme/ThemeProvider';

type Props = {
  userId: string | null | undefined;
  /** Height in points; the stone keeps the icon's proportions. */
  size?: number;
};

/**
 * The Pioneiro badge beside a name (2.1.0): the stone of the app icon, small.
 * Draws nothing for anyone not on the signed list (pioneers/pioneers.ts).
 *
 * Tapping it says what it means, so it is never a mystery symbol, and the
 * badge is documented where anyone, App Review included, can see it.
 */
export function PioneerStone({ userId, size = 14 }: Props) {
  const { t } = useTranslation();
  const { colorScheme } = useAppTheme();
  const isPioneer = useIsPioneer(userId);
  if (!isPioneer) return null;
  const width = Math.round((size * 856) / 762);
  return (
    <Pressable
      onPress={() => Alert.alert(t('pioneer.title'), t('pioneer.body'))}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={t('pioneer.title')}
    >
      <View
        pointerEvents="none"
        // Dark mode: a faint glow, or a black stone on a dark background is
        // barely seen. Light mode: a soft shadow below instead, as the stone
        // rests on one on the launch screen (Bruno, 2026-12-11).
        style={
          colorScheme === 'dark'
            ? { shadowColor: '#FFFFFF', shadowOpacity: 0.5, shadowRadius: 1.5, shadowOffset: { width: 0, height: 0 } }
            : { shadowColor: '#000000', shadowOpacity: 0.3, shadowRadius: 1.5, shadowOffset: { width: 0, height: 1 } }
        }
      >
        <Image source={require('../../assets/splash-pebble.png')} style={{ width, height: size }} />
      </View>
    </Pressable>
  );
}
