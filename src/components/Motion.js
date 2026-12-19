import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Pressable, View, Text, ActivityIndicator } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useTheme, themedStyles } from '../context/ThemeContext';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSequence,
  withSpring,
  withDelay,
  Easing,
  useReducedMotion,
  cubicBezier,
  interpolate,
} from 'react-native-reanimated';

/*
 * Small, shared bits of motion. Each one answers a moment rather than
 * decorating: a tap that took, a friend's new row, a group finished.
 * All of them stay still when the phone asks for reduced motion.
 */

/**
 * Pops its child when `active` turns on (a tick, a heart): a quick dip to
 * 85%, then a springy return. Nothing on first render or when turning off.
 */
export function PopOnTrue({ active, children, style }) {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const was = useRef(active);
  useEffect(() => {
    if (active && !was.current && !reduceMotion) {
      scale.value = withSequence(
        withTiming(0.85, { duration: 80, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 9, stiffness: 320, mass: 0.6 }),
      );
    }
    was.current = active;
  }, [active, reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/**
 * The heart on a like / favourite button: when it turns on, it springs up
 * past full size and settles, a thin ring bursts out of it and fades, and
 * the phone gives a light tap. Turning off is quiet. Nothing on first show.
 * Reduced motion: just the tap.
 *
 * @param {boolean} liked
 * @param {number} size     the icon's size (the ring is drawn around it)
 * @param {string} [color]  the ring's colour (the liked heart's)
 * @param {boolean} [buzz]  false where the button already taps the phone
 */
export function HeartPop({ liked, size, color = '#E05024', buzz = true, children, style }) {
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const ring = useSharedValue(0); // 0 → 1 as the ring grows
  const ringOn = useSharedValue(0); // the ring's opacity
  const was = useRef(liked);
  useEffect(() => {
    if (liked && !was.current) {
      if (buzz) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      if (!reduceMotion) {
        scale.set(withSequence(
          withTiming(1.32, { duration: 110, easing: Easing.out(Easing.quad) }),
          withSpring(1, { damping: 8, stiffness: 320, mass: 0.6 }),
        ));
        ring.set(0);
        ringOn.set(0.55);
        ring.set(withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }));
        ringOn.set(withTiming(0, { duration: 420, easing: Easing.in(Easing.quad) }));
      }
    }
    was.current = liked;
  }, [liked, reduceMotion, buzz]); // eslint-disable-line react-hooks/exhaustive-deps
  const heartStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const d = size * 1.9;
  const ringStyle = useAnimatedStyle(() => ({
    opacity: ringOn.value,
    transform: [{ scale: 0.45 + ring.value * 0.85 }],
  }));
  return (
    <View style={[{ width: size, height: size }, style]}>
      <Animated.View
        pointerEvents="none"
        style={[heartStyles.ring, { width: d, height: d, borderRadius: d / 2, left: (size - d) / 2, top: (size - d) / 2, borderColor: color }, ringStyle]}
      />
      <Animated.View style={heartStyle}>{children}</Animated.View>
    </View>
  );
}

const heartStyles = StyleSheet.create({
  ring: {
    position: 'absolute',
    borderWidth: 2,
    opacity: 0,
  },
});

/**
 * Which rows just arrived from someone else (a live update), for a moment.
 *
 * Rows that appear after `liveKey` bumps (a friend changed the trip) are
 * "fresh" for ~1.2s; rows you add yourself, and the first load, are not.
 *
 * @param {object[]} items
 * @param {number} liveKey  bumps on each live update
 * @param {(item) => string} [getId]
 * @returns {Set<string>} fresh ids
 */
export function useLiveArrivals(items, liveKey, getId = (i) => i.id) {
  const known = useRef(null);
  const waiting = useRef(false); // a live update came; the reload is on its way
  const waitTimer = useRef(null);
  const clearTimer = useRef(null);
  const [fresh, setFresh] = useState(() => new Set());

  useEffect(() => {
    if (!liveKey) return undefined;
    waiting.current = true;
    // If nothing new turns up soon, the next change is your own.
    clearTimeout(waitTimer.current);
    waitTimer.current = setTimeout(() => { waiting.current = false; }, 5000);
    return undefined;
  }, [liveKey]);

  useEffect(() => {
    const ids = (items || []).map(getId).filter(Boolean);
    if (known.current && waiting.current) {
      const arrived = ids.filter((id) => !known.current.has(id));
      if (arrived.length) {
        waiting.current = false;
        setFresh(new Set(arrived));
        clearTimeout(clearTimer.current);
        clearTimer.current = setTimeout(() => setFresh(new Set()), 1200);
      }
    }
    known.current = new Set(ids);
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    clearTimeout(waitTimer.current);
    clearTimeout(clearTimer.current);
  }, []);

  return fresh;
}

/**
 * A soft orange wash over a row that fades away once: "this is the new
 * one". Put it as the first child of the row (it fills it, under the
 * content). Shown when `active` turns on.
 */
export function ArrivalGlow({ active, color: colorProp, radius = 0, style }) {
  const styles = useStyles();
  const { isDark } = useTheme();
  const color = colorProp ?? (isDark ? 'rgba(232, 88, 43, 0.2)' : '#FDE3D7');
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(0);
  useEffect(() => {
    if (!active) return;
    opacity.value = withSequence(
      withTiming(1, { duration: reduceMotion ? 0 : 160 }),
      withDelay(reduceMotion ? 700 : 250, withTiming(0, { duration: reduceMotion ? 0 : 900, easing: Easing.out(Easing.quad) })),
    );
  }, [active, reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.glow, { backgroundColor: color, borderRadius: radius }, style, animated]}
    />
  );
}

