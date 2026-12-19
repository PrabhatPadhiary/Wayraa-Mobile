import React, { useEffect, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { Circle, Path, Rect, Defs, RadialGradient, Stop } from 'react-native-svg';
import { GestureDetector, usePanGesture, useTapGesture, useCompetingGestures } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withSequence,
  withTiming,
  interpolate,
  Extrapolation,
  useReducedMotion,
  useAnimatedProps,
  useAnimatedReaction,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../context/ThemeContext';

const BULB_W = 30;
const BULB_H = 44;
const PULL = 38; // pull at least this far (px) to switch
const MAX = 80;
const GLOW = 96;
// Held past the switch point this long (ms): it switches on its own.
const HOLD_MS = 600;
const SWAY_KICK = 7; // the little sideways swing after letting go (px)
const CANVAS = 160; // the cord's drawing area, centred on the bulb
// Let go: a bouncy spring back up, and a swing that dies away slowly.
const BOUNCE = { damping: 5, stiffness: 260, mass: 0.9 };
const SWAY = { damping: 2.5, stiffness: 110 };
const AnimatedPath = Reanimated.createAnimatedComponent(Path);

/**
 * A light bulb hanging on its cord from the top of the screen (Profile's
 * banner). Pull it down and let go to switch: lit = dark mode (the lamp on
 * at night), off = light mode. The new look spreads from the bulb (revealMode). A tap
 * works too. The cord stretches as you pull, clicks past the point where it
 * will switch, and the bulb springs back with a little swing; the cord
 * bends as it swings and goes slack as it bounces.
 *
 * @param {number} cord  cord length from the top edge to the bulb, at rest
 * @param {object} style where it hangs (position it absolutely)
 * @param {boolean} [hidden] pulled up out of sight (Home: while you scroll
 *   down, with the tab bar), and back down when it turns false
 */
export default function LightBulbCord({ cord = 60, style, hidden = false }) {
  const { isDark, revealMode } = useTheme();
  const reduced = useReducedMotion();
  const bulbRef = useRef(null);
  const drag = useSharedValue(0); // how far the bulb is pulled down (px)
  const bx = useSharedValue(0); // how far it's pulled sideways (px)
  // The middle of the cord follows the bulb a beat behind, so the cord bends
  // as it moves and straightens when it settles (like a real flex).
  const lag = useSharedValue(0);
  const armed = useSharedValue(false);
  const done = useSharedValue(false); // switched while still held (see startTicks)
  // Lit at night (dark mode): a lamp you switch on when it gets dark, and
  // its glow shows on the dark page. Off by day (light mode).
  const lit = isDark;
  // Read when the gesture ends (the callbacks may be from an older render).
  const darkRef = useRef(isDark);
  darkRef.current = isDark;

  useAnimatedReaction(
    () => bx.get(),
    (v) => { lag.set(withSpring(v, { damping: 9, stiffness: 140 })); },
  );

  // Ticks for as long as it's held down, quicker and firmer the further it's
  // pulled (like tension building), past the switch point too. Reads the
  // pull each tick; stops when let go.
  const ticker = useRef(null);
  const stopTicks = () => { clearTimeout(ticker.current); ticker.current = null; };
  const startTicks = () => {
    stopTicks();
    let heldSince = null;
    const run = () => {
      const d = drag.get();
      // Held past the switch point for a moment: switch now, without waiting
      // for the finger to let go. The cord lets go of the bulb (it springs
      // back up) and the ticks stop; the rest of this pull does nothing.
      if (d >= PULL) {
        heldSince = heldSince ?? Date.now();
        if (Date.now() - heldSince >= HOLD_MS) {
          stopTicks();
          done.set(true);
          armed.set(false);
          drag.set(withSpring(0, reduced ? { damping: 30, stiffness: 300 } : BOUNCE));
          bx.set(withSpring(0, SWAY));
          toggle();
          return;
        }
      } else {
        heldSince = null;
      }
      const f = Math.min(1, d / MAX);
      // Quiet throughout: the faintest tick at first, a soft tap near the
      // switch point; it's the pace that builds, not the strength.
      if (d > 3) {
        if (d < PULL * 0.6) Haptics.selectionAsync().catch(() => {});
        else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft).catch(() => {});
      }
      // 240 ms apart barely pulled, down to ~90 ms at full stretch.
      ticker.current = setTimeout(run, d > 3 ? 240 - 150 * f : 60);
    };
    run();
  };
  useEffect(() => stopTicks, []);
  const click = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  const toggle = () => {
    // The switch itself: a clear but gentle tap.
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const next = darkRef.current ? 'light' : 'dark';
    const node = bulbRef.current;
    if (!node?.measureInWindow) { revealMode(next, null); return; }
    node.measureInWindow((x, y, w, h) => revealMode(next, { x: x + w / 2, y: y + h * 0.35 }));
  };

  const springBack = () => {
    'worklet';
    drag.set(withSpring(0, reduced ? { damping: 30, stiffness: 300 } : BOUNCE));
    bx.set(withSpring(0, reduced ? { damping: 30, stiffness: 300 } : SWAY));
  };

  const pan = usePanGesture({
    activeOffsetY: 4,
    failOffsetY: -10,
    onActivate: () => {
      'worklet';
      armed.set(false);
      done.set(false);
      scheduleOnRN(startTicks);
    },
    onUpdate: (e) => {
      'worklet';
      if (done.get()) return;
      const y = Math.max(0, e.translationY);
      // Harder to pull the further it goes (a rubbery cord).
      const d = y < PULL ? y : PULL + (MAX - PULL) * (1 - Math.exp(-(y - PULL) / 70));
      drag.set(d);
      // Straight down only, like a real pull cord: the finger's sideways
      // movement is ignored (a hint of it, so it doesn't feel stuck on a rail).
      bx.set(Math.max(-4, Math.min(4, e.translationX * 0.05)));
      const past = d >= PULL;
      if (past !== armed.get()) {
        armed.set(past);
        if (past) scheduleOnRN(click);
      }
    },
    onDeactivate: (e) => {
      'worklet';
      scheduleOnRN(stopTicks);
      if (done.get()) return; // already switched while held
      // Let go: a small sway as it springs up, the way a released cord does.
      bx.set(e.translationX < 0 ? -SWAY_KICK : SWAY_KICK);
      if (armed.get()) {
        armed.set(false);
        scheduleOnRN(toggle);
      }
      springBack();
    },
  });
  const tap = useTapGesture({
    onActivate: () => {
      'worklet';
      // A little tug, then switch.
      drag.set(withSequence(withTiming(PULL * 0.7, { duration: 120 }), withSpring(0, BOUNCE)));
      bx.set(withSequence(withTiming(6, { duration: 120 }), withSpring(0, SWAY)));
      scheduleOnRN(toggle);
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  // The cord: from its fixed top to the bulb, a curve. Taut and straight when
  // pulled straight down; bends as the bulb swings (the middle lags); goes a
  // little slack and kinks when the bulb bounces up past its resting place.
  const cordProps = useAnimatedProps(() => {
    const c = CANVAS / 2;
    const L = cord + drag.get();
    const end = bx.get();
    const slack = Math.max(0, -drag.get()) * 0.9;
    const mid = lag.get();
    return {
      d: `M ${c} 0 C ${c + slack} ${L * 0.4}, ${c + mid * 0.9 - slack * 0.6} ${L * 0.72}, ${c + end} ${L}`,
    };
  });
  // The bulb hangs on the end of the cord, tilted along it.
  const bulbStyle = useAnimatedStyle(() => {
    const L = Math.max(1, cord + drag.get());
    const tilt = -Math.atan2(bx.get() - lag.get() * 0.5, L * 0.3) * (180 / Math.PI) * 0.6;
    return {
      transform: [
        { translateX: bx.get() },
        { translateY: drag.get() },
        { rotate: `${tilt}deg` },
      ],
    };
  });
  // Pulling lights it up: off by day, the glass warms and the glow grows
  // until, at the click, it's fully lit. Lit at night, the glow swells.
  const glowStyle = useAnimatedStyle(() => {
    const d = drag.get();
    return {
      opacity: lit
        ? 0.8 + interpolate(d, [0, PULL], [0, 0.2], Extrapolation.CLAMP)
        : interpolate(d, [0, PULL], [0, 0.95], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(d, [0, MAX], [lit ? 1 : 0.7, 1.35], Extrapolation.CLAMP) }],
    };
  });
  const litStyle = useAnimatedStyle(() => ({
    opacity: lit ? 1 : interpolate(drag.get(), [0, PULL], [0, 1], Extrapolation.CLAMP),
  }));

  // Pulled up out of sight while hidden: an ease out (no swing), and back
  // down with a soft spring, so it settles like it's on its cord.
  const away = useSharedValue(hidden ? 1 : 0);
  useEffect(() => {
    if (reduced) { away.set(withTiming(hidden ? 1 : 0, { duration: 150 })); return; }
    away.set(hidden
      ? withTiming(1, { duration: 260 })
      : withSpring(0, { damping: 14, stiffness: 180, mass: 0.8 }));
  }, [hidden, reduced, away]);
  const awayStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -away.get() * (cord + BULB_H + 24) }],
  }));

  return (
    <Reanimated.View
      style={[styles.wrap, { height: cord + BULB_H + 16 }, style, awayStyle]}
      pointerEvents={hidden ? 'none' : 'box-none'}
    >
      <Svg
        style={[styles.cordCanvas, { height: cord + MAX + 24 }]}
        width={CANVAS}
        height={cord + MAX + 24}
        pointerEvents="none"
      >
        <AnimatedPath
          animatedProps={cordProps}
          fill="none"
          stroke={isDark ? 'rgba(220,230,240,0.55)' : 'rgba(28,40,51,0.55)'}
          strokeWidth={1.5}
          strokeLinecap="round"
        />
      </Svg>
      <GestureDetector gesture={gesture}>
        <Reanimated.View
          ref={bulbRef}
          style={[styles.bulbHit, { top: cord - 1 }, bulbStyle]}
          collapsable={false}
          accessible
          accessibilityRole="switch"
          accessibilityLabel="Dark mode lamp"
          accessibilityHint={lit ? 'Switches to light mode' : 'Switches to dark mode'}
          accessibilityState={{ checked: lit }}
          accessibilityActions={[{ name: 'activate' }]}
          onAccessibilityAction={toggle}
        >
          {/* Warm glow round the lit bulb (a soft radial fade, any platform). */}
          <Reanimated.View style={[styles.glow, glowStyle]} pointerEvents="none">
            <Svg width={GLOW} height={GLOW}>
              <Defs>
                <RadialGradient id="bulbGlow" cx="50%" cy="50%" r="50%">
                  <Stop offset="0" stopColor="#FFD36B" stopOpacity="0.9" />
                  <Stop offset="0.45" stopColor="#FFD36B" stopOpacity="0.35" />
                  <Stop offset="1" stopColor="#FFD36B" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Circle cx={GLOW / 2} cy={GLOW / 2} r={GLOW / 2} fill="url(#bulbGlow)" />
            </Svg>
          </Reanimated.View>
          <BulbArt lit={false} />
          <Reanimated.View style={[styles.litLayer, litStyle]} pointerEvents="none">
            <BulbArt lit />
          </Reanimated.View>
        </Reanimated.View>
      </GestureDetector>
    </Reanimated.View>
  );
}

