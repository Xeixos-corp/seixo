import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, useColorScheme, View } from 'react-native';
import Svg, {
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

// The app's own backgrounds (theme/palette.ts), so the launch screen hands
// over to the conversation list without a change of colour. The native
// splash (expo-splash-screen in app.json) uses the same two colours and
// assets/splash-launch(-dark).png, which are this drawing before the light
// moves (stone, shadow, dark rim) at imageWidth = PEBBLE_WIDTH: change one
// and the other must follow, or the handover shows as a jump. It
// follows the system's light or dark mode, as the native screen can only do.
const BACKGROUND = { light: '#F5F1EC', dark: '#262624' };
const NAME_COLOR = { light: '#2B2A27', dark: '#F2EFE9' };
// The stone of the app icon itself, cut out of assets/splash-icon.png without
// its tile and its shadow (856 x 762 px), its grain softened so it reads as
// polished: Bruno wanted the same stone, black, not a redrawing of it.
const SOURCE_WIDTH = 856;
const SOURCE_HEIGHT = 762;
// Room above and below the stone, in the picture's pixels, for the shadow it
// rests on. The same above as below, so the stone stays at the centre where
// the native splash draws it.
const SHADOW_ROOM = 110;
const PEBBLE_WIDTH = 150;
const PEBBLE_HEIGHT = Math.round((PEBBLE_WIDTH * SOURCE_HEIGHT) / SOURCE_WIDTH);
const BOX_HEIGHT = Math.round((PEBBLE_WIDTH * (SOURCE_HEIGHT + 2 * SHADOW_ROOM)) / SOURCE_WIDTH);

// The stone's outline in the picture's pixels, traced when it was cut out:
// the light is clipped to it, so it crosses the stone and never the background.
export const PEBBLE_OUTLINE =
  'M849.7 421.0L847.7 435.7L845.2 450.2L842.4 464.7L839.1 478.9L835.4 493.0L831.1 506.9L826.2 520.5L820.9 533.9L815.1 547.1L808.9 560.0L802.3 572.6L795.3 585.0L787.7 596.9L779.7 608.6L771.3 619.8L762.5 630.7L753.5 641.2L744.2 651.4L734.7 661.4L724.7 670.8L714.4 679.8L703.6 688.1L692.7 696.1L681.3 703.4L669.8 710.3L657.9 716.6L646.0 722.5L634.0 727.8L621.9 732.9L609.6 737.3L597.5 741.6L585.2 745.4L572.7 748.3L560.3 750.8L547.8 752.9L535.5 754.9L523.1 756.3L510.9 757.6L498.7 758.3L486.5 758.7L474.5 758.6L462.5 758.3L450.5 757.7L438.7 756.5L427.0 755.2L415.4 753.8L403.9 752.0L392.4 750.1L381.0 748.0L369.7 745.7L358.6 742.9L347.5 739.7L336.6 736.3L325.7 732.6L314.8 729.2L303.9 725.6L293.0 721.9L282.2 717.8L271.5 713.4L260.9 708.8L250.1 704.0L239.5 699.0L228.8 693.8L218.1 688.3L207.5 682.6L196.8 676.6L186.4 670.2L175.9 663.5L165.5 656.5L155.1 649.2L144.7 641.5L134.4 633.6L124.2 625.3L114.1 616.5L104.3 607.3L94.6 597.8L85.1 587.8L76.0 577.3L67.1 566.4L58.7 555.0L50.6 543.3L43.0 531.1L35.7 518.6L29.1 505.6L23.0 492.2L17.7 478.5L12.9 464.5L9.1 450.2L6.1 435.7L4.1 421.0L2.8 406.2L2.5 391.3L3.0 376.4L4.4 361.6L6.7 346.9L9.7 332.3L13.3 317.9L17.8 303.7L22.9 289.7L28.7 276.0L34.9 262.6L41.8 249.5L49.3 236.8L57.4 224.5L65.9 212.5L74.7 200.9L83.9 189.6L93.7 178.9L103.9 168.6L114.2 158.5L124.7 148.8L135.5 139.5L146.5 130.5L157.7 121.9L169.1 113.6L180.6 105.6L192.3 98.0L204.2 90.6L216.1 83.5L228.2 76.6L240.4 70.0L252.7 63.7L265.3 57.8L278.0 52.2L290.8 46.7L303.6 41.3L316.7 36.5L330.0 31.8L343.3 27.4L356.9 23.3L370.6 19.6L384.5 16.3L398.5 13.4L412.7 10.7L427.0 8.3L441.5 6.2L456.1 4.7L470.9 3.5L485.8 2.8L500.7 2.9L515.8 3.3L530.8 4.6L545.9 6.4L561.0 8.7L576.0 11.6L590.9 15.2L605.8 19.5L620.4 24.5L634.9 30.0L649.2 36.1L663.2 43.0L676.9 50.5L690.2 58.7L703.2 67.5L715.7 76.9L727.7 87.1L738.9 98.0L749.7 109.4L760.0 121.2L769.7 133.4L779.0 146.0L787.9 158.8L796.1 172.0L803.8 185.6L810.9 199.4L817.6 213.3L823.7 227.5L829.2 241.9L833.9 256.6L838.0 271.4L841.8 286.2L844.9 301.2L847.5 316.2L849.4 331.2L851.0 346.2L852.0 361.3L852.3 376.3L852.0 391.3L851.1 406.2Z';

// Where the band of light starts and ends, in the picture's pixels.
const SHINE_FROM = -520;
// The band leans (skewX), so its foot trails its top by about 310 px: it has
// to run past the right edge by that much to leave the stone entirely.
const SHINE_TO = 1300;
const SHINE_DELAY_MS = 120;
const SHINE_MS = 560;

const AnimatedRect = Animated.createAnimatedComponent(Rect);

/**
 * The launch screen: the pebble alone, with a band of light crossing it
 * once, as a polished stone catches the light (2.0.x, Bruno's choice over a
 * pebble dropping into water). Then it fades into the app.
 *
 * Two layers, as before: the native splash is a still image and appears
 * before any JavaScript runs; this one takes over in the same place and
 * moves. Short on purpose (the whole thing is under a second, less than the
 * still screen it replaces), and with Reduce Motion on the light does not
 * cross: the pebble simply fades.
 *
 * Self-contained: no theme store, no translations. It is on screen exactly
 * when those may not be ready, and "Seixo" is a name, not translated.
 */
export function SplashOverlay({ visible }: { visible: boolean }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const opacity = useRef(new Animated.Value(1)).current;
  const shineX = useRef(new Animated.Value(SHINE_FROM)).current;
  // Kept mounted through the fade, then removed entirely so it can never
  // intercept a touch meant for the app underneath.
  const [mounted, setMounted] = useState(true);

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled || reduce) return;
        // Not the native driver: it does not drive SVG attributes, and this
        // runs for half a second while nothing else is on screen.
        Animated.timing(shineX, {
          toValue: SHINE_TO,
          duration: SHINE_MS,
          delay: SHINE_DELAY_MS,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: false,
        }).start();
      });
    return () => {
      cancelled = true;
    };
  }, [shineX]);

  useEffect(() => {
    if (visible) return;
    Animated.timing(opacity, {
      toValue: 0,
      duration: 240,
      useNativeDriver: true,
    }).start(() => setMounted(false));
  }, [visible, opacity]);

  if (!mounted) return null;

  const dark = scheme === 'dark';
  return (
    <Animated.View
      style={[styles.container, { backgroundColor: BACKGROUND[scheme], opacity }]}
      // Swallows taps while it is up, and lets them through once it starts
      // fading -- a tap during the fade is aimed at the app, not at this.
      pointerEvents={visible ? 'auto' : 'none'}
    >
      <View accessible accessibilityLabel="Seixo">
        <Svg
          width={PEBBLE_WIDTH}
          height={BOX_HEIGHT}
          viewBox={`0 ${-SHADOW_ROOM} ${SOURCE_WIDTH} ${SOURCE_HEIGHT + 2 * SHADOW_ROOM}`}
        >
          <Defs>
            <ClipPath id="pebbleClip">
              <Path d={PEBBLE_OUTLINE} />
            </ClipPath>
            <RadialGradient id="restShadow" cx="0.5" cy="0.5" rx="0.5" ry="0.5">
              <Stop offset="0" stopColor="#000000" stopOpacity={dark ? 0.55 : 0.26} />
              <Stop offset="1" stopColor="#000000" stopOpacity={0} />
            </RadialGradient>
            {/* Soft on both sides, as a reflection is: a hard-edged band
                reads as a stripe painted on the stone. */}
            <LinearGradient id="shineFade" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
              <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={dark ? 0.4 : 0.5} />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {/* The shadow it rests on, so it sits on the screen rather than
              being stuck to it. */}
          <Ellipse
            cx={SOURCE_WIDTH * 0.5}
            cy={SOURCE_HEIGHT + 18}
            rx={SOURCE_WIDTH * 0.42}
            ry={62}
            fill="url(#restShadow)"
          />
          <SvgImage
            href={require('../../assets/splash-pebble.png')}
            width={SOURCE_WIDTH}
            height={SOURCE_HEIGHT}
          />
          {/* In dark mode a black stone fades into the background: a faint
              rim of light keeps its outline. */}
          {dark ? (
            <Path d={PEBBLE_OUTLINE} fill="none" stroke="#FFFFFF" strokeOpacity={0.16} strokeWidth={5} />
          ) : null}
          <G clipPath="url(#pebbleClip)">
            <AnimatedRect
              x={shineX}
              y={-200}
              width={240}
              height={SOURCE_HEIGHT + 400}
              fill="url(#shineFade)"
              transform="skewX(-22)"
            />
          </G>
        </Svg>
      </View>
      <Text style={[styles.name, { color: NAME_COLOR[scheme] }]}>Seixo</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Absolutely positioned rather than laid out under the pebble: a name in
  // normal flow would push the pebble up off the centre, and that offset
  // from where the native splash drew it would read as a jump.
  name: {
    position: 'absolute',
    top: '50%',
    // Below the shadow as well as the stone.
    marginTop: PEBBLE_HEIGHT / 2 + 34,
    fontSize: 24,
    fontWeight: '600',
    letterSpacing: 1,
  },
});