/**
 * Pulses its child once when `done` turns on (a checklist group finished):
 * a green wash behind it that blooms and fades, with a small lift.
 */
export function DonePulse({ done, children, style, color: colorProp }) {
  const styles = useStyles();
  const { isDark } = useTheme();
  const color = colorProp ?? (isDark ? 'rgba(93, 181, 133, 0.22)' : '#DDF1E5');
  const reduceMotion = useReducedMotion();
  const glow = useSharedValue(0);
  const lift = useSharedValue(1);
  const was = useRef(done);
  useEffect(() => {
    if (done && !was.current && !reduceMotion) {
      glow.value = withSequence(withTiming(1, { duration: 180 }), withDelay(500, withTiming(0, { duration: 600 })));
      lift.value = withSequence(
        withTiming(1.12, { duration: 160, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 10, stiffness: 260 }),
      );
    }
    was.current = done;
  }, [done, reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps
  const wash = useAnimatedStyle(() => ({ opacity: glow.value }));
  const scale = useAnimatedStyle(() => ({ transform: [{ scale: lift.value }] }));
  return (
    <Animated.View style={[style, scale]}>
      <Animated.View pointerEvents="none" style={[styles.pulse, { backgroundColor: color }, wash]} />
      {children}
    </Animated.View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  glow: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  pulse: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    left: -8,
    right: -8,
    borderRadius: 12,
  },
}));

/**
 * Press feedback for anything tappable: the content dips to `scale` the
 * moment a finger lands (120ms, strong ease-out) and comes back on release,
 * so a tap reads as physical before the screen changes. A CSS transition on
 * the UI thread; React only renders on press in / out. With reduced motion
 * it dims a little instead of shrinking.
 *
 * Takes Pressable's props (onPress, onLongPress, accessibility...). `style`
 * goes on the moving view, so backgrounds and radii shrink with it;
 * `containerStyle` on the Pressable (e.g. flex: 1 in a row). `haptic` adds a
 * light selection tick on press.
 */
