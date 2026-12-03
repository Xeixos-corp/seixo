import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

/** The app icon's pebble, whole, on grey, for a round avatar. */
export const SEIXO_AVATAR = require('../../assets/seixo-avatar.png');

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
    glint.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(2500),
        Animated.timing(glint, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(glint, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(3500),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, glint]);

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const glintX = glint.interpolate({ inputRange: [0, 1], outputRange: [-size, size] });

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
      <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }}>
        <Image source={SEIXO_AVATAR} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
        {reduceMotion ? null : (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { transform: [{ translateX: glintX }, { rotate: '20deg' }] }]}
          >
            <Svg width={size} height={size}>
              <Defs>
                <LinearGradient id="seixoGlint" x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0.3" stopColor="#FFFFFF" stopOpacity={0} />
                  <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.55} />
                  <Stop offset="0.7" stopColor="#FFFFFF" stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={-size / 2} width={size} height={size * 2} fill="url(#seixoGlint)" />
            </Svg>
          </Animated.View>
        )}
      </View>
    </View>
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
