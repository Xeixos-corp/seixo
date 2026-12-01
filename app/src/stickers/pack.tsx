import React from 'react';
import Svg, { Circle, Ellipse, G, Path, Rect, Text as SvgText } from 'react-native-svg';

/**
 * The first sticker pack: the Seixo pebble, grey and without words (Bruno,
 * 2026-12-01), so every sticker reads the same in any language.
 *
 * Drawn here, by us, as vectors: they belong to Seixo and fit its licence,
 * and they stay sharp at any size. Nothing is downloaded: a sticker travels
 * as its id inside the encrypted message ("seixo1/ola"), and each phone
 * draws it from this file. The emoji is what a build without the pack shows
 * instead, as the message text.
 */
export const STICKER_PACK = 'seixo1';

const STONE = '#B4B2A9';
const SHINE = '#D3D1C7';
const INK = '#2C2C2A';
const CHEEK = '#F0997B';
const RED = '#E24B4A';
const BLUE = '#378ADD';
const YELLOW = '#FAC775';
const TERRACOTTA = '#CC785C';

const OUTLINE = 'M-58,10 C-62,-35 -25,-58 8,-55 C45,-52 64,-25 60,12 C57,45 30,60 -2,60 C-38,60 -55,42 -58,10Z';
const BODY = 'M-50,10 C-53,-30 -22,-49 7,-47 C40,-45 55,-22 52,11 C49,40 26,52 -2,52 C-33,52 -48,37 -50,10Z';