export function PressScale({ children, style, containerStyle, scale = 0.97, haptic = false, onPress, onPressIn, onPressOut, ...rest }) {
  const reduceMotion = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      {...rest}
      style={containerStyle}
      onPress={(e) => {
        if (haptic) Haptics.selectionAsync().catch(() => {});
        onPress?.(e);
      }}
      onPressIn={(e) => { setPressed(true); onPressIn?.(e); }}
      onPressOut={(e) => { setPressed(false); onPressOut?.(e); }}
      pressRetentionOffset={16}
    >
      <Animated.View
        style={[
          style,
          pressStyles.base,
          pressed && (reduceMotion ? pressStyles.dim : { transform: [{ scale }] }),
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

const pressStyles = StyleSheet.create({
  base: {
    transform: [{ scale: 1 }],
    opacity: 1,
    transitionProperty: ['transform', 'opacity'],
    transitionDuration: '120ms',
    // A string 'cubic-bezier(...)' isn't accepted here; it must be built.
    transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
  },
  dim: { opacity: 0.75 },
});

// ── Icon crossfade ──────────────────────────────────────────────────────────

const SWAP_EASE = cubicBezier(0.23, 1, 0.32, 1);

/**
 * An icon that crossfades when it changes (heart → filled heart, send →
 * check, eye → eye-off): the old one shrinks and fades while the new one
 * grows in, instead of a hard swap. Two slots take turns, so nothing resets
 * mid-change. With reduced motion it only fades.
 *
 * @param {string} name
 * @param {number} size
 * @param {string} color
 * @param {React.ComponentType} [family]  icon set (Ionicons by default)
 */
export function SwapIcon({ name, size, color, family: Icon = Ionicons, style }) {
  const reduceMotion = useReducedMotion();
  const [slots, setSlots] = useState(() => ({ a: { name, color }, b: { name, color }, on: 'a' }));
  const cur = slots[slots.on];
  if (cur.name !== name) {
    const next = slots.on === 'a' ? 'b' : 'a';
    setSlots({ ...slots, [next]: { name, color }, on: next });
  } else if (cur.color !== color) {
    setSlots({ ...slots, [slots.on]: { name, color } });
  }
  return (
    <View style={[{ width: size, height: size }, style]}>
      {['a', 'b'].map((k) => (
        <Animated.View
          key={k}
          pointerEvents="none"
          style={[swapStyles.slot, swapStyles.base, slots.on === k ? swapStyles.on : (reduceMotion ? swapStyles.offFade : swapStyles.off)]}
        >
          <Icon name={slots[k].name} size={size} color={slots[k].color} />
        </Animated.View>
      ))}
    </View>
  );
}

const swapStyles = StyleSheet.create({
  slot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  base: {
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: '220ms',
    transitionTimingFunction: SWAP_EASE,
  },
  on: { opacity: 1, transform: [{ scale: 1 }] },
  off: { opacity: 0, transform: [{ scale: 0.25 }] },
  offFade: { opacity: 0, transform: [{ scale: 1 }] },
});

// ── Save confirmation ───────────────────────────────────────────────────────

/**
 * A head-shake for "that's not right": the field (or button) slides side to
 * side a few times and settles, with an error buzz. Put `style` on an
 * Animated.View around the thing that's wrong, and call `shake()` when it is.
 * With reduced motion, only the buzz.
 *
 * @param {{ distance?: number, haptic?: 'error' | 'light' | false }} [opts]
 *   distance: how far it swings (px); haptic: which buzz goes with it
 * @returns {[object, () => void]} [style, shake]
 */
export function useShake({ distance = 9, haptic = 'error' } = {}) {
  const reduceMotion = useReducedMotion();
  const x = useSharedValue(0);
  const shake = useCallback(() => {
    if (haptic === 'error') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    else if (haptic === 'light') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (reduceMotion) return;
    const d = distance;
    const step = (to, duration) => withTiming(to, { duration, easing: Easing.inOut(Easing.quad) });
    // Each swing a little smaller, like a head shaking no.
    x.set(withSequence(step(-d, 50), step(d, 80), step(-d * 0.7, 75), step(d * 0.45, 70), step(-d * 0.2, 60), step(0, 50)));
  }, [reduceMotion, distance, haptic]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return [style, shake];
}

/**
 * After a save works, hold the sheet open for a beat so it can say so:
 * `confirm(then)` turns `saved` on (the button shows "✓ Saved" and pulses
 * green, with a success tap), then runs `then` (close the sheet).
 *
 * @returns {[boolean, (then?: () => void) => void]}
 */
export function useSaveConfirm(holdMs = 650) {
  const [saved, setSaved] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const confirm = useCallback((then) => {
    setSaved(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      then?.();
      // Keep the tick while a sheet slides away, so its button doesn't
      // flash back to the spinner or label on the way out.
      timer.current = setTimeout(() => setSaved(false), 450);
    }, holdMs);
  }, [holdMs]);
  return [saved, confirm];
}

/**
 * What goes inside a save button: its label, a spinner while saving, and
 * "✓ Saved" once it worked, crossfading between them. On saved, a green wash
 * fills the button with a small pulse.
 *
 * @param {boolean} saving
 * @param {boolean} saved
 * @param {string} label
 * @param {string} [savedLabel]
 * @param {object} [textStyle]   the button's own label style
 * @param {number} [radius]      the button's corner radius (for the wash)
 */
export function SaveLabel({ saving, saved, label, savedLabel = 'Saved', textStyle, radius = 999, color = '#ffffff' }) {
  const { colors: COLORS } = useTheme();
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(1);
  const was = useRef(saved);
  useEffect(() => {
    if (saved && !was.current && !reduceMotion) {
      pulse.value = withSequence(
        withTiming(1.06, { duration: 140, easing: Easing.out(Easing.quad) }),
        withSpring(1, { damping: 12, stiffness: 300 }),
      );
    }
    was.current = saved;
  }, [saved, reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps
  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
  const state = saved ? 'saved' : saving ? 'saving' : 'idle';
  const layer = (k) => [saveStyles.fade, state === k ? saveStyles.shown : (reduceMotion ? saveStyles.hiddenFade : saveStyles.hidden)];
  return (
    <>
      <Animated.View pointerEvents="none" style={[saveStyles.fill, pulseStyle]}>
        {/* A hair bigger than the button: two rounded edges on top of each
            other leave a thin ring of the button's own colour showing. */}
        <Animated.View style={[saveStyles.washFill, saveStyles.wash, { borderRadius: radius }, saved ? saveStyles.washOn : saveStyles.washOff]} />
      </Animated.View>
      <Animated.View style={layer('idle')}>
        <Text style={textStyle}>{label}</Text>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[saveStyles.fill, saveStyles.center, layer('saving')]}>
        <ActivityIndicator color={color} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[saveStyles.fill, saveStyles.center, saveStyles.row, layer('saved')]}>
        <Ionicons name="checkmark" size={18} color={color} />
        <Text style={textStyle}>{savedLabel}</Text>
      </Animated.View>
    </>
  );
}

const saveStyles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  washFill: {
    position: 'absolute',
    top: -1.5,
    bottom: -1.5,
    left: -1.5,
    right: -1.5,
  },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 6 },
  wash: {
    backgroundColor: '#3E8E63',
    transitionProperty: 'opacity',
    transitionDuration: '180ms',
  },
  washOn: { opacity: 1 },
  washOff: { opacity: 0 },
  fade: {
    transitionProperty: ['opacity', 'transform'],
    transitionDuration: '200ms',
    transitionTimingFunction: SWAP_EASE,
  },
  shown: { opacity: 1, transform: [{ scale: 1 }] },
  hidden: { opacity: 0, transform: [{ scale: 0.85 }] },
  hiddenFade: { opacity: 0, transform: [{ scale: 1 }] },
});

