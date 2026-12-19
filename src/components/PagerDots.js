import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated, Easing } from 'react-native';
import { useTheme, themedStyles } from '../context/ThemeContext';

const DOT = 6;          // a full-size dot
const GAP = 5;
const SLOT = DOT + GAP; // each dot's place in the row
const VISIBLE = 5;      // at most this many dots show at once
const SMALL = 0.5;      // edge dot when more photos lie beyond it
const MEDIUM = 0.75;    // the dot next to it
const DURATION = 220;
const EASE = Easing.out(Easing.cubic);

/**
 * Page dots, Instagram style: at most 5 show. When there are more pages,
 * the window of dots slides along as you swipe, and the dot at an edge
 * shrinks to hint there are more beyond it.
 *
 * @param {number} count  number of pages (no dots for 0 or 1)
 * @param {number} index  the page on show
 * @param {object} [style]
 */
export default function PagerDots({ count, index, style }) {
  const styles = useStyles();
  // First dot in the window. Kept across renders so the window only moves
  // when the current dot would reach an edge (as Instagram does).
  const start = useRef(0);
  const maxStart = Math.max(0, count - VISIBLE);
  start.current = Math.min(maxStart, Math.max(0, Math.min(Math.max(start.current, index - (VISIBLE - 2)), index - 1)));
  const first = start.current;

  const shift = useRef(new Animated.Value(-first * SLOT)).current;
  useEffect(() => {
    Animated.timing(shift, { toValue: -first * SLOT, duration: DURATION, easing: EASE, useNativeDriver: true }).start();
  }, [first, shift]);

  if (count <= 1) return null;

  // 5 or fewer pages: every dot full size. More: the dots taper towards a
  // side with more pages beyond it (edge dot smallest, the next one a bit).
  const moreLeft = first > 0;
  const moreRight = first + VISIBLE < count;
  const scaleFor = (i) => {
    if (i < first || i >= first + VISIBLE) return 0; // outside the window
    if (i === index) return 1;
    const pos = i - first;
    if ((pos === 0 && moreLeft) || (pos === VISIBLE - 1 && moreRight)) return SMALL;
    if ((pos === 1 && moreLeft) || (pos === VISIBLE - 2 && moreRight)) return MEDIUM;
    return 1;
  };

  return (
    <View
      style={[styles.window, { width: Math.min(count, VISIBLE) * SLOT }, style]}
      pointerEvents="none"
    >
      <Animated.View style={[styles.row, { transform: [{ translateX: shift }] }]}>
        {Array.from({ length: count }, (_, i) => (
          <Dot key={i} scale={scaleFor(i)} active={i === index} />
        ))}
      </Animated.View>
    </View>
  );
}

function Dot({ scale, active }) {
  const styles = useStyles();
  const s = useRef(new Animated.Value(scale)).current;
  useEffect(() => {
    Animated.timing(s, { toValue: scale, duration: DURATION, easing: EASE, useNativeDriver: true }).start();
  }, [scale, s]);
  return (
    <View style={styles.slot}>
      <Animated.View style={[styles.dot, active && styles.dotOn, { transform: [{ scale: s }] }]} />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  window: {
    overflow: 'hidden',
    height: DOT + 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: DOT + 2,
  },
  slot: {
    width: SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: 'rgba(255,255,255,0.5)',
  },
  dotOn: {
    backgroundColor: COLORS.surface,
  },
}));
