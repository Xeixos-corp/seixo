import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  Image as SvgImage,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { useAppTheme } from '../theme/ThemeProvider';
import { PEBBLE_OUTLINE } from './SplashOverlay';

const AnimatedRect = Animated.createAnimatedComponent(Rect);

const RING_BLUE = '#378ADD';
const RING_TERRACOTTA = '#CC785C';

type Props = {
  /** The avatar's diameter; the ring is drawn just outside it. */
  size: number;
  /** A notice not yet opened: the ring turns around the pebble. */
  unread: boolean;
};

/**
 * The official Seixo conversation's avatar, made to stand out from people's
 * (Bruno, 2026-12-03): a ring in the badge's blue and the app's terracotta
 * turns around it while a notice is unread, and a glint of light crosses the
 * pebble every few seconds, like a wet stone. Both stop when the phone asks
 * for reduced motion; the ring then stays, still.
 */
export function SeixoAvatar({ size, unread }: Props) {
  const reduceMotion = useReduceMotion();
  const spin = useRef(new Animated.Value(0)).current;
  const glint = useRef(new Animated.Value(0)).current;
  const outer = size + 8;

  useEffect(() => {
    if (!unread || reduceMotion) return;
    spin.setValue(0);
    const loop = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 4000, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [unread, reduceMotion, spin]);

  useEffect(() => {
    if (reduceMotion) return;
    // Not the native driver: it moves views, and this moves inside a drawing.
    glint.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(2500),
        Animated.timing(glint, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
        Animated.timing(glint, { toValue: 0, duration: 0, useNativeDriver: false }),
        Animated.delay(3500),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, glint]);

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  return (
    <View style={{ width: outer, height: outer, alignItems: 'center', justifyContent: 'center' }}>
      {unread ? (
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}>
          <Svg width={outer} height={outer}>
            <Defs>
              <LinearGradient id="seixoRing" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={RING_BLUE} />
                <Stop offset="1" stopColor={RING_TERRACOTTA} />
              </LinearGradient>
            </Defs>
            <Circle cx={outer / 2} cy={outer / 2} r={outer / 2 - 1.5} stroke="url(#seixoRing)" strokeWidth={2.5} fill="none" />
          </Svg>
        </Animated.View>
      ) : null}
      <SeixoStone size={size} glint={reduceMotion ? undefined : glint} />
    </View>
  );
}

/**
 * The app icon's stone by itself, with nothing behind it (Bruno, 2026-12-28:
 * the grey disc it used to sit on read as a photo still missing). Drawn in
 * the launch picture's own pixels, so its outline fits as it does there.
 */
export function SeixoStone({ size, glint }: { size: number; glint?: Animated.Value }) {
  const dark = useAppTheme().colorScheme === 'dark';
  return (
    <Svg width={size} height={size} viewBox="-30 -77 916 916">
      <Defs>
        <ClipPath id="seixoStone">
          <Path d={PEBBLE_OUTLINE} />
        </ClipPath>
        <RadialGradient id="seixoShadow" cx="0.5" cy="0.5" rx="0.5" ry="0.5">
          <Stop offset="0" stopColor="#000000" stopOpacity={dark ? 0.5 : 0.3} />
          <Stop offset="1" stopColor="#000000" stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id="seixoGlint" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
          <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.5} />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Ellipse cx={450} cy={762} rx={340} ry={62} fill="url(#seixoShadow)" />
      <SvgImage href={require('../../assets/seixo-stone.png')} width={856} height={762} />
      {/* A black stone on a dark screen needs its edge drawn to be seen. */}
      {dark ? <Path d={PEBBLE_OUTLINE} fill="none" stroke="#FFFFFF" strokeOpacity={0.28} strokeWidth={14} /> : null}
      {glint ? (
        <G clipPath="url(#seixoStone)">
          <AnimatedRect
            x={glint.interpolate({ inputRange: [0, 1], outputRange: [-520, 1300] })}
            y={-200}
            width={300}
            height={1162}
            fill="url(#seixoGlint)"
            transform="skewX(-22)"
          />
        </G>
      ) : null}
    </Svg>
  );
}

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => alive && setReduce(value));
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}
