import React, { useEffect, useRef } from 'react';
import { StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  Easing,
  useReducedMotion,
} from 'react-native-reanimated';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { useBottomBar } from '../context/BottomBarContext';
import useFloatingBarBottom from '../hooks/useFloatingBarBottom';

const SIZE = 58;
const BAR_HEIGHT = 64;

/**
 * A round + in the bottom-right corner, sitting just above the floating tab
 * bar. When the bar slides away (scrolling down) it drops to the corner, and
 * rises again with the bar. Dips on press.
 *
 * `onPress({ cx, cy, r })`: where the button is on screen (window
 * coordinates), so what it opens can grow out of it.
 */
export default function FloatingAddButton({ onPress, accessibilityLabel = 'Add' }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { hidden } = useBottomBar();
  const barBottom = useFloatingBarBottom();
  const reduced = useReducedMotion();
  const raised = barBottom + BAR_HEIGHT + SIZES.spacing_md;
  const lowered = barBottom;
  const lift = useSharedValue(hidden ? 0 : 1);
  const press = useSharedValue(1);
  const ref = useRef(null);

  useEffect(() => {
    lift.value = reduced
      ? (hidden ? 0 : 1)
      : withTiming(hidden ? 0 : 1, {
        duration: hidden ? 260 : 320,
        easing: hidden ? Easing.in(Easing.cubic) : Easing.out(Easing.cubic),
      });
  }, [hidden, reduced]); // eslint-disable-line react-hooks/exhaustive-deps

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateY: (raised - lowered) * (1 - lift.value) },
      { scale: press.value },
    ],
  }));

  return (
    <Animated.View ref={ref} style={[styles.wrap, { bottom: raised }, style]}>
      <Pressable
        style={styles.button}
        onPressIn={() => { press.value = withTiming(0.92, { duration: 100, easing: Easing.out(Easing.quad) }); }}
        onPressOut={() => { press.value = withSpring(1, { damping: 12, stiffness: 300 }); }}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          // The centre (unaffected by the press dip) and the resting radius.
          const node = ref.current;
          if (!node?.measureInWindow) {
            onPress?.(null);
            return;
          }
          node.measureInWindow((x, y, w, h) => {
            onPress?.(w ? { cx: x + w / 2, cy: y + h / 2, r: SIZE / 2 } : null);
          });
        }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        <Ionicons name="add" size={30} color={COLORS.white} />
      </Pressable>
    </Animated.View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: SIZES.spacing_lg,
    zIndex: 25,
    elevation: 8,
    borderRadius: SIZE / 2,
    shadowColor: '#2B3F51',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
  },
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    backgroundColor: COLORS.accentDeep, // the app's orange
    justifyContent: 'center',
    alignItems: 'center',
  },
}));
