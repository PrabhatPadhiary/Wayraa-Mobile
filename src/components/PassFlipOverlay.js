import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  withDelay,
  withSequence,
  withRepeat,
  interpolate,
  Easing,
  useReducedMotion,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { BlurView } from 'expo-blur';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import TripBoardingPass, { PASS_HEIGHT as BOARDING_HEIGHT } from './TripBoardingPass';

/*
 * A trip's ticket turning into its boarding pass: over a light blur of the
 * screen, the ticket on screen (`front`) gets a BON VOYAGE stamp, rises to
 * the middle and flips over in 3D; its back is the trip's My Trips pass,
 * which then flies onto the trip page's ticket. While the trip is still
 * saving (`ready`), the pass waits on its back with a small wobble; if
 * saving fails, it closes straight away. With no ticket on screen (a copied
 * trip), the pass simply rises into the middle and flies on from there.
 *
 * Used instead of a loader when a trip is created, joined or copied.
 *
 *   const done = showPassFlip({ trip, pass, ready, front, frontRect })
 *   // done resolves { ok: true } when it's gone, { ok: false } if `ready` failed
 *
 * Mounted once (PassFlipHost, in App.js), above the screens.
 */

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);

let show = null;

// ── Landing on the trip page ─────────────────────────────────────────────
// The trip page that opens under the flip (route param `printLanding`)
// registers a way to measure its ticket; the pass measures it right before
// flying (once the page has finished sliding in) and lands exactly on it.
// The page keeps its ticket hidden until then.
const landing = { measure: null, waiters: [], landedListeners: new Set() };

/**
 * The trip page: `measure(cb)` reports where its ticket is now, as
 * cb({ x, y, width, height }) in window coordinates (or cb(null)).
 */
export function registerPassTarget(measure) {
  landing.measure = measure;
  landing.waiters.splice(0).forEach((resolve) => resolve(measure));
}

/** The trip page: called once the pass has landed (show the real card). */
export function onPassLanded(fn) {
  landing.landedListeners.add(fn);
  return () => landing.landedListeners.delete(fn);
}

/** Where the trip page's ticket is right now, or null (none within `ms`). */
function waitForPassTarget(ms) {
  const measured = (measure) => new Promise((resolve) => {
    if (!measure) { resolve(null); return; }
    try {
      measure((rect) => resolve(rect && rect.width ? rect : null));
    } catch {
      resolve(null);
    }
  });
  if (landing.measure) return measured(landing.measure);
  return new Promise((resolve) => {
    landing.waiters.push(resolve);
    setTimeout(() => {
      const i = landing.waiters.indexOf(resolve);
      if (i >= 0) landing.waiters.splice(i, 1);
      resolve(null);
    }, ms);
  }).then(measured);
}

function announceLanded() {
  landing.landedListeners.forEach((fn) => fn());
}

/**
 * Play the ending for a trip.
 *
 * @param {{ id, name }} trip
 * @param {object} pass        the trip as TripBoardingPass shows it (the back)
 * @param {Promise} [ready]    the trip being saved; waits for it
 * @param {ReactNode} [front]  a copy of the ticket on screen (bare)
 * @param {{ x, y, width, height }} [frontRect]  where that ticket is
 * @param {boolean} [isOwner]  the pass as its owner sees it (default true)
 * @param {string} [hostName]  joined trips: whose it is
 */
export function showPassFlip({ trip, pass, ready, front, frontRect, isOwner = true, hostName }) {
  if (!show) return Promise.resolve({ ok: true });
  const withFront = !!front && !!frontRect;
  return new Promise((resolve) => show({
    trip, pass, ready, isOwner, hostName, resolve,
    front: withFront ? front : null,
    frontRect: withFront ? frontRect : null,
  }));
}

export function PassFlipHost() {
  const [job, setJob] = useState(null);
  useEffect(() => {
    show = (next) => setJob((cur) => {
      cur?.resolve?.({ ok: true }); // a new one replaces any still playing
      return next;
    });
    return () => { show = null; };
  }, []);
  if (!job) return null;
  return (
    <PassFlip
      key={job.trip?.id || 'flip'}
      trip={job.trip}
      ready={job.ready}
      front={job.front}
      frontRect={job.frontRect}
      pass={job.pass}
      isOwner={job.isOwner}
      hostName={job.hostName}
      onDone={(ok) => {
        job.resolve?.({ ok });
        setJob(null);
      }}
    />
  );
}

