import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
  cancelAnimation,
  useReducedMotion,
} from 'react-native-reanimated';
import { useShake } from './Motion';

export const HOLD_MS = 1200;

/**
 * A button you press and hold to confirm something that can't be undone
 * (delete a trip, leave it). A darker fill sweeps across while you hold;
 * when it reaches the end the phone buzzes and `onConfirm` runs. Let go
 * early and the fill runs back, the button gives a small shake and says
 * "Keep holding" for a moment.
 *
 * Screen readers can't hold, so for them a double tap confirms straight away.
 *
 * Props: label ("Hold to delete"), onConfirm, style (the button's own look:
 * size, colour, radius), textStyle, fillColor.
 */
export default function HoldButton({ label, onConfirm, style, textStyle, fillColor = 'rgba(0,0,0,0.24)', accessibilityLabel }) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const timer = useRef(null);
  const done = useRef(false);
  const [hint, setHint] = useState(false);
  const hintTimer = useRef(null);
  const [shakeStyle, shake] = useShake({ distance: 5, haptic: false });

  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(hintTimer.current); }, []);

  const confirm = () => {
    if (done.current) return;
    done.current = true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onConfirm?.();
  };

  const pressIn = () => {
    if (done.current) return;
    setHint(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    cancelAnimation(progress);
    progress.set(withTiming(1, { duration: HOLD_MS * (1 - progress.get()), easing: Easing.linear }));
    // The timing lives here (not in the animation), so the action runs on JS.
    clearTimeout(timer.current);
    timer.current = setTimeout(confirm, HOLD_MS * (1 - progress.get()));
  };

  const pressOut = () => {
    if (done.current) return;
    clearTimeout(timer.current);
    // Let go too soon: run the fill back and say to keep holding.
    cancelAnimation(progress);
    progress.set(withTiming(0, { duration: reduceMotion ? 0 : 220, easing: Easing.out(Easing.quad) }));
    shake();
    setHint(true);
    clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHint(false), 1400);
  };

  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.value }] }));

  return (
    <Animated.View style={[styles.wrap, shakeStyle]}>
      <Pressable
        style={[style, styles.clip]}
        onPressIn={pressIn}
        onPressOut={pressOut}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || label}
        accessibilityHint="Press and hold to confirm"
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'activate') confirm(); }}
      >
        <Animated.View pointerEvents="none" style={[styles.fill, { backgroundColor: fillColor }, fillStyle]} />
        <View pointerEvents="none" style={styles.labelWrap}>
          <Text style={textStyle} numberOfLines={1} adjustsFontSizeToFit>
            {hint ? 'Keep holding' : label}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'stretch',
  },
  clip: {
    overflow: 'hidden',
  },
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    transformOrigin: 'left',
  },
  labelWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
