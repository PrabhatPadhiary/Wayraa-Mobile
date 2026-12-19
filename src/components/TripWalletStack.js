import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedReaction,
  withSpring,
  withTiming,
  withSequence,
  withDelay,
  interpolate,
  Extrapolation,
  useReducedMotion,
  Easing,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { claimOnce } from './Tips';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

// How much of each card behind shows above the one in front.
const PEEK = 30;
// Cards drawn behind the front one (more are kept, just not shown).
const MAX_BEHIND = 2;
// Room kept round a card for its shadow when it's cut short (below).
const SHADOW_ROOM = 56;
const SHADE = '#0E161D';
const SETTLE = { duration: 420, dampingRatio: 0.82 };
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);
// The one-time "these swipe" nudge: once per person, a moment after the
// stack first shows.
const NUDGE_TIP = 'trip_wallet_swipe';
const NUDGE_DELAY = 700;

/**
 * One card in the stack. `depth` 0 is the front; each step back moves it up
 * by PEEK, shrinks it a little and shades it. The front card follows the finger sideways, turning as it goes,
 * like a pass pulled out of a wallet; thrown far or fast enough, it's tucked
 * behind the others (`onSendBack`) and slides back in from the side.
 */
function StackCard({ depth, isFront, width, reduced, nudge, onBringFront, onSendBack, onHeight, children, label, radius, cardH, frontX, shape }) {
  const styles = useStyles();
  // The card's size, for its shade's shape.
  const [size, setSize] = useState(null);
  const d = useSharedValue(depth);
  const x = useSharedValue(0);
  // The front card's sideways slide, for the cards behind (see `clip`).
  useAnimatedReaction(() => x.get(), (v) => {
    if (isFront) frontX.set(v);
  }, [isFront]);
  useEffect(() => {
    if (isFront) frontX.set(reduced ? 0 : withTiming(0, { duration: 220 }));
  }, [isFront]); // eslint-disable-line react-hooks/exhaustive-deps
  // Nudged: slide partway out to the left, as if pulled, then spring back.
  useEffect(() => {
    if (!nudge || !isFront || reduced) return;
    x.set(withSequence(
      withTiming(-width * 0.2, { duration: 420, easing: EASE_IN_OUT }),
      withDelay(120, withSpring(0, { duration: 560, dampingRatio: 0.6 })),
    ));
  }, [nudge]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    d.set(reduced ? depth : withSpring(depth, SETTLE));
    // Just tucked behind: come back from where it was thrown.
    if (!isFront) x.set(reduced ? 0 : withSpring(0, { duration: 460, dampingRatio: 0.85 }));
  }, [depth, isFront, reduced, d, x]);

  const throwAt = width * 0.55;
  const pan = usePanGesture({
    enabled: isFront,
    // Sideways only, so the page still scrolls up and down.
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      'worklet';
      x.set(e.translationX);
    },
    onDeactivate: (e) => {
      'worklet';
      const tx = e.translationX;
      const v = e.velocityX;
      // Far enough, or a flick.
      if (Math.abs(tx) > width * 0.28 || Math.abs(v) > 800) {
        const dir = tx + v * 0.1 >= 0 ? 1 : -1;
        if (reduced) {
          x.set(0);
          scheduleOnRN(onSendBack);
          return;
        }
        x.set(withTiming(dir * throwAt, { duration: 160, easing: EASE_OUT }, (done) => {
          if (done) scheduleOnRN(onSendBack);
        }));
      } else {
        x.set(withSpring(0, { duration: 400, dampingRatio: 0.8, velocity: v }));
      }
    },
  });

  const style = useAnimatedStyle(() => {
    const depthNow = d.get();
    const xNow = x.get();
    const turn = interpolate(xNow, [-width, 0, width], [-10, 0, 10], Extrapolation.CLAMP);
    const lift = interpolate(Math.abs(xNow), [0, width], [0, -14], Extrapolation.CLAMP);
    return {
      opacity: interpolate(depthNow, [MAX_BEHIND, MAX_BEHIND + 0.6], [1, 0], Extrapolation.CLAMP),
      // Flat on purpose: a 3D tilt (rotateX / rotateY) lets a card's lower
      // half come forward through the card in front of it on iOS.
      transform: [
        { translateX: xNow },
        { translateY: -depthNow * PEEK + lift },
        { scale: 1 - depthNow * 0.05 },
        { rotateZ: `${turn}deg` },
      ],
    };
  });
  // A card behind is cut off just under the strip that peeks out above the
  // front card, so it doesn't show through the front card's notches (or past
  // its corners). Whole the moment it's at the front, or moved to the side,
  // or the front card is (a part-way cut would show as a hard line).
  // (Below the peek strip: the front card's rounded corners, and a margin.)
  const below = (radius ?? 26) + 18;
  const clip = useAnimatedStyle(() => {
    const depthNow = d.get();
    const open = isFront ? 1 : Math.min(1, Math.max(
      1 - depthNow,
      Math.abs(x.get()) / 4,
      Math.abs(frontX.get()) / 4,
    ));
    const full = cardH ? cardH + SHADOW_ROOM * 2 : 100000;
    const back = Math.min(Math.max(depthNow, 1), MAX_BEHIND);
    const cut = SHADOW_ROOM + (back * PEEK + below) / (1 - back * 0.05);
    return { maxHeight: cardH ? cut + (full - cut) * open : full };
  });
  const shade = useAnimatedStyle(() => ({
    opacity: interpolate(d.get(), [0, 1, MAX_BEHIND], [0, 0.16, 0.28], Extrapolation.CLAMP),
  }));

  return (
    <Animated.View
      // A set height, so cutting the card short (clip) doesn't move it.
      style={[styles.card, cardH ? { height: cardH } : null, { zIndex: 100 - depth }, style]}
      pointerEvents={depth > MAX_BEHIND ? 'none' : 'box-none'}
    >
      <Animated.View style={[styles.clip, clip]} pointerEvents="box-none">
        <GestureDetector gesture={pan}>
          <View
            onLayout={(e) => {
              const { width: w, height: h } = e.nativeEvent.layout;
              onHeight(h);
              if (shape && (!size || size.w !== w || size.h !== h)) setSize({ w, h });
            }}
          >
            {children}
            {shape ? (
              // In the card's own shape, so its notches stay see-through.
              size && (
                <Animated.View style={[styles.shapeShade, shade]} pointerEvents="none">
                  <Svg width={size.w} height={size.h}>
                    <Path d={shape(size.w, size.h)} fill={SHADE} />
                  </Svg>
                </Animated.View>
              )
            ) : (
              <Animated.View style={[styles.shade, radius != null && { borderRadius: radius }, shade]} pointerEvents="none" />
            )}
          </View>
        </GestureDetector>
      </Animated.View>
      {/* Behind: the visible strip brings this card to the front. */}
      {!isFront && (
        <Pressable
          style={styles.peekHit}
          onPress={onBringFront}
          accessibilityRole="button"
          accessibilityLabel={`Show ${label}`}
        />
      )}
    </Animated.View>
  );
}

