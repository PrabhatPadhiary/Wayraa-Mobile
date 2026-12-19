import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  interpolateColor,
  Easing,
  useReducedMotion,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useTheme, themedStyles } from '../context/ThemeContext';

/*
 * Motion for the Budget tab.
 *
 *  - useCountUp(value)  a number that counts to its new value (the "₹X spent"
 *    figure), from 0 the first time when `fromZero`.
 *  - BudgetBar          the budget bar. It grows to the new share of the
 *    budget; past 100% the budget part fills the bar, then the overspend
 *    pushes in from the right in dark red as the budget mark slides left
 *    (one continuous motion, so you see by how much). Crossing the budget
 *    because of a change gives a warning tick.
 *  - CategoryBar        one "Where it's going" bar, growing to its share.
 *
 * With reduced motion everything is shown at its value straight away.
 */

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
// The tab opening: slower, and slowing right down as it reaches the number.
const EASE_OUT_SLOW = Easing.bezier(0.16, 1, 0.3, 1);
export const INTRO_MS = 1400;
const GREEN = '#327956';
const ORANGE = '#C94016';
const OVER_RED = '#7A1D16'; // past the budget: a much darker red
const GAP = 3; // the budget line between "the budget" and "past it"

/**
 * `value`, counting (ease-out) from where it was, or from 0 when `fromZero`.
 * `slowEnd`: a stronger ease-out (quint), so the last stretch creeps in.
 */
export function useCountUp(value, { fromZero = false, duration = 650, delay = 0, slowEnd = false } = {}) {
  const reduced = useReducedMotion();
  const target = Number(value) || 0;
  const [shown, setShown] = useState(fromZero && !reduced ? 0 : target);
  const current = useRef(fromZero && !reduced ? 0 : target);
  useEffect(() => {
    const from = current.current;
    if (reduced || from === target) {
      current.current = target;
      setShown(target);
      return undefined;
    }
    let frame = null;
    let started = null;
    const tick = (now) => {
      if (started == null) started = now;
      const p = Math.min(1, (now - started) / duration);
      const eased = 1 - (1 - p) ** (slowEnd ? 5 : 3);
      const mid = from + (target - from) * eased;
      // Whole numbers count in whole steps (no paise flickering past).
      const v = p >= 1 ? target : Number.isInteger(target) ? Math.round(mid) : mid;
      current.current = v;
      setShown(v);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    const timer = setTimeout(() => { frame = requestAnimationFrame(tick); }, delay);
    return () => {
      clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [target, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  return shown;
}

/**
 * @param {number} ratio      spent ÷ budget (1.3 = 30% over)
 * @param {boolean} fromZero  grow from empty (the tab opening)
 */
export function BudgetBar({ ratio, fromZero = false, style }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const r = useSharedValue(fromZero ? 0 : ratio);
  const last = useRef(fromZero ? null : ratio);
  useEffect(() => {
    const prev = last.current;
    last.current = ratio;
    // A change (not the tab opening) that took it over the budget.
    if (prev != null && prev < 1 && ratio >= 1) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    }
    const opening = prev == null;
    r.value = withDelay(opening ? 150 : 0, withTiming(ratio, {
      duration: opening ? INTRO_MS : 600,
      easing: opening ? EASE_OUT_SLOW : EASE_OUT,
    }));
  }, [ratio]); // eslint-disable-line react-hooks/exhaustive-deps

  // The track's width: the parts are full-width strips slid into place
  // (transforms only). Animating their widths redid the screen's layout every
  // frame, which on Android made the whole screen flicker as the bar went
  // past the budget.
  const tw = useSharedValue(0);
  // Up to the budget: a share of the bar. Past it: the budget's share of all
  // that's been spent, so the overspend gets the rest.
  const budgetPart = useAnimatedStyle(() => {
    const v = Math.max(0, r.value);
    const f = v <= 1 ? v : 1 / v;
    return {
      opacity: tw.value > 0 ? 1 : 0, // hidden until the track's measured
      transform: [{ translateX: -(1 - f) * tw.value }],
      backgroundColor: interpolateColor(v, [0.7, 0.8, 0.92, 1], [GREEN, ORANGE, ORANGE, COLORS.error]),
    };
  });
  // The budget line, then what went past it, just after the budget's part.
  const gap = useAnimatedStyle(() => {
    const v = r.value;
    return {
      opacity: v > 1 && tw.value > 0 ? 1 : 0,
      transform: [{ translateX: v > 1 ? tw.value / v : tw.value }],
    };
  });
  const extraPart = useAnimatedStyle(() => {
    const v = r.value;
    return {
      opacity: v > 1 && tw.value > 0 ? 1 : 0,
      transform: [{ translateX: v > 1 ? tw.value / v + GAP : tw.value }],
    };
  });

  return (
    <View style={[styles.track, style]} onLayout={(e) => { tw.value = e.nativeEvent.layout.width; }}>
      <Animated.View style={[styles.strip, budgetPart]} />
      <Animated.View style={[styles.gap, gap]} />
      <Animated.View style={[styles.strip, styles.extra, extraPart]} />
    </View>
  );
}

/**
 * @param {number} share      0..1 of all spending
 * @param {boolean} fromZero  grow from empty (the tab opening, or a new row)
 * @param {number} delay      ms before it grows (rows one after another)
 */
export function CategoryBar({ share, color, fromZero = false, delay = 0 }) {
  const styles = useStyles();
  const w = useSharedValue(fromZero ? 0 : share);
  const opened = useRef(false);
  useEffect(() => {
    const first = !opened.current;
    opened.current = true;
    // Opening (with a delay): as slow as the budget bar.
    const opening = first && delay > 0;
    w.value = withDelay(first ? delay : 0, withTiming(share, {
      duration: opening ? INTRO_MS - 200 : first ? 700 : 500,
      easing: opening ? EASE_OUT_SLOW : EASE_OUT,
    }));
  }, [share]); // eslint-disable-line react-hooks/exhaustive-deps
  // Slid in rather than widened (see BudgetBar).
  const tw = useSharedValue(0);
  const bar = useAnimatedStyle(() => ({
    opacity: tw.value > 0 ? 1 : 0,
    transform: [{ translateX: -(1 - Math.min(1, Math.max(0, w.value))) * tw.value }],
  }));
  return (
    <View style={styles.breakTrack} onLayout={(e) => { tw.value = e.nativeEvent.layout.width; }}>
      <Animated.View style={[styles.breakBar, { backgroundColor: color }, bar]} />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  track: {
    height: 10,
    borderRadius: 5,
    overflow: 'hidden',
    backgroundColor: COLORS.borderLight,
  },
  strip: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    borderRadius: 5,
  },
  gap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: GAP,
    backgroundColor: COLORS.surface,
  },
  extra: {
    backgroundColor: OVER_RED,
  },
  breakTrack: {
    height: 6,
    marginTop: 5,
    borderRadius: 3,
    backgroundColor: COLORS.borderLight,
    overflow: 'hidden',
  },
  breakBar: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    borderRadius: 3,
  },
}));
