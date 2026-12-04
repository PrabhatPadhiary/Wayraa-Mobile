import { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

/**
 * The search pill's rolling hint, as on Home: every few seconds the hint
 * slides up and out while the next rises in from below, and the magnifier
 * gives a small tilt as it lands. Still when motion is reduced, or while
 * `paused` (e.g. someone is typing).
 *
 * Every hint is drawn at once, stacked; `hintStyle(i)` places hint i for the
 * current roll, so changing hints is only an animation (nothing re-renders,
 * nothing can flash in between).
 *
 *   const { hintStyle, iconStyle } = useRollingHints(HINTS);
 *   <Animated.View style={iconStyle}><Icon /></Animated.View>
 *   {HINTS.map((h, i) => <Animated.View key={h} style={[slot, hintStyle(i)]}>…)}
 *
 * Keep `hints` the same array between renders (a constant or useMemo).
 */
export default function useRollingHints(hints, { paused = false, every = 3400 } = {}) {
  const reduceMotion = useReducedMotion();
  const roll = useRef(new Animated.Value(0)).current; // hint i sits at i; runs 0 → N, then back to 0
  const step = useRef(0);
  const tilt = useRef(new Animated.Value(0)).current;
  const n = hints.length;

  useEffect(() => {
    if (reduceMotion || paused || n < 2) {
      step.current = 0;
      roll.setValue(0);
      return undefined;
    }
    const timer = setInterval(() => {
      const next = step.current + 1;
      step.current = next % n;
      Animated.timing(roll, {
        toValue: next,
        duration: 560,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        // Past the last hint: back to 0, which looks the same (hint 0).
        if (finished && next === n) roll.setValue(0);
      });
      // The magnifier tilts as the new hint lands: left, a little right, rest.
      Animated.sequence([
        Animated.delay(220),
        Animated.timing(tilt, { toValue: -1, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(tilt, { toValue: 0.5, duration: 160, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.spring(tilt, { toValue: 0, speed: 14, bounciness: 6, useNativeDriver: true }),
      ]).start();
    }, every);
    return () => clearInterval(timer);
  }, [roll, tilt, reduceMotion, paused, n, every]);

  // Where hint i is as the roll moves: rising in from below, shown, leaving
  // upwards. Hint 0 shows at both ends of the roll.
  const hintStyle = (i) => {
    const RISE = 14;
    if (i === 0) {
      return {
        opacity: roll.interpolate({ inputRange: [0, 0.5, n - 0.5, n], outputRange: [1, 0, 0, 1], extrapolate: 'clamp' }),
        transform: [{ translateY: roll.interpolate({ inputRange: [0, 1, n - 1, n], outputRange: [0, -RISE, RISE, 0], extrapolate: 'clamp' }) }],
      };
    }
    return {
      opacity: roll.interpolate({ inputRange: [i - 0.5, i, i + 0.5], outputRange: [0, 1, 0], extrapolate: 'clamp' }),
      transform: [{ translateY: roll.interpolate({ inputRange: [i - 1, i, i + 1], outputRange: [RISE, 0, -RISE], extrapolate: 'clamp' }) }],
    };
  };

  const iconStyle = {
    transform: [{ rotate: tilt.interpolate({ inputRange: [-1, 1], outputRange: ['-16deg', '16deg'] }) }],
  };

  return { hintStyle, iconStyle };
}
