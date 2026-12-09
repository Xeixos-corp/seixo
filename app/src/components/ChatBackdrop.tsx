import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Path, Pattern, Rect } from 'react-native-svg';
import { useAppTheme } from '../theme/ThemeProvider';

/**
 * The drawings behind a conversation (Seixo 2.0, Bruno's idea, 2026-12-09).
 *
 * Our own, drawn here as vectors like PebbleMascot, so they belong to Seixo
 * and fit its licence: pebbles for the name, and the things 2.0 is about,
 * a sealed letter, a mailbox, a padlock and a key. Thin lines at low
 * opacity, so messages stay as easy to read as on a plain background; the
 * same ink as secondary text, so it follows light and dark by itself.
 *
 * One 180-unit tile repeated by an SVG pattern: one small drawing however
 * long the conversation, nothing loaded from disk, no build needed.
 * Purely decoration: hidden from screen readers and never catches a touch.
 */
const TILE = 180;

export function ChatBackdrop() {
  const { colors, colorScheme } = useAppTheme();
  // Dark backgrounds need a touch more to show the same amount.
  const opacity = colorScheme === 'dark' ? 0.11 : 0.09;
  const ink = colors.textSecondary;
  const line = {
    stroke: ink,
    strokeWidth: 1.6,
    fill: 'none',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height="100%" opacity={opacity}>
        <Defs>
          <Pattern id="seixoChatDoodles" patternUnits="userSpaceOnUse" width={TILE} height={TILE}>
            {/* A pebble, with its shine. */}
            <G transform="translate(32 30) rotate(-12)">
              <Path {...line} d="M-15,2 C-16,-9 -7,-14 2,-13 C12,-12 16,-6 15,3 C14,11 7,14 -1,14 C-10,14 -14,10 -15,2Z" />
              <Path {...line} d="M-7,-6 Q-3,-9 1,-8" />
            </G>

            {/* A sealed letter. */}
            <G transform="translate(118 30) rotate(8)">
              <Rect {...line} x={-19} y={-12} width={38} height={25} rx={3} />
              <Path {...line} d="M-18,-11 L0,3 L18,-11" />
              <Circle {...line} cx={0} cy={3} r={4} />
            </G>

            {/* A padlock. */}
            <G transform="translate(70 92) rotate(-6)">
              <Path {...line} d="M-6,-3 L-6,-9 C-6,-17 6,-17 6,-9 L6,-3" />
              <Rect {...line} x={-10} y={-3} width={20} height={16} rx={3} />
              <Path {...line} d="M0,3 L0,7" />
            </G>

            {/* A mailbox on its post, flag up. */}
            <G transform="translate(146 104) rotate(5)">
              <Path {...line} d="M-14,6 L-14,-6 C-14,-14 -7,-17 0,-17 L8,-17 C14,-17 16,-12 16,-6 L16,6 Z" />
              <Path {...line} d="M-14,-6 C-14,-14 -6,-14 -6,-6 L-6,6" />
              <Path {...line} d="M10,-12 L10,-24 L17,-21 L10,-18" />
              <Path {...line} d="M1,6 L1,20" />
            </G>

            {/* Two small pebbles together. */}
            <G transform="translate(26 136) rotate(10)">
              <Path {...line} d="M-11,0 C-11,-7 -4,-9 1,-8 C7,-7 9,-3 8,2 C7,7 2,8 -3,8 C-8,8 -11,5 -11,0Z" />
              <Path {...line} d="M10,7 C10,3 14,2 17,2 C21,3 22,6 21,9 C20,12 17,13 14,13 C11,13 10,10 10,7Z" />
            </G>

            {/* A key. */}
            <G transform="translate(104 156) rotate(-24)">
              <Circle {...line} cx={-12} cy={0} r={6} />
              <Path {...line} d="M-6,0 L14,0 M8,0 L8,5 M12,0 L12,4" />
            </G>

            {/* A speech bubble. */}
            <G transform="translate(164 160) rotate(-4)">
              <Path {...line} d="M-12,-9 L10,-9 C13,-9 14,-8 14,-5 L14,3 C14,6 13,7 10,7 L-4,7 L-9,12 L-9,7 L-12,7 C-15,7 -16,6 -16,3 L-16,-5 C-16,-8 -15,-9 -12,-9Z" />
            </G>

            {/* Dots, so the gaps do not look empty. */}
            <Circle cx={78} cy={22} r={1.6} fill={ink} />
            <Circle cx={12} cy={78} r={1.4} fill={ink} />
            <Circle cx={118} cy={72} r={1.2} fill={ink} />
            <Circle cx={56} cy={164} r={1.5} fill={ink} />
            <Circle cx={170} cy={58} r={1.3} fill={ink} />
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#seixoChatDoodles)" />
      </Svg>
    </View>
  );
}
