import React from 'react';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

/**
 * The Seixo mascot: a grey beach pebble with a face (approved by Bruno,
 * 2026-12-01; grey, no text). Shown only where a screen would otherwise be
 * empty, so it gives the app a face without getting in anyone's way; people
 * who use the app every day almost never see it.
 *
 * Drawn here as vectors, by us, so it belongs to Seixo and fits its licence.
 * The same pebble will be the sticker pack.
 */
export type PebbleMood = 'wave' | 'lock' | 'calm' | 'letter';

const BODY = 'M-50,10 C-53,-30 -22,-49 7,-47 C40,-45 55,-22 52,11 C49,40 26,52 -2,52 C-33,52 -48,37 -50,10Z';
const OUTLINE = 'M-58,10 C-62,-35 -25,-58 8,-55 C45,-52 64,-25 60,12 C57,45 30,60 -2,60 C-38,60 -55,42 -58,10Z';
const STONE = '#B4B2A9';
const SHINE = '#D3D1C7';
const INK = '#2C2C2A';
const CHEEK = '#F0997B';

type Props = { mood: PebbleMood; size?: number; accent: string };

export function PebbleMascot({ mood, size = 120, accent }: Props) {
  return (
    <Svg width={size} height={size * 0.95} viewBox="-80 -78 160 152" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={OUTLINE} fill="#FFFFFF" />
      <Path d={BODY} fill={STONE} />
      <Ellipse cx={-20} cy={-25} rx={14} ry={7} fill={SHINE} transform="rotate(-20,-20,-25)" />
      {mood === 'calm' ? (
        <G>
          <Path d="M-21,2 Q-15,6 -9,2" stroke={INK} strokeWidth={3.5} fill="none" strokeLinecap="round" />
          <Path d="M11,2 Q17,6 23,2" stroke={INK} strokeWidth={3.5} fill="none" strokeLinecap="round" />
        </G>
      ) : mood === 'lock' ? (
        <G>
          <Path d="M-21,2 Q-15,-5 -9,2" stroke={INK} strokeWidth={3.5} fill="none" strokeLinecap="round" />
          <Path d="M11,2 Q17,-5 23,2" stroke={INK} strokeWidth={3.5} fill="none" strokeLinecap="round" />
        </G>
      ) : (
        <G>
          <Circle cx={-15} cy={2} r={5} fill={INK} />
          <Circle cx={17} cy={2} r={5} fill={INK} />
        </G>
      )}
      <Path d="M-10,20 Q1,29 12,20" stroke={INK} strokeWidth={3.5} fill="none" strokeLinecap="round" />
      <Circle cx={-26} cy={15} r={5} fill={CHEEK} opacity={0.7} />
      <Circle cx={28} cy={15} r={5} fill={CHEEK} opacity={0.7} />

      {mood === 'wave' ? (
        <G>
          <Path d="M50,-5 Q72,-28 66,-45" stroke={STONE} strokeWidth={10} fill="none" strokeLinecap="round" />
          <Path d="M60,-58 L66,-50 M72,-52 L70,-44 M52,-55 L60,-48" stroke={accent} strokeWidth={3} strokeLinecap="round" />
        </G>
      ) : null}
      {mood === 'lock' ? (
        <G>
          <Path d="M41,10 L41,2 A10,10 0 0,1 61,2 L61,10" stroke={accent} strokeWidth={5} fill="none" />
          <Rect x={34} y={10} width={34} height={28} rx={6} fill={accent} stroke="#FFFFFF" strokeWidth={3} />
          <Circle cx={51} cy={23} r={4} fill="#FFFFFF" />
        </G>
      ) : null}
      {mood === 'letter' ? (
        <G>
          <Rect x={30} y={8} width={40} height={28} rx={4} fill="#FFFFFF" stroke={accent} strokeWidth={3} />
          <Path d="M31,10 L50,25 L69,10" stroke={accent} strokeWidth={3} fill="none" strokeLinejoin="round" />
        </G>
      ) : null}
    </Svg>
  );
}
