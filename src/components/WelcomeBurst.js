import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  withSequence,
  interpolate,
  interpolateColor,
  Easing,
  useReducedMotion,
} from 'react-native-reanimated';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

/*
 * Signed in: the button you pressed turns into a tick, then grows until it
 * fills the screen (its colour settling into the app's warm cream as it goes), says "Welcome back, Prabhat", and fades away into the
 * app. The app moves on underneath (onCovered) while the screen is covered,
 * so the change of screen is never seen.
 *
 *   const rect = await measureButton(buttonRef);
 *   playWelcome({ from: rect, color: COLORS.accent, title: welcomeLine(user, 'back'), onCovered })
 *
 * <WelcomeBurstHost /> sits in App.js above the screens (for Welcome, Login,
 * Sign up). A sheet that is its own <Modal> (SignInSheet) renders a
 * <WelcomeBurst> inside itself instead: on iPhone nothing from the app's root
 * can show over an open modal.
 */

const TICK_MS = 360;
const GROW_MS = 520;
const HOLD_MS = 750;
const FADE_MS = 320;
const GROW_EASE = Easing.bezier(0.32, 0.72, 0, 1);

/** A button's place on screen, for `from`. Resolves null if it can't be measured. */
export function measureButton(ref) {
  return new Promise((resolve) => {
    const node = ref?.current;
    if (!node?.measureInWindow) { resolve(null); return; }
    node.measureInWindow((x, y, width, height) => resolve(width ? { x, y, width, height } : null));
  });
}

/** "Welcome back, Prabhat" / "Welcome to Wayraa, Prabhat". */
export function welcomeLine(user, kind = 'back') {
  const full = user?.name || user?.displayName || user?.display_name || '';
  const first = String(full).trim().split(/\s+/)[0];
  if (kind === 'new') return first ? `Welcome to Wayraa, ${first}` : 'Welcome to Wayraa';
  return first ? `Welcome back, ${first}` : 'Welcome back';
}

/**
 * The burst itself: fills its parent (put it last, over everything).
 * @param {{x,y,width,height}|null} from  the button, in window coordinates (null: fades in instead)
 * @param {string} color                  the button's colour
 * @param {string} title                  the line it says
 * @param {() => void} [onCovered]        the screen is covered: move the app on now
 * @param {() => void} [onLeaving]       it starts to fade away
 * @param {() => void} [onDone]           gone again: unmount it
 */
