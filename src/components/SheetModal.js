import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, KeyboardAvoidingView, StyleSheet, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
  Easing,
  runOnJS,
  useReducedMotion,
} from 'react-native-reanimated';
import { SHEET_EASE } from './KeyboardSheet';

const OPEN_MS = 420;
const CLOSE_MS = 260;

/**
 * A Modal for a bottom sheet: the dim behind fades in place while only the
 * sheet slides up (a plain animationType="slide" slides the dim up with it).
 *
 * Takes the place of both the <Modal> and the full-screen backdrop view
 * inside it: give it the backdrop's style. Its backgroundColor becomes the
 * fading dim; the rest (flex, justifyContent...) lays out the sliding part.
 *
 * While closing, it keeps showing what it showed last, so a sheet whose
 * content goes with `visible` (`visible={!!item}`) doesn't empty mid-slide.
 *
 * @param {boolean} visible
 * @param {() => void} onRequestClose  Android back
 * @param {object} style               the backdrop's style
 * @param {'padding'|'height'|'position'} [keyboardBehavior]  lay out as a KeyboardAvoidingView
 * @param {boolean} [gestureRoot]      wrap in a GestureHandlerRootView (sheets with gestures)
 * @param {boolean} [fadeOut]          close by fading in place, not sliding down
 */
export default function SheetModal({ visible, onRequestClose, style, keyboardBehavior, gestureRoot, fadeOut, children }) {
  const reduced = useReducedMotion();
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const t = useSharedValue(0); // 0 closed, 1 open
  const shown = useRef(children);
  if (visible) shown.current = children;

  const onClosed = () => setMounted(false);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      t.value = withTiming(1, { duration: reduced ? 150 : OPEN_MS, easing: SHEET_EASE });
    } else if (mounted) {
      t.value = withTiming(0, { duration: reduced ? 100 : CLOSE_MS, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(onClosed)();
      });
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const { backgroundColor, ...layout } = StyleSheet.flatten(style) || {};

  const dimStyle = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, 0.6], [0, 1], 'clamp') }));
  const slideStyle = useAnimatedStyle(() => (
    reduced || fadeOut
      ? { opacity: t.value }
      : { transform: [{ translateY: (1 - t.value) * height }] }
  ));

  const Body = keyboardBehavior ? KeyboardAvoidingView : View;
  const Root = gestureRoot ? GestureHandlerRootView : React.Fragment;
  const rootProps = gestureRoot ? { style: styles.flex } : {};

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onRequestClose}>
      <Root {...rootProps}>
        <Animated.View pointerEvents="none" style={[styles.fill, { backgroundColor }, dimStyle]} />
        <Animated.View style={[styles.flex, slideStyle]} pointerEvents={visible ? 'auto' : 'none'}>
          <Body style={[styles.flex, layout]} {...(keyboardBehavior ? { behavior: keyboardBehavior } : null)}>
            {visible ? children : shown.current}
          </Body>
        </Animated.View>
      </Root>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
});
