import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, AccessibilityInfo } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
  useReducedMotion,
} from 'react-native-reanimated';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { useShake } from './Motion';

const SHOW_MS = 2200;

/**
 * Says why a grey button is grey. Wrap the button; while `reason` is set,
 * tapping it nudges the button and shows the reason in a small bubble
 * ("Pick a place or type a name first") instead of doing nothing.
 * With no reason, the button works as usual and nothing here shows.
 *
 * Props:
 *  - reason     why the button can't be used now, or null when it can
 *  - label      what the button does, for screen readers (defaults to reason)
 *  - placement  'above' (default) or 'below' the button
 *  - align      'center' (default), 'left' or 'right': the bubble's edge
 *               lines up with the button's, for buttons near a screen edge
 *  - style      layout for the wrapper (put the button's flex here)
 *
 * The bubble sits outside the button, so a parent that's drawn after it
 * (e.g. a list below a header button) needs a zIndex to keep it on top.
 */
export default function WhyDisabled({ reason, label, placement = 'above', align = 'center', style, children }) {
  const styles = useStyles();
  const reduceMotion = useReducedMotion();
  const [text, setText] = useState(null);
  const shown = useSharedValue(0);
  const timer = useRef(null);
  // A small "nope" nudge with a light buzz: gentler than a real error.
  const [nudgeStyle, nudge] = useShake({ distance: 5, haptic: 'light' });

  const hide = () => {
    clearTimeout(timer.current);
    shown.set(withTiming(0, { duration: 140, easing: Easing.in(Easing.quad) }));
  };

  // The button came back to life (or went away): no stale explanation.
  useEffect(() => { if (!reason) hide(); }, [reason]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(timer.current), []);

  const explain = () => {
    if (!reason) return;
    nudge();
    AccessibilityInfo.announceForAccessibility(reason);
    setText(reason);
    clearTimeout(timer.current);
    shown.set(withTiming(1, { duration: 170, easing: Easing.out(Easing.cubic) }));
    timer.current = setTimeout(hide, SHOW_MS);
  };

  const above = placement !== 'below';
  const bubbleStyle = useAnimatedStyle(() => {
    const lift = reduceMotion ? 0 : (1 - shown.value) * 6;
    return {
      opacity: shown.value,
      transform: [{ translateY: above ? lift : -lift }, { scale: reduceMotion ? 1 : 0.96 + shown.value * 0.04 }],
    };
  });

  const caretSide = align === 'right' ? { alignSelf: 'flex-end', marginRight: 14 }
    : align === 'left' ? { alignSelf: 'flex-start', marginLeft: 14 }
      : { alignSelf: 'center' };

  return (
    <View style={style}>
      <Animated.View
        style={[styles.fill, nudgeStyle]}
        importantForAccessibility={reason ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={!!reason}
      >
        {children}
      </Animated.View>

      {!!reason && (
        <Pressable
          style={styles.catcher}
          onPress={explain}
          accessibilityRole="button"
          accessibilityLabel={label || reason}
          accessibilityHint={label ? reason : undefined}
          accessibilityState={{ disabled: true }}
        />
      )}

      {!!text && (
        <View
          pointerEvents="none"
          style={[styles.lane, above ? styles.laneAbove : styles.laneBelow, styles[`lane_${align}`] || styles.lane_center]}
        >
          <Animated.View style={[styles.bubbleWrap, bubbleStyle]}>
            {!above && <View style={[styles.caret, styles.caretUp, caretSide]} />}
            <View style={styles.bubble}>
              <Text style={styles.text}>{text}</Text>
            </View>
            {above && <View style={[styles.caret, styles.caretDown, caretSide]} />}
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  fill: {
    flexGrow: 1,
  },
  catcher: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  // A wide, untouchable lane the bubble centres (or edges) itself in, so it
  // can be wider than a small button.
  lane: {
    position: 'absolute',
    zIndex: 20,
    elevation: 20,
  },
  laneAbove: { bottom: '100%', paddingBottom: 8 },
  laneBelow: { top: '100%', paddingTop: 8 },
  lane_center: { left: -160, right: -160, alignItems: 'center' },
  lane_right: { right: 0, left: -320, alignItems: 'flex-end' },
  lane_left: { left: 0, right: -320, alignItems: 'flex-start' },
  bubbleWrap: {
    maxWidth: 260,
  },
  bubble: {
    backgroundColor: COLORS.inkFill,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  text: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
    textAlign: 'center',
  },
  caret: {
    width: 0,
    height: 0,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  caretDown: {
    borderTopWidth: 7,
    borderTopColor: COLORS.textPrimary,
  },
  caretUp: {
    borderBottomWidth: 7,
    borderBottomColor: COLORS.textPrimary,
  },
}));