const stroke = { stroke: INK, strokeWidth: 3.5, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

/** Two round eyes. */
const dots = (
  <G>
    <Circle cx={-15} cy={2} r={5} fill={INK} />
    <Circle cx={17} cy={2} r={5} fill={INK} />
  </G>
);
/** Eyes closed in a smile. */
const happyEyes = (
  <G>
    <Path d="M-21,2 Q-15,-5 -9,2" {...stroke} />
    <Path d="M11,2 Q17,-5 23,2" {...stroke} />
  </G>
);
const smile = <Path d="M-10,20 Q1,29 12,20" {...stroke} />;
const cheeks = (
  <G>
    <Circle cx={-26} cy={15} r={5} fill={CHEEK} opacity={0.7} />
    <Circle cx={28} cy={15} r={5} fill={CHEEK} opacity={0.7} />
  </G>
);

type Sticker = { id: string; emoji: string; face: React.ReactNode; extra?: React.ReactNode };

export const STICKERS: Sticker[] = [
  {
    id: 'ola',
    emoji: '👋',
    face: <G>{dots}{smile}{cheeks}</G>,
    extra: (
      <G>
        <Path d="M50,-5 Q72,-28 66,-45" stroke={STONE} strokeWidth={10} fill="none" strokeLinecap="round" />
        <Path d="M60,-58 L66,-50 M72,-52 L70,-44 M52,-55 L60,-48" stroke={TERRACOTTA} strokeWidth={3} strokeLinecap="round" />
      </G>
    ),
  },
  {
    id: 'obrigado',
    emoji: '🙏',
    face: <G>{happyEyes}<Path d="M-10,18 Q1,28 12,18" {...stroke} />{cheeks}</G>,
    extra: <Path d="M0,-62 C-8,-74 -24,-66 -14,-54 L0,-42 L14,-54 C24,-66 8,-74 0,-62Z" fill={RED} />,
  },
  {
    id: 'riso',
    emoji: '😂',
    face: (
      <G>
        <Path d="M-22,-2 L-10,4 L-22,9" {...stroke} />
        <Path d="M24,-2 L12,4 L24,9" {...stroke} />
        <Path d="M-14,16 Q1,40 16,16Z" fill={INK} />
        <Path d="M-6,27 Q1,33 8,27" fill={RED} />
      </G>
    ),
    extra: (
      <G>
        <Path d="M-38,-2 Q-42,8 -36,12" stroke={BLUE} strokeWidth={3} fill="none" strokeLinecap="round" />
        <Path d="M40,-2 Q44,8 38,12" stroke={BLUE} strokeWidth={3} fill="none" strokeLinecap="round" />
      </G>
    ),
  },
  {
    id: 'triste',
    emoji: '😢',
    face: (
      <G>
        <Circle cx={-15} cy={4} r={5} fill={INK} />
        <Circle cx={17} cy={4} r={5} fill={INK} />
        <Path d="M-24,-8 L-8,-4 M26,-8 L10,-4" {...stroke} strokeWidth={3} />
        <Path d="M-10,28 Q1,18 12,28" {...stroke} />
        <Path d="M19,12 Q22,22 19,26 Q16,22 19,12Z" fill={BLUE} />
      </G>
    ),
  },
  {
    id: 'ok',
    emoji: '👍',
    face: (
      <G>
        <Circle cx={-15} cy={0} r={5} fill={INK} />
        <Path d="M11,0 Q17,-6 23,0" {...stroke} />
        <Path d="M-10,18 Q4,26 14,16" {...stroke} />
      </G>
    ),
    extra: (
      <G>
        <Rect x={48} y={-10} width={22} height={26} rx={6} fill={STONE} stroke="#FFFFFF" strokeWidth={3} />
        <Rect x={52} y={-30} width={10} height={24} rx={5} fill={STONE} stroke="#FFFFFF" strokeWidth={3} />
      </G>
    ),
  },
  {
    id: 'boa-noite',
    emoji: '😴',
    face: (
      <G>
        <Path d="M-21,4 Q-15,9 -9,4" {...stroke} />
        <Path d="M11,4 Q17,9 23,4" {...stroke} />
        <Circle cx={1} cy={22} r={4} fill={INK} />
      </G>
    ),
    extra: (
      <G>
        <SvgText x={38} y={-30} fontSize={18} fontWeight="bold" fill="#185FA5">z</SvgText>
        <SvgText x={50} y={-44} fontSize={22} fontWeight="bold" fill="#185FA5">z</SvgText>
        <Path d="M-48,-48 A16,16 0 1,0 -30,-30 A12,12 0 1,1 -48,-48Z" fill={YELLOW} />
      </G>
    ),
  },
  {
    id: 'apaixonado',
    emoji: '😍',
    face: (
      <G>
        <Path d="M-15,-2 C-19,-8 -27,-4 -22,2 L-15,9 L-8,2 C-3,-4 -11,-8 -15,-2Z" fill={RED} />
        <Path d="M17,-2 C13,-8 5,-4 10,2 L17,9 L24,2 C29,-4 21,-8 17,-2Z" fill={RED} />
        <Path d="M-10,20 Q1,31 12,20" {...stroke} />
        {cheeks}
      </G>
    ),
  },
  {
    id: 'zangado',
    emoji: '😠',
    face: (
      <G>
        <Path d="M-25,-8 L-8,-1 M27,-8 L10,-1" {...stroke} />
        <Circle cx={-14} cy={6} r={4.5} fill={INK} />
        <Circle cx={16} cy={6} r={4.5} fill={INK} />
        <Path d="M-9,26 Q1,18 11,26" {...stroke} />
      </G>
    ),
    extra: (
      <G>
        <Path d="M-46,-50 Q-52,-58 -46,-66 M-36,-52 Q-42,-60 -36,-68" stroke={STONE} strokeWidth={4} fill="none" strokeLinecap="round" />
        <Path d="M44,-50 Q50,-58 44,-66 M54,-52 Q60,-60 54,-68" stroke={STONE} strokeWidth={4} fill="none" strokeLinecap="round" />
      </G>
    ),
  },
  {
    id: 'surpreso',
    emoji: '😮',
    face: (
      <G>
        <Circle cx={-15} cy={0} r={6} fill="#FFFFFF" stroke={INK} strokeWidth={3} />
        <Circle cx={17} cy={0} r={6} fill="#FFFFFF" stroke={INK} strokeWidth={3} />
        <Circle cx={-15} cy={0} r={2.5} fill={INK} />
        <Circle cx={17} cy={0} r={2.5} fill={INK} />
        <Ellipse cx={1} cy={24} rx={6} ry={8} fill={INK} />
      </G>
    ),
    extra: (
      <G>
        <Path d="M-60,-40 L-52,-30 M-66,-24 L-56,-22 M58,-40 L52,-30 M66,-24 L56,-22" stroke={TERRACOTTA} strokeWidth={3} strokeLinecap="round" />
      </G>
    ),
  },
  {
    id: 'a-pensar',
    emoji: '🤔',
    face: (
      <G>
        <Circle cx={-15} cy={2} r={5} fill={INK} />
        <Circle cx={17} cy={-1} r={5} fill={INK} />
        <Path d="M-22,-12 L-8,-10" {...stroke} strokeWidth={3} />
        <Path d="M-6,22 L12,18" {...stroke} />
      </G>
    ),
    extra: (
      <G>
        <Circle cx={-4} cy={42} r={10} fill={STONE} stroke="#FFFFFF" strokeWidth={3} />
        <Circle cx={48} cy={-46} r={4} fill={SHINE} />
        <Circle cx={58} cy={-58} r={6} fill={SHINE} />
        <Circle cx={72} cy={-72} r={9} fill={SHINE} />
      </G>
    ),
  },
  {
    id: 'festa',
    emoji: '🥳',
    face: <G>{happyEyes}<Path d="M-12,16 Q1,32 14,16Z" fill={INK} />{cheeks}</G>,
    extra: (
      <G>
        <Path d="M-8,-50 L12,-50 L2,-82Z" fill={TERRACOTTA} stroke="#FFFFFF" strokeWidth={3} strokeLinejoin="round" />
        <Circle cx={2} cy={-84} r={5} fill={YELLOW} />
        <Rect x={-58} y={-40} width={6} height={6} fill={BLUE} transform="rotate(20,-55,-37)" />
        <Rect x={50} y={-36} width={6} height={6} fill={RED} transform="rotate(-20,53,-33)" />
        <Rect x={-46} y={-66} width={5} height={5} fill={YELLOW} />
        <Rect x={40} y={-64} width={5} height={5} fill={BLUE} />
      </G>
    ),
  },
  {
    id: 'envergonhado',
    emoji: '😳',
    face: (
      <G>
        <Circle cx={-11} cy={2} r={4.5} fill={INK} />
        <Circle cx={21} cy={2} r={4.5} fill={INK} />
        <Path d="M-4,20 Q4,24 12,20" {...stroke} />
        <Ellipse cx={-26} cy={16} rx={9} ry={6} fill={CHEEK} />
        <Ellipse cx={30} cy={16} rx={9} ry={6} fill={CHEEK} />
      </G>
    ),
    extra: <Path d="M44,-36 Q48,-28 44,-22" stroke={BLUE} strokeWidth={3} fill="none" strokeLinecap="round" />,
  },
  {
    id: 'fixe',
    emoji: '😎',
    face: (
      <G>
        <Path d="M-30,-6 L30,-6" stroke={INK} strokeWidth={4} strokeLinecap="round" />
        <Rect x={-28} y={-6} width={22} height={14} rx={6} fill={INK} />
        <Rect x={6} y={-6} width={22} height={14} rx={6} fill={INK} />
        <Path d="M-6,22 Q4,28 14,20" {...stroke} />
      </G>
    ),
  },
  {
    id: 'beijinho',
    emoji: '😘',
    face: (
      <G>
        <Circle cx={-15} cy={2} r={5} fill={INK} />
        <Path d="M11,2 Q17,-5 23,2" {...stroke} />
        <Path d="M-2,16 Q6,20 0,24 Q6,28 -2,32" {...stroke} strokeWidth={3} />
        {cheeks}
      </G>
    ),
    extra: <Path d="M34,10 C30,4 22,8 27,14 L34,21 L41,14 C46,8 38,4 34,10Z" fill={RED} />,
  },
  {
    id: 'liga-me',
    emoji: '📞',
    face: <G>{dots}<Path d="M-8,20 Q1,26 10,20" {...stroke} />{cheeks}</G>,
    extra: (
      <G>
        <Rect x={44} y={-34} width={20} height={36} rx={5} fill={TERRACOTTA} stroke="#FFFFFF" strokeWidth={3} />
        <Rect x={48} y={-28} width={12} height={20} rx={2} fill="#FFFFFF" />
        <Path d="M70,-40 Q78,-32 70,-24 M76,-46 Q88,-32 76,-18" stroke={TERRACOTTA} strokeWidth={3} fill="none" strokeLinecap="round" />
      </G>
    ),
  },
  {
    id: 'segredo',
    emoji: '🤐',
    face: (
      <G>
        <Path d="M-21,2 Q-15,-3 -9,2" {...stroke} />
        <Path d="M11,2 Q17,-3 23,2" {...stroke} />
        <Path d="M-14,22 L16,22" stroke={INK} strokeWidth={4} strokeLinecap="round" />
        <Path d="M-8,18 L-8,26 M-1,18 L-1,26 M6,18 L6,26 M13,18 L13,26" stroke={INK} strokeWidth={2} strokeLinecap="round" />
      </G>
    ),
    extra: (
      <G>
        <Path d="M41,10 L41,2 A10,10 0 0,1 61,2 L61,10" stroke={TERRACOTTA} strokeWidth={5} fill="none" />
        <Rect x={34} y={10} width={34} height={28} rx={6} fill={TERRACOTTA} stroke="#FFFFFF" strokeWidth={3} />
        <Circle cx={51} cy={23} r={4} fill="#FFFFFF" />
      </G>
    ),
  },
];

const BY_ID = new Map(STICKERS.map((sticker) => [`${STICKER_PACK}/${sticker.id}`, sticker]));

/** Whether this build can draw a sticker id ("seixo1/ola"). */
export function hasSticker(id: string): boolean {
  return BY_ID.has(id);
}

/** The emoji a build without this sticker shows in its place. */
export function stickerEmoji(id: string): string {
  return BY_ID.get(id)?.emoji ?? '🪨';
}

export function StickerView({ id, size = 128 }: { id: string; size?: number }) {
  const sticker = BY_ID.get(id);
  if (!sticker) return null;
  return (
    <Svg width={size} height={size} viewBox="-80 -90 160 160" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={OUTLINE} fill="#FFFFFF" />
      <Path d={BODY} fill={STONE} />
      <Ellipse cx={-20} cy={-25} rx={14} ry={7} fill={SHINE} transform="rotate(-20,-20,-25)" />
      {sticker.face}
      {sticker.extra}
    </Svg>
  );
}
