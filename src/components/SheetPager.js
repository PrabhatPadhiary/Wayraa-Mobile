import React, { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';

const EASE = Easing.bezier(0.32, 0.72, 0, 1);
const MOVE_MS = 340;
const FADE_MS = 220;
const SHIFT = 56;

// The root view leaves to the left as a panel comes in from the right, and
// comes back from the left when you go back.
function enterFromRight() {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateX: SHIFT }] },
    animations: {
      opacity: withTiming(1, { duration: FADE_MS }),
      transform: [{ translateX: withTiming(0, { duration: MOVE_MS, easing: EASE }) }],
    },
  };
}
function enterFromLeft() {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateX: -SHIFT * 0.6 }] },
    animations: {
      opacity: withTiming(1, { duration: FADE_MS }),
      transform: [{ translateX: withTiming(0, { duration: MOVE_MS, easing: EASE }) }],
    },
  };
}
function exitToLeft() {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateX: 0 }] },
    animations: {
      opacity: withTiming(0, { duration: FADE_MS * 0.8 }),
      transform: [{ translateX: withTiming(-SHIFT * 0.6, { duration: MOVE_MS, easing: EASE }) }],
    },
  };
}
function exitToRight() {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateX: 0 }] },
    animations: {
      opacity: withTiming(0, { duration: FADE_MS * 0.8 }),
      transform: [{ translateX: withTiming(SHIFT, { duration: MOVE_MS, easing: EASE }) }],
    },
  };
}

/**
 * Pages inside one bottom sheet (the main view, then a panel like "Who's
 * sorting it?"): the panel slides in from the right as the main view eases
 * out to the left, back reverses it, and the sheet's height glides between
 * the two, so it reads as one sheet moving on, not a new one.
 *
 * @param {string} viewKey   which page is showing
 * @param {string} [rootKey] the main page (it's the one that goes left)
 * @param {() => void} [onMeasured]  once the first page has its height (start opening the sheet then)
 * @param {object} [frameStyle]  the sheet's height set from outside (e.g. one
 *   height for every page); then the pages keep their own heights and are
 *   clipped to it, and nothing is measured here
 */
export default function SheetPager({ viewKey, rootKey = 'main', onMeasured, frameStyle, children }) {
  const height = useSharedValue(0);
  const measured = useRef(false);
  // The first page just appears (the sheet itself is rising).
  const firstRender = useRef(true);
  useEffect(() => { firstRender.current = false; }, []);

  const frame = useAnimatedStyle(() => ({ height: height.value }));
  const isRoot = viewKey === rootKey;

  return (
    <Animated.View style={[styles.frame, frameStyle || frame]}>
      <Animated.View
        key={viewKey}
        style={styles.page}
        entering={firstRender.current ? undefined : isRoot ? enterFromLeft : enterFromRight}
        exiting={isRoot ? exitToLeft : exitToRight}
        onLayout={frameStyle ? undefined : (e) => {
          const h = e.nativeEvent.layout.height;
          if (!measured.current) {
            measured.current = true;
            height.value = h;
            onMeasured?.();
          } else {
            height.value = withTiming(h, { duration: MOVE_MS, easing: EASE });
          }
        }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
  },
  page: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});