const FLIP_MS = 720;
const INK = '#B3261E';

function PassFlip({ trip, ready, front, frontRect, pass, isOwner, hostName, onDone }) {
  const { isDark } = useTheme();
  const styles = useStyles();
  const { width: W, height: H } = useWindowDimensions();
  const reduced = useReducedMotion();
  const passW = W - SIZES.spacing_base * 2;
  // The back: the trip's My Trips pass (what the trip page shows).
  const BACK_H = BOARDING_HEIGHT;
  // No ticket on screen: the pass starts in the middle, already face up.
  const { x: fx, y: fy, width: fw, height: fh } = frontRect
    || { x: (W - passW) / 2, y: H / 2 - BACK_H / 2, width: passW, height: BACK_H };
  // The pass sits in the middle of the card's box; while turning edge-on,
  // the ticket's height closes in to the pass's, so the two faces meet.
  const squash = Math.min(1, BACK_H / fh);

  const backdrop = useSharedValue(0);
  const stamp = useSharedValue(0); // the ink mark, 0 → 1 at the press
  const tool = useSharedValue(0); // the rubber stamp: 0 above, 1 pressed, 2 lifted away
  const press = useSharedValue(0); // its squash on impact
  const lift = useSharedValue(0); // 0 where the form had it, 1 in the middle
  const flip = useSharedValue(front ? 0 : 180); // degrees, 0 → 180
  const appear = useSharedValue(front ? 1 : 0); // no front: the pass rising into view
  const wobble = useSharedValue(0);
  const flyX = useSharedValue(0);
  const flyY = useSharedValue(0);
  const flyScale = useSharedValue(1);
  const passFade = useSharedValue(1);
  const caption = useSharedValue(0);
  const fadeOut = useSharedValue(1);
  useState(() => { landing.measure = null; });
  const timers = useRef([]);
  const finished = useRef(false);
  const saved = useRef(!ready);
  const toMiddle = H / 2 - (fy + fh / 2);

  const finish = (ok = true) => {
    if (finished.current) return;
    finished.current = true;
    timers.current.forEach(clearTimeout);
    fadeOut.set(withTiming(0, { duration: 240, easing: EASE_OUT }));
    if (ok) announceLanded();
    timers.current = [setTimeout(() => onDone(ok), 250)];
  };

  useEffect(() => {
    let alive = true;
    const at = (ms, fn) => timers.current.push(setTimeout(fn, ms));
    const tick = (style) => Haptics.impactAsync(style).catch(() => {});
    const savedP = (ready ? Promise.resolve(ready).then(() => true, () => false) : Promise.resolve(true))
      .then((ok) => { saved.current = ok; return ok; });
    let flippedFront = null;

    backdrop.set(withTiming(1, { duration: 260, easing: EASE_OUT }));

    // No ticket to flip: the pass rises into the middle, face up.
    const flipped = front ? null : new Promise((res) => {
      appear.set(withTiming(1, { duration: reduced ? 150 : 460, easing: EASE_OUT }));
      at(reduced ? 300 : 900, res);
    });
    if (front) {
      // A rubber stamp comes down from above, presses (a squash and a thud),
      // and lifts away, leaving its ink mark on the ticket.
      const T_PRESS = 170 + 320;
      tool.set(withDelay(170, withSequence(
        withTiming(1, { duration: 320, easing: Easing.in(Easing.cubic) }),
        withDelay(180, withTiming(2, { duration: 420, easing: EASE_OUT })),
      )));
      press.set(withDelay(T_PRESS, withSequence(
        withTiming(1, { duration: 70, easing: EASE_OUT }),
        withSpring(0, { duration: 260, dampingRatio: 0.45 }),
      )));
      stamp.set(withDelay(T_PRESS, withTiming(1, { duration: 140, easing: EASE_OUT })));
      at(T_PRESS, () => tick(Haptics.ImpactFeedbackStyle.Heavy));

      // Up to the middle, then over.
      const T_LIFT = T_PRESS + 180 + 420;
      const T_FLIP = T_LIFT + 260;
      lift.set(withDelay(T_LIFT, withSpring(1, { duration: 560, dampingRatio: 0.9 })));
      if (reduced) {
        flip.set(withDelay(T_FLIP, withTiming(180, { duration: 0 })));
      } else {
        flip.set(withDelay(T_FLIP, withTiming(180, { duration: FLIP_MS, easing: EASE_IN_OUT })));
        at(T_FLIP + FLIP_MS / 2, () => tick(Haptics.ImpactFeedbackStyle.Light));
      }
      flippedFront = new Promise((res) => at(T_FLIP + FLIP_MS + 60, res));
    }
    const turned = flipped || flippedFront;

    // Still saving once it's over: it waits, wobbling a little.
    turned.then(() => {
      if (alive && !saved.current && !reduced) {
        wobble.set(withRepeat(withSequence(
          withTiming(1, { duration: 260, easing: EASE_IN_OUT }),
          withTiming(-1, { duration: 520, easing: EASE_IN_OUT }),
          withTiming(0, { duration: 260, easing: EASE_IN_OUT }),
        ), -1));
      }
    });

    Promise.all([turned, savedP]).then(([, ok]) => {
      if (!alive) return;
      wobble.set(withTiming(0, { duration: 160 }));
      if (!ok) { finish(false); return; }
      waitForPassTarget(2500).then((rect) => {
        if (!alive || finished.current) return;
        if (rect) {
          // The pass's centre now (the card's box centre, in the middle).
          const cx = fx + fw / 2;
          const cy = fy + fh / 2 + toMiddle;
          const scale = rect.width / passW;
          flyX.set(withSpring(rect.x + rect.width / 2 - cx, { duration: 620, dampingRatio: 0.86 }));
          flyY.set(withSpring(rect.y + (BACK_H * scale) / 2 - cy, { duration: 620, dampingRatio: 0.86 }));
          flyScale.set(withSpring(scale, { duration: 620, dampingRatio: 0.86 }));
          backdrop.set(withDelay(150, withTiming(0, { duration: 420, easing: EASE_OUT })));
          at(380, () => {
            announceLanded();
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          });
          passFade.set(withDelay(380, withTiming(0, { duration: 260, easing: EASE_OUT })));
          at(700, () => {
            finished.current = true;
            onDone(true);
          });
        } else {
          caption.set(withTiming(1, { duration: 280, easing: EASE_OUT }));
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          at(1600, () => finish(true));
        }
      });
    });
    return () => { alive = false; timers.current.forEach(clearTimeout); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const rootStyle = useAnimatedStyle(() => ({ opacity: fadeOut.get() }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.get() }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: passFade.get() * appear.get(),
    transform: [
      { translateX: flyX.get() },
      { translateY: lift.get() * toMiddle + flyY.get() + (1 - appear.get()) * 40 },
      { scale: flyScale.get() * interpolate(lift.get(), [0, 0.5, 1], [1, 1.03, 1]) * interpolate(appear.get(), [0, 1], [0.94, 1]) },
      { rotateZ: `${wobble.get() * 1.6}deg` },
    ],
  }));
  // Each face shows only on its own half of the turn.
  const frontStyle = useAnimatedStyle(() => {
    const f = flip.get();
    return {
      opacity: f < 90 ? 1 : 0,
      transform: [
        { perspective: 1200 },
        { rotateY: `${f}deg` },
        { scaleY: interpolate(f, [0, 90], [1, squash], 'clamp') },
      ],
    };
  });
  const backStyle = useAnimatedStyle(() => {
    const f = flip.get();
    return {
      opacity: f >= 90 ? 1 : 0,
      transform: [{ perspective: 1200 }, { rotateY: `${f - 180}deg` }],
    };
  });
  // The ink mark: there the moment the stamp presses, spreading a touch.
  const stampStyle = useAnimatedStyle(() => {
    const v = stamp.get();
    return {
      opacity: interpolate(v, [0, 1], [0, 0.88]),
      transform: [{ scale: interpolate(v, [0, 1], [0.96, 1]) }, { rotate: '-8deg' }],
    };
  });
  // The rubber stamp itself: down from above, a squash on impact, then up and away.
  const toolStyle = useAnimatedStyle(() => {
    const t = tool.get();
    return {
      opacity: interpolate(t, [0, 0.05, 1.6, 2], [0, 1, 1, 0], 'clamp'),
      transform: [
        { translateY: interpolate(t, [0, 1, 2], [-H * 0.6, 0, -H * 0.45]) },
        { translateX: interpolate(t, [0, 1, 2], [30, 0, 40]) },
        { rotate: `${interpolate(t, [0, 1, 2], [12, -8, 4])}deg` },
        { scaleY: 1 - press.get() * 0.1 },
      ],
    };
  });
  const captionStyle = useAnimatedStyle(() => ({
    opacity: caption.get(),
    transform: [{ translateY: interpolate(caption.get(), [0, 1], [8, 0]) }],
  }));
  const dateLine = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase();
  const placeLine = String(pass?.primaryDestination || '').split(',')[0].trim().toUpperCase();

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.root, rootStyle]}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => { if (saved.current) finish(true); }}
        accessibilityRole="button"
        accessibilityLabel={`${trip?.name || 'Your trip'} is confirmed. Tap to continue`}
      >
        <Animated.View style={[styles.fill, backdropStyle]}>
          <BlurView intensity={40} tint={isDark ? 'dark' : 'light'} style={styles.fill} />
          <View style={[styles.fill, styles.backdrop]} />
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', left: fx, top: fy, width: fw, height: fh }, cardStyle]}
        >
          {/* Front: the ticket that was on screen, stamped. */}
          {!!front && (
          <Animated.View style={[styles.fill, frontStyle]}>
            {front}
            <View style={styles.confirmWrap} pointerEvents="none">
              {/* The ink it leaves. */}
              <Animated.View style={[styles.confirm, stampStyle]}>
                <View style={styles.confirmInner}>
                  <Text style={styles.confirmSmall}>★ WAYRAA ★</Text>
                  <Text style={styles.confirmText}>BON VOYAGE</Text>
                  <Text style={styles.confirmSmall} numberOfLines={1}>
                    {placeLine ? `${placeLine} · ${dateLine}` : dateLine}
                  </Text>
                </View>
              </Animated.View>
              {/* The rubber stamp: wooden knob, neck, block, red rubber face. */}
              <Animated.View style={[styles.tool, toolStyle]}>
                <View style={styles.toolKnob} />
                <View style={styles.toolNeck} />
                <View style={styles.toolBlock} />
                <View style={styles.toolRubber} />
              </Animated.View>
            </View>
          </Animated.View>
          )}
          {/* Back: the trip's boarding pass, as the trip page shows it. */}
          <Animated.View
            style={[
              styles.flipBack,
              { width: passW, left: (fw - passW) / 2, top: (fh - BACK_H) / 2 },
              backStyle,
            ]}
          >
            <TripBoardingPass trip={pass} isOwner={isOwner} hostName={hostName} />
          </Animated.View>
        </Animated.View>

        <Animated.View style={[styles.caption, { top: H / 2 + BACK_H / 2 + SIZES.spacing_xl }, captionStyle]} pointerEvents="none">
          <Text style={styles.captionTitle}>You're all set</Text>
          <Text style={styles.captionText}>Your boarding pass for {trip?.name || 'the trip'} is ready</Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  flipBack: {
    position: 'absolute',
  },
  confirmWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The ink mark: a double-ruled red frame, like a passport entry stamp.
  confirm: {
    padding: 3,
    borderWidth: 3,
    borderRadius: 12,
    borderColor: INK,
  },
  confirmInner: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 8,
    borderColor: INK,
    alignItems: 'center',
  },
  confirmText: {
    marginVertical: 1,
    fontSize: 26,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 2,
    color: INK,
    includeFontPadding: false,
  },
  confirmSmall: {
    maxWidth: 200,
    fontSize: 10,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 2,
    color: INK,
    includeFontPadding: false,
  },
  // The rubber stamp, its face landing on the middle of the ticket.
  tool: {
    position: 'absolute',
    bottom: '50%',
    marginBottom: -34,
    alignItems: 'center',
  },
  toolKnob: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#8A5A3B',
    borderWidth: 2,
    borderColor: '#6E4429',
  },
  toolNeck: {
    width: 20,
    height: 34,
    marginTop: -4,
    backgroundColor: '#6E4429',
  },
  toolBlock: {
    width: 210,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#2B2F33',
  },
  toolRubber: {
    width: 200,
    height: 8,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
    backgroundColor: INK,
  },
  root: {
    zIndex: 1000,
    elevation: 1000,
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  backdrop: {
    backgroundColor: isDark ? 'rgba(14, 21, 27, 0.72)' : 'rgba(238, 242, 244, 0.72)',
  },
  caption: {
    position: 'absolute',
    left: SIZES.spacing_lg,
    right: SIZES.spacing_lg,
    alignItems: 'center',
  },
  captionTitle: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  captionText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 2,
    includeFontPadding: false,
  },
}));