/**
 * Several cards (the trips you're on right now) stacked like passes in a
 * wallet: the front one whole, the next ones peeking out above it. Swipe the front card sideways to tuck it behind the others
 * (a flick is enough), or tap a peeking card to pull it forward. Dots under
 * the stack say how many there are and which one is in front.
 *
 * @param {Array<{ key: string, label: string }>} items
 * @param {(item, { isFront: boolean }) => React.ReactNode} renderItem
 * @param {object} [style]        on the whole stack
 * @param {number} [cardHeight]   the cards' height when it's known (no measuring first)
 * @param {number} [cardRadius]   the cards' corner radius, for their shade
 * @param {(w: number, h: number) => string} [cardShape]  the cards' outline as
 *   an SVG path, for their shade when they aren't plain rounded boxes (notches)
 * @param {boolean} [intro]       the "trips on right now" line and the one-time nudge
 * @param {boolean} [hint]        that line (off where the page has its own heading)
 */
export default function TripWalletStack({ items, renderItem, style, cardHeight = 0, cardRadius, cardShape, intro = true, hint = true }) {
  const styles = useStyles();
  const { width: screenW } = useWindowDimensions();
  const reduced = useReducedMotion();
  const n = items.length;
  // Front first: the order the cards are stacked in.
  const [order, setOrder] = useState(() => items.map((i) => i.key));
  const [cardH, setCardH] = useState(cardHeight);
  // Bumped once to nudge the front card (see NUDGE_TIP).
  const [nudge, setNudge] = useState(0);
  const frontX = useSharedValue(0);

  // First time this person sees a stack: nudge the front card so it's clear
  // the cards swipe. Waits until the screen is in view and the cards are laid
  // out; leaving before then doesn't use it up. Skipped with Reduce Motion
  // (and not used up: the hint text above still says it).
  useFocusEffect(React.useCallback(() => {
    if (!intro || reduced || n < 2 || !cardH) return undefined;
    let cancelled = false;
    const t = setTimeout(() => {
      claimOnce(NUDGE_TIP).then((first) => {
        if (first && !cancelled) setNudge((v) => v + 1);
      });
    }, NUDGE_DELAY);
    return () => { cancelled = true; clearTimeout(t); };
  }, [intro, reduced, n, cardH]));

  // Keep the order in step with the trips (new ones go to the back).
  useEffect(() => {
    setOrder((cur) => {
      const keys = items.map((i) => i.key);
      const kept = cur.filter((k) => keys.includes(k));
      const next = [...kept, ...keys.filter((k) => !kept.includes(k))];
      return next.length === cur.length && next.every((k, i) => k === cur[i]) ? cur : next;
    });
  }, [items]);

  const sendFrontBack = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setOrder((cur) => [...cur.slice(1), cur[0]]);
  };
  const bringFront = (key) => {
    Haptics.selectionAsync().catch(() => {});
    setOrder((cur) => [key, ...cur.filter((k) => k !== key)]);
  };

  const behind = Math.min(n - 1, MAX_BEHIND);
  const byKey = new Map(items.map((i) => [i.key, i]));

  return (
    <View style={[styles.wrap, style]}>
      {intro && hint && (
        <View style={styles.hintRow}>
          <Text style={styles.hint}>{n} trips on right now</Text>
          <Text style={styles.hintSub}>Swipe to switch</Text>
        </View>
      )}
      <View
        style={[
          styles.stack,
          { height: cardH ? cardH + behind * PEEK : 320, opacity: cardH ? 1 : 0 },
        ]}
      >
        {/* Drawn back to front, so the front card is always on top. */}
        {order.map((key, depth) => ({ key, depth })).reverse().map(({ key, depth }) => {
          const item = byKey.get(key);
          if (!item) return null;
          const isFront = depth === 0;
          return (
            <StackCard
              key={key}
              depth={depth}
              isFront={isFront}
              width={screenW}
              reduced={reduced}
              nudge={nudge}
              label={item.label}
              radius={cardRadius}
              cardH={cardH}
              frontX={frontX}
              shape={cardShape}
              onBringFront={() => bringFront(key)}
              onSendBack={sendFrontBack}
              onHeight={(h) => { if (isFront && h && Math.abs(h - cardH) > 1) setCardH(h); }}
            >
              {renderItem(item, { isFront })}
            </StackCard>
          );
        })}
      </View>
      <View style={styles.dots} accessibilityLabel={`Trip ${items.findIndex((i) => i.key === order[0]) + 1} of ${n}`}>
        {items.map((i) => (
          <View key={i.key} style={[styles.dot, order[0] === i.key && styles.dotOn]} />
        ))}
        <Text style={styles.dotsText}>
          {items.findIndex((i) => i.key === order[0]) + 1} of {n}
        </Text>
      </View>
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  wrap: {
    marginBottom: SIZES.spacing_base,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginBottom: SIZES.spacing_sm,
  },
  hint: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  hintSub: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  stack: {
    position: 'relative',
  },
  // Every card sits at the stack's top (under the peek space); the front
  // one sets the height.
  card: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  // Reaches past the card on every side, so its shadow isn't cut off.
  clip: {
    margin: -SHADOW_ROOM,
    padding: SHADOW_ROOM,
    overflow: 'hidden',
  },
  shade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 26,
    backgroundColor: SHADE,
  },
  shapeShade: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  peekHit: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: PEEK + 4,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: SIZES.spacing_md,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.border,
  },
  dotOn: {
    width: 18,
    backgroundColor: COLORS.accent,
  },
  dotsText: {
    marginLeft: 4,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
}));
