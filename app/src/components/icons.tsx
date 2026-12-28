import React from 'react';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

type IconProps = { size: number; color: string };

/**
 * The small icons the conversation list needs, drawn with react-native-svg.
 *
 * Not @expo/vector-icons: that library loads its glyphs through expo-font, a
 * native module this app does not include, so it failed to bundle -- and
 * adding expo-font would have meant a new build for two icons.
 * react-native-svg is already compiled in (it draws the QR code).
 */

export function MicIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
      <Rect x={9} y={3} width={6} height={11} rx={3} />
      <Path d="M5 11a7 7 0 0 0 14 0" />
      <Line x1={12} y1={18} x2={12} y2={21} />
    </Svg>
  );
}

export function PeopleIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round">
      <Circle cx={9} cy={8} r={3.5} />
      <Path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <Circle cx={17} cy={9} r={2.5} />
      <Path d="M16 14.2c2.9 0.4 5 2.8 5 5.8" />
    </Svg>
  );
}

/** A bell with a line through it: this conversation does not notify. */
export function BellOffIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <Path d="M13.7 21a2 2 0 0 1-3.4 0" />
      <Line x1={3.5} y1={3.5} x2={20.5} y2={20.5} />
    </Svg>
  );
}

/** The chevron that means "this row opens another screen". */
export function ChevronIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M9 5l7 7-7 7" />
    </Svg>
  );
}

/** A bin: throw this away, as with a recording that should not be sent. */
export function TrashIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 7h16" />
      <Path d="M9 7V4.5h6V7" />
      <Path d="M6 7l1 13h10l1-13" />
      <Line x1={10} y1={11} x2={10} y2={16.5} />
      <Line x1={14} y1={11} x2={14} y2={16.5} />
    </Svg>
  );
}

/** A sheet with a folded corner: a document, either to send or in a message. */
export function FileIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <Path d="M14 3v5h5" />
    </Svg>
  );
}

/** A paperclip: attach something, a photo or a file. */
export function PaperclipIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M20.5 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />
    </Svg>
  );
}

/** A map pin: a place, sent once. */
export function MapPinIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <Circle cx={12} cy={10} r={2.4} />
    </Svg>
  );
}

/** A clipboard: put in what was copied. */
export function PasteIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={5} y={4.5} width={14} height={16.5} rx={2} />
      <Rect x={9} y={3} width={6} height={3.5} rx={1} />
    </Svg>
  );
}

/** A framed landscape: an image, either to send or in a message. */
export function ImageIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={3} y={4} width={18} height={16} rx={2.5} />
      <Circle cx={9} cy={9.5} r={1.6} />
      <Path d="M21 16l-5.2-5.2a1.4 1.4 0 0 0-2 0L5 19.5" />
    </Svg>
  );
}

/** A telephone handset: start a call, answer one. */
export function PhoneIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
    </Svg>
  );
}

/** The handset turned down: hang up, decline. */
export function HangUpIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M3.7 14.9l-1.4-1.4a1.8 1.8 0 0 1 .1-2.6C5 8.6 8.4 7.4 12 7.4s7 1.2 9.6 3.5a1.8 1.8 0 0 1 .1 2.6l-1.4 1.4a1.8 1.8 0 0 1-2.3.2l-1.9-1.3a1.8 1.8 0 0 1-.8-1.5v-1.6a12 12 0 0 0-6.6 0v1.6a1.8 1.8 0 0 1-.8 1.5L6 15.1a1.8 1.8 0 0 1-2.3-.2z" />
    </Svg>
  );
}

/** A loudspeaker with sound waves. */
export function SpeakerIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M11 5L6 9H2v6h4l5 4V5z" />
      <Path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <Path d="M19 5a10 10 0 0 1 0 14" />
    </Svg>
  );
}

