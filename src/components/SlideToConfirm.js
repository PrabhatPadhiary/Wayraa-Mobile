import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

const HEIGHT = 58;
const PAD = 5;
const KNOB = HEIGHT - PAD * 2;
// How far along the track counts as "done".
const THRESHOLD = 0.82;

/**
 * A pill you drag the knob across to confirm (slide to create).
 * Let go before the end and it springs back. While `busy`, the knob stays
 * at the end with a spinner; when `busy` ends (e.g. an error), it slides home.
 * Screen readers get a plain button (activate = confirm).
 *
 * Props: label (string or node), onConfirm, busy, disabled.
 */
export default function SlideToConfirm({ label, accessibilityLabel, onConfirm, busy = false, disabled = false }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [width, setWidth] = useState(0);
  const max = Math.max(0, width - KNOB - PAD * 2);
  const x = useSharedValue(0);
  const start = useSharedValue(0);
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Done (or failed): back to the start.
  useEffect(() => {
    if (!busy) x.value = withSpring(0, { damping: 20, stiffness: 220 });
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const confirm = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onConfirm?.();
    // Nothing started (a missing field, a sign-in sheet): slide back.
    setTimeout(() => {
      if (!busyRef.current) x.value = withSpring(0, { damping: 20, stiffness: 220 });
    }, 450);
  };
  const tick = () => Haptics.selectionAsync().catch(() => {});

  const pan = usePanGesture({
    enabled: !busy && !disabled && max > 0,
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet';
      start.value = x.value;
      scheduleOnRN(tick);
    },
    onUpdate: (e) => {
      'worklet';
      x.value = Math.min(max, Math.max(0, start.value + e.translationX));
    },
    onDeactivate: (e) => {
      'worklet';
      const flung = e.velocityX > 900 && x.value > max * 0.5;
      if (x.value >= max * THRESHOLD || flung) {
        x.value = withTiming(max, { duration: 140 });
        scheduleOnRN(confirm);
      } else {
        x.value = withSpring(0, { damping: 18, stiffness: 240 });
      }
    },
  });

  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  // The filled part follows the knob.
  // Hidden at rest (no ring round the knob), growing in as it moves.
  const fillStyle = useAnimatedStyle(() => ({
    width: x.value + KNOB + PAD * 2,
    opacity: interpolate(x.value, [0, 12], [0, 1], Extrapolation.CLAMP),
  }));
  const labelStyle = useAnimatedStyle(() => ({
    opacity: max > 0 ? interpolate(x.value, [0, max * 0.6], [1, 0], Extrapolation.CLAMP) : 1,
  }));

  return (
    <View
      style={[styles.track, disabled && styles.disabled]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint="Slide right, or double tap, to confirm"
      accessibilityState={{ busy, disabled }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate' && !busy && !disabled) confirm();
      }}
    >
      <Reanimated.View style={[styles.fill, fillStyle]} />
      <Reanimated.View style={[styles.labelWrap, labelStyle]} pointerEvents="none">
        <Text style={styles.label} numberOfLines={1}>{label}</Text>
        <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.55)" style={styles.chev} />
      </Reanimated.View>
      <GestureDetector gesture={pan}>
        <Reanimated.View style={[styles.knob, knobStyle]} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
          {busy ? (
            <ActivityIndicator color={COLORS.primary} />
          ) : (
            <Ionicons name="arrow-forward" size={20} color={COLORS.primary} />
          )}
        </Reanimated.View>
      </GestureDetector>
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  track: {
    height: HEIGHT,
    borderRadius: HEIGHT / 2,
    backgroundColor: COLORS.primaryFill,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  disabled: {
    opacity: 0.6,
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: HEIGHT / 2,
    backgroundColor: COLORS.accent,
  },
  labelWrap: {
    position: 'absolute',
    left: KNOB + PAD * 2,
    right: SIZES.spacing_lg,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flexShrink: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.85)',
    includeFontPadding: false,
  },
  chev: {
    marginLeft: 2,
  },
  knob: {
    position: 'absolute',
    left: PAD,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
}));