// ── Photo reveal ────────────────────────────────────────────────────────────

const REVEAL_EASE = Easing.bezier(0.32, 0.72, 0, 1);

/**
 * A big photo that wipes open top to bottom once it has loaded, instead of a
 * plain fade. A clip box slides down while the photo inside slides back up
 * by the same amount, so the photo stays put and its edge moves like a mask
 * opening. Only transforms and opacity move. With reduced motion it fades.
 *
 * Takes expo-image's props; `style` sizes it. `ImageComponent` swaps the
 * image (PlaceImage for Google photos). `reveal={false}` is a plain image.
 */
export function RevealImage({ style, onLoad, reveal = true, ImageComponent = Image, ...rest }) {
  const reduceMotion = useReducedMotion();
  const p = useSharedValue(0);
  const h = useSharedValue(0);
  const clipStyle = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.5], [0, 1], 'clamp'),
    transform: [{ translateY: reduceMotion ? 0 : -h.value * (1 - p.value) }],
  }));
  const photoStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: reduceMotion ? 0 : h.value * (1 - p.value) }],
  }));
  if (!reveal) return <ImageComponent style={style} onLoad={onLoad} transition={200} {...rest} />;
  return (
    <Animated.View
      style={[style, revealStyles.clip, clipStyle]}
      onLayout={(e) => { h.value = e.nativeEvent.layout.height; }}
    >
      <Animated.View style={[revealStyles.fill, photoStyle]}>
        <ImageComponent
          {...rest}
          style={revealStyles.fill}
          transition={0}
          onLoad={(e) => {
            if (p.value === 0) p.value = withTiming(1, { duration: reduceMotion ? 200 : 700, easing: REVEAL_EASE });
            onLoad?.(e);
          }}
        />
      </Animated.View>
    </Animated.View>
  );
}

const revealStyles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
});