export default function WelcomeBurst({ from, color: colorProp, radius, title, onCovered, onLeaving, onDone }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const color = colorProp ?? COLORS.accent;
  const CREAM = COLORS.backgroundWarm;
  const reduceMotion = useReducedMotion();
  const stage = useRef(null);
  const [box, setBox] = useState(null); // { start, w, h } once measured
  const grow = useSharedValue(0);
  const tick = useSharedValue(0);
  const words = useSharedValue(0);
  const gone = useSharedValue(0);
  const timers = useRef([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn, ms) => { timers.current.push(setTimeout(fn, ms)); };

  const start = (w, h, sx, sy) => {
    const rect = from && !reduceMotion
      ? { x: from.x - sx, y: from.y - sy, width: from.width, height: from.height }
      : null;
    setBox({ rect, w, h });

    if (!rect) {
      // No button to grow from (or reduced motion): just fade the cover in.
      grow.set(1);
      words.set(withTiming(1, { duration: 200 }));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      later(() => onCovered?.(), 220);
      later(() => { onLeaving?.(); gone.set(withTiming(1, { duration: 200 })); }, 220 + HOLD_MS);
      later(() => onDone?.(), 220 + HOLD_MS + 220);
      return;
    }

    // 1. The button shows a tick.
    // 2. It grows to fill the screen; the tick gives way to the words.
    tick.set(withSequence(
      withTiming(1, { duration: 240, easing: Easing.out(Easing.back(1.8)) }),
      withDelay(TICK_MS - 240, withTiming(0, { duration: 160 })),
    ));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    grow.set(withDelay(TICK_MS, withTiming(1, { duration: GROW_MS, easing: GROW_EASE })));
    words.set(withDelay(TICK_MS + GROW_MS * 0.55, withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) })));
    // 3. Covered: the app moves on underneath. 4. Fade away into it.
    later(() => onCovered?.(), TICK_MS + GROW_MS);
    later(() => { onLeaving?.(); gone.set(withTiming(1, { duration: FADE_MS, easing: Easing.in(Easing.quad) })); }, TICK_MS + GROW_MS + HOLD_MS);
    later(() => onDone?.(), TICK_MS + GROW_MS + HOLD_MS + FADE_MS + 20);
  };

  const onLayout = (e) => {
    if (box) return;
    const { width, height } = e.nativeEvent.layout;
    const node = stage.current;
    if (node?.measureInWindow) node.measureInWindow((sx, sy) => start(width, height, sx, sy));
    else start(width, height, 0, 0);
  };

  const rect = box?.rect;
  const shapeStyle = useAnimatedStyle(() => {
    if (!box) return { opacity: 0 };
    if (!rect) return { left: 0, top: 0, width: box.w, height: box.h, borderRadius: 0, backgroundColor: CREAM, opacity: words.value * (1 - gone.value) };
    const p = grow.value;
    return {
      backgroundColor: interpolateColor(p, [0.3, 1], [color, CREAM]),
      left: interpolate(p, [0, 1], [rect.x, 0]),
      top: interpolate(p, [0, 1], [rect.y, 0]),
      width: interpolate(p, [0, 1], [rect.width, box.w]),
      height: interpolate(p, [0, 1], [rect.height, box.h]),
      borderRadius: interpolate(p, [0, 1], [radius ?? rect.height / 2, 0]),
      opacity: 1 - gone.value,
    };
  });
  const tickStyle = useAnimatedStyle(() => ({ opacity: tick.value, transform: [{ scale: 0.4 + tick.value * 0.6 }] }));
  const wordsStyle = useAnimatedStyle(() => ({
    opacity: words.value * (1 - gone.value),
    transform: [{ translateY: (1 - words.value) * 10 }],
  }));

  return (
    <View ref={stage} style={styles.stage} onLayout={onLayout} pointerEvents="auto" accessibilityViewIsModal>
      {!!box && (
        <>
          <Animated.View style={[styles.shape, shapeStyle]}>
            {!!rect && (
              <Animated.View style={tickStyle}>
                <Ionicons name="checkmark" size={26} color={COLORS.white} />
              </Animated.View>
            )}
          </Animated.View>
          <Animated.View style={[styles.words, wordsStyle]} pointerEvents="none">
            <View style={styles.badge}>
              <Ionicons name="checkmark" size={24} color={COLORS.white} />
            </View>
            <Text style={styles.title} accessibilityRole="header" accessibilityLiveRegion="polite">{title}</Text>
          </Animated.View>
        </>
      )}
    </View>
  );
}

// ── The host above the screens ───────────────────────────────────────────

let host = null;

/** Play it over the whole app (from a screen, not from inside a modal). */
export function playWelcome(opts) {
  if (host) host(opts);
  else opts?.onCovered?.();
}

/** Grow from a button (ref) into the welcome, for a signed-in `user`. */
export async function welcomeFrom(ref, { color, user, kind = 'back', onCovered }) {
  const from = await measureButton(ref);
  playWelcome({ from, color, title: welcomeLine(user, kind), onCovered });
}

export function WelcomeBurstHost() {
  const { colors: COLORS } = useTheme();
  const [play, setPlay] = useState(null);
  const count = useRef(0);
  useEffect(() => {
    host = (opts) => { count.current += 1; setPlay({ ...opts, key: count.current }); };
    return () => { host = null; };
  }, []);
  if (!play) return null;
  return (
    <WelcomeBurst
      key={play.key}
      from={play.from}
      color={play.color}
      radius={play.radius}
      title={play.title}
      onCovered={play.onCovered}
      onDone={() => setPlay(null)}
    />
  );
}


const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  stage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 100,
    elevation: 100,
  },
  shape: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  words: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SIZES.spacing_xl || 32,
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    marginBottom: SIZES.spacing_base,
  },
  title: {
    fontSize: SIZES.xxl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
}));