/** The bulb drawn off (clear glass) or lit (warm glass, glowing filament). */
function BulbArt({ lit }) {
  return (
    <Svg width={BULB_W} height={BULB_H} viewBox="0 0 30 44">
      {lit && (
        <Defs>
          <RadialGradient id="bulbLit" cx="50%" cy="40%" r="60%">
            <Stop offset="0" stopColor="#FFF6CF" />
            <Stop offset="1" stopColor="#FFC94A" />
          </RadialGradient>
        </Defs>
      )}
      {/* Socket */}
      <Rect x="10" y="0" width="10" height="9" rx="2" fill={lit ? '#8A99A8' : '#5B6B7A'} />
      <Rect x="9" y="7" width="12" height="2" rx="1" fill={lit ? '#6F7E8B' : '#495866'} />
      {/* Glass */}
      <Path
        d="M 11 9 L 19 9 L 19 14 C 19 16 27 19 27 28 A 12 12 0 1 1 3 28 C 3 19 11 16 11 14 Z"
        fill={lit ? 'url(#bulbLit)' : 'rgba(255,255,255,0.75)'}
        stroke={lit ? '#F2B53C' : '#9AA8B5'}
        strokeWidth="1.2"
      />
      {/* Filament */}
      <Path
        d="M 12.5 15 L 12.5 24 Q 15 30 17.5 24 L 17.5 15"
        fill="none"
        stroke={lit ? '#E07B1F' : '#8796A3'}
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      {/* Shine */}
      <Circle cx="9" cy="25" r="2.2" fill="#FFFFFF" opacity={lit ? 0.7 : 0.9} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    width: BULB_W + 20,
    zIndex: 5,
  },
  cordCanvas: {
    position: 'absolute',
    top: 0,
    left: (BULB_W + 20) / 2 - CANVAS / 2,
    overflow: 'visible',
  },
  bulbHit: {
    position: 'absolute',
    left: 0,
    width: BULB_W + 20,
    height: BULB_H + 16,
    alignItems: 'center',
    // Tilts about the socket, where it hangs.
    transformOrigin: 'top',
  },
  litLayer: {
    position: 'absolute',
    top: 0,
    left: 10,
  },
  glow: {
    position: 'absolute',
    top: 28 - GLOW / 2,
    left: (BULB_W + 20) / 2 - GLOW / 2,
    width: GLOW,
    height: GLOW,
  },
});
