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
        // In dark mode a black stone on a dark background needs a faint glow
        // to be seen at all.
        style={
          colorScheme === 'dark'
            ? { shadowColor: '#FFFFFF', shadowOpacity: 0.5, shadowRadius: 1.5, shadowOffset: { width: 0, height: 0 } }
            : null
        }
      >
        <Image source={require('../../assets/splash-pebble.png')} style={{ width, height: size }} />
      </View>
    </Pressable>
  );
}