/** A microphone with a line through it: muted. */
export function MicOffIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
      <Rect x={9} y={3} width={6} height={11} rx={3} />
      <Path d="M5 11a7 7 0 0 0 14 0" />
      <Line x1={12} y1={18} x2={12} y2={21} />
      <Line x1={3} y1={3} x2={21} y2={21} />
    </Svg>
  );
}

/** Three dots: more actions. */
export function MoreIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Circle cx={5} cy={12} r={1.9} />
      <Circle cx={12} cy={12} r={1.9} />
      <Circle cx={19} cy={12} r={1.9} />
    </Svg>
  );
}

/**
 * The badge beside "Seixo" in its official conversation. Only ever drawn
 * there: the conversation is the app's own, not an account, so no account
 * can carry it (see SeixoNewsRow).
 */
export function VerifiedBadge({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={11} fill={color} />
      <Path d="M7 12.5l3.2 3.2L17 9" stroke="#FFFFFF" strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function SendIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 19V5" />
      <Path d="M6 11l6-6 6 6" />
    </Svg>
  );
}

export function QrIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={4} y={4} width={6} height={6} rx={1} />
      <Rect x={14} y={4} width={6} height={6} rx={1} />
      <Rect x={4} y={14} width={6} height={6} rx={1} />
      <Path d="M14 14h2v2h-2zM18 14h2M14 18v2M18 18h2v2" />
    </Svg>
  );
}

export function SettingsIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={12} cy={12} r={3} />
      <Path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </Svg>
  );
}

export function SmileIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round">
      <Circle cx={12} cy={12} r={9} />
      <Path d="M8.5 14.5c1 1.3 2.2 2 3.5 2s2.5-.7 3.5-2" />
      <Line x1={9} y1={9.5} x2={9} y2={10} />
      <Line x1={15} y1={9.5} x2={15} y2={10} />
    </Svg>
  );
}

/* The long-press message menu (1.21.0): one icon per row, Telegram-like. */

export function ReplyIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M9 7L4 12l5 5" />
      <Path d="M4 12h10a6 6 0 0 1 6 6v1" />
    </Svg>
  );
}

export function ForwardIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M15 7l5 5-5 5" />
      <Path d="M20 12H10a6 6 0 0 0-6 6v1" />
    </Svg>
  );
}

export function ShareIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 15V3M12 3l-4 4M12 3l4 4M8 11H6v10h12V11h-2"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CopyIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={8} y={8} width={12} height={12} rx={2.5} />
      <Path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" />
    </Svg>
  );
}

export function PencilIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5 4 20z" />
      <Path d="M13.5 7l3 3" />
    </Svg>
  );
}

export function SelectIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx={12} cy={12} r={8.5} />
      <Path d="M8.2 12.3l2.6 2.6 5-5.4" />
    </Svg>
  );
}

/** What the server holds: a stack of drives. */
export function ServerIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={4} y={4.5} width={16} height={6.5} rx={2} />
      <Rect x={4} y={13} width={16} height={6.5} rx={2} />
      <Line x1={7.5} y1={7.75} x2={8} y2={7.75} />
      <Line x1={7.5} y1={16.25} x2={8} y2={16.25} />
    </Svg>
  );
}

export function FlagIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 21V4" />
      <Path d="M5 4h11l-2 4 2 4H5" />
    </Svg>
  );
}

/**
 * A letter, for the seal at the top of a one-to-one conversation (2.0).
 * `sealed`: closed, with a wax seal on the flap. Otherwise the flap is open:
 * the old path, where the server sees who sends.
 */
export function SealIcon({ size, color, sealed }: IconProps & { sealed: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={2.5} y={6} width={19} height={13} rx={2} stroke={color} strokeWidth={1.8} fill="none" />
      {sealed ? (
        <>
          <Path d="M3.5 7l8.5 6.5L20.5 7" stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx={12} cy={13.5} r={3.2} fill={color} />
        </>
      ) : (
        <Path d="M3.5 7L12 1.5 20.5 7" stroke={color} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </Svg>
  );
}
