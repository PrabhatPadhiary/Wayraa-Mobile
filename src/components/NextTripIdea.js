import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, FlatList, Dimensions, AccessibilityInfo } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import PlaceImage from './PlaceImage';
import { openTripIdea } from './TripIdeas';
import { SIZES } from '../constants';
import { themedStyles, useTheme } from '../context/ThemeContext';
import { getReadyMadeTrips } from '../services/agencyService';
import { MONTH_NAMES, costText, goodInMonth } from '../utils/tripSeason';

const CARD_HEIGHT = 420;
// My Trips' list has side padding: a slide is the width inside it.
const SLIDE_W = Dimensions.get('window').width - SIZES.spacing_base * 2;
const GAP = 12;
const MAX_SLIDES = 4;
const EVERY_MS = 5000;

// The list, once per app run: the slides show at once when you come back.
let cached = null;

/**
 * The slides: the ideas good this month (up to four), starting from a
 * different one each day. None good this month: a few of the others.
 */
function slidesFor(trips, now = new Date()) {
  const all = trips || [];
  const good = all.filter((t) => goodInMonth(t.bestTime, now.getMonth()));
  const pool = good.length ? good : all;
  if (!pool.length) return { trips: [], goodNow: false };
  const day = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 86400000);
  const from = day % pool.length;
  const turned = [...pool.slice(from), ...pool.slice(0, from)];
  return { trips: turned.slice(0, MAX_SLIDES), goodNow: good.length > 0 };
}

/** One slide: the photo, facts, price, "See the plan". */
function Slide({ trip, navigation, onPlanOwn, position, count }) {
  const styles = useStyles();
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);

  const seePlan = () => {
    if (!trip) return;
    if (!ref.current?.measureInWindow) { openTripIdea(navigation, trip, null); return; }
    ref.current.measureInWindow((x, y, width, height) => (
      openTripIdea(navigation, trip, width > 0 ? { x, y, width, height } : null)
    ));
  };

  // Offline: one plain card to plan your own.
  if (!trip) {
    return (
      <View style={[styles.card, styles.plainCard]}>
        <View style={styles.content}>
          <Text style={styles.name}>Where to next?</Text>
          <Text style={styles.desc}>Plan it here, every day on one map, with your friends.</Text>
          <TouchableOpacity style={[styles.seeButton, styles.planButton]} onPress={onPlanOwn} activeOpacity={0.85} accessibilityRole="button">
            <Ionicons name="add" size={20} color="#1C2833" />
            <Text style={styles.seeText}>Plan a trip</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const price = costText(trip.cost);
  const stops = [...new Set(trip.stops || [])];

  return (
    <View ref={ref} style={styles.card} collapsable={false}>
      {!!trip.coverPhotoUrl && !failed && (
        <PlaceImage
          source={{ uri: trip.coverPhotoUrl }}
          style={styles.fill}
          contentFit="cover"
          transition={250}
          onError={() => setFailed(true)}
        />
      )}
      <LinearGradient
        colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.2)', 'rgba(0,0,0,0.88)']}
        locations={[0, 0.22, 0.45, 1]}
        style={styles.fill}
        pointerEvents="none"
      />

      {/* Top: length and season, and which slide this is. */}
      <View style={styles.top}>
        <View style={styles.chips}>
          {!!trip.days && (
            <View style={styles.chip}>
              <Ionicons name="calendar-outline" size={12} color="#FFFFFF" />
              <Text style={styles.chipText}>{trip.days} days</Text>
            </View>
          )}
          {!!trip.bestTime && (
            <View style={styles.chip}>
              <Ionicons name="sunny-outline" size={12} color="#FFFFFF" />
              <Text style={styles.chipText} numberOfLines={1}>{trip.bestTime}</Text>
            </View>
          )}
        </View>
        {count > 1 && (
          <View style={styles.counter}>
            <Text style={styles.counterText}>{position + 1} / {count}</Text>
          </View>
        )}
      </View>

      <View style={styles.content}>
        {stops.length > 1 && (
          <View style={styles.route}>
            {stops.slice(0, 4).map((st, i) => (
              <React.Fragment key={`${st}-${i}`}>
                {i > 0 && <View style={styles.routeDot} />}
                <Text style={styles.routeText} numberOfLines={1}>{st}</Text>
              </React.Fragment>
            ))}
          </View>
        )}
        <Text style={styles.name} numberOfLines={2}>{trip.name}</Text>
        {!!trip.description && <Text style={styles.desc} numberOfLines={2}>{trip.description}</Text>}

        <View style={styles.bottomRow}>
          {price ? (
            <View style={styles.price}>
              <Text style={styles.priceLabel}>ABOUT</Text>
              <Text style={styles.priceValue}>{price}</Text>
              <Text style={styles.priceUnit}>per person</Text>
            </View>
          ) : <View style={styles.price} />}
          <TouchableOpacity
            style={styles.seeButton}
            onPress={seePlan}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`See the plan: ${trip.name}${price ? `, about ${price} per person` : ''}`}
          >
            <Text style={styles.seeText}>See the plan</Text>
            <Ionicons name="arrow-forward" size={17} color="#1C2833" />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

/**
 * My Trips with nothing coming up: "Your next trip?", the trip ideas that
 * are good this month as a slideshow (swipe, or it moves on by itself every
 * few seconds). Without ideas (offline), one plain "Plan a trip" card.
 */
export default function NextTripIdea({ navigation, onPlanOwn }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const focused = useIsFocused();
  const [slides, setSlides] = useState(() => (cached ? slidesFor(cached) : { trips: [], goodNow: false }));
  const [held, setHeld] = useState(false);
  const [calm, setCalm] = useState(false);
  const listRef = useRef(null);
  // A hand swipe is under way (the dots follow it); the automatic moves set the dot themselves.
  const swiping = useRef(false);
  // After a finger lifts: settle onto a card unless the swipe is still gliding.
  const afterLift = useRef(null);
  // A finger is on the slides: nothing moves them but the finger.
  const touching = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getReadyMadeTrips()
      .then((all) => {
        cached = all;
        if (!cancelled) setSlides(slidesFor(all));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => () => clearTimeout(afterLift.current), []);

  // Reduce motion: no moving on by itself (swiping still works).
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setCalm).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setCalm);
    return () => sub?.remove?.();
  }, []);

  const count = slides.trips.length;
  const loops = count > 1;
  // An endless loop: a copy of the last slide before the first and of the
  // first after the last. Landing on a copy jumps, unseen, to the real one.
  // `pos` is the place in that longer row; `index` (the dot) the real slide.
  const row = loops ? [slides.trips[count - 1], ...slides.trips, slides.trips[0]] : slides.trips;
  const STEP = SLIDE_W + GAP;
  const [pos, setPos] = useState(loops ? 1 : 0);
  const offset = useRef(0);
  // Bumped whenever a slide comes to rest, so the slideshow's timer starts again
  // even when it rests on the same slide.
  const [rested, setRested] = useState(0);
  const index = loops ? (pos - 1 + count) % count : 0;

  // New slides (they loaded): back to the first real one.
  useEffect(() => {
    const start = count > 1 ? 1 : 0;
    setPos(start);
    offset.current = start * STEP;
    requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: start * STEP, animated: false }));
  }, [count, STEP]);

  const jump = useCallback((p) => {
    listRef.current?.scrollToOffset({ offset: p * STEP, animated: false });
    offset.current = p * STEP;
    setPos(p);
  }, [STEP]);

  // Wherever it came to rest: on a copy, the real slide; between two (a page
  // scroll cut the move short), onto the nearest.
  const settle = useCallback(() => {
    if (touching.current) return;
    setRested((n) => n + 1);
    const p = Math.round(offset.current / STEP);
    if (loops && p <= 0) jump(count);
    else if (loops && p >= count + 1) jump(1);
    else if (Math.abs(offset.current - p * STEP) > 1) {
      listRef.current?.scrollToOffset({ offset: p * STEP, animated: true });
      setPos(p);
    } else setPos(p);
  }, [loops, count, jump, STEP]);

  const goTo = useCallback((p) => {
    listRef.current?.scrollToOffset({ offset: p * STEP, animated: true });
    setPos(p);
    // The move takes about half a second; then make sure it got there.
    setTimeout(settle, 650);
  }, [settle, STEP]);

  // On by itself while you're on My Trips and not touching it: always forward.
  useEffect(() => {
    if (!loops || !focused || held || calm) return undefined;
    const t = setTimeout(() => { if (!touching.current) goTo(pos + 1); }, EVERY_MS);
    return () => clearTimeout(t);
  }, [pos, rested, loops, focused, held, calm, goTo]);

  const month = MONTH_NAMES[new Date().getMonth()];
  const label = !count ? 'Plan it your way' : slides.goodNow ? `Good in ${month}` : 'Trip ideas for you';

  return (
    <View style={styles.wrap}>
      {/* The heading, outside the card: the question, then why these trips. */}
      <View style={styles.head}>
        <View style={styles.titleRow}>
          <Text style={styles.title} accessibilityRole="header">Your next trip?</Text>
          {count > 0 && (
            <TouchableOpacity
              style={styles.ownButton}
              onPress={onPlanOwn}
              activeOpacity={0.8}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Plan my own trip"
            >
              <Ionicons name="add" size={16} color={COLORS.textPrimary} />
              <Text style={styles.ownButtonText}>Plan my own</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.label}>
          <Text style={styles.labelText}>{label}</Text>
        </View>
      </View>

      {count ? (
        <FlatList
          ref={listRef}
          data={row}
          keyExtractor={(t, i) => `${t.shareId}-${i}`}
          renderItem={({ item, index: i }) => (
            <Slide
              trip={item}
              navigation={navigation}
              onPlanOwn={onPlanOwn}
              position={loops ? (i - 1 + count) % count : i}
              count={count}
            />
          )}
          extraData={pos}
          initialScrollIndex={loops ? 1 : 0}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={SLIDE_W + GAP}
          decelerationRate="fast"
          disableIntervalMomentum
          ItemSeparatorComponent={() => <View style={{ width: GAP }} />}
          getItemLayout={(_, i) => ({ length: SLIDE_W + GAP, offset: i * (SLIDE_W + GAP), index: i })}
          onScrollBeginDrag={() => { swiping.current = true; setHeld(true); }}
          // The dots follow your finger: past halfway, the next one lights up.
          onScroll={(e) => {
            offset.current = e.nativeEvent.contentOffset.x;
            if (!swiping.current) return;
            const p = Math.round(offset.current / STEP);
            setPos((prev) => (prev === p ? prev : p));
          }}
          scrollEventThrottle={32}
          onMomentumScrollBegin={() => clearTimeout(afterLift.current)}
          onMomentumScrollEnd={() => { swiping.current = false; setHeld(false); settle(); }}
          // A touch stops a moving slide where it is, and a tap or a still
          // finger sends no swipe events: on lift, put it on a card and let
          // the slideshow go on.
          onTouchStart={() => { touching.current = true; clearTimeout(afterLift.current); }}
          onTouchEnd={() => {
            touching.current = false;
            clearTimeout(afterLift.current);
            afterLift.current = setTimeout(() => { swiping.current = false; setHeld(false); settle(); }, 250);
          }}
          onTouchCancel={() => { touching.current = false; }}
          onScrollEndDrag={() => {
            touching.current = false;
            clearTimeout(afterLift.current);
            afterLift.current = setTimeout(() => { swiping.current = false; setHeld(false); settle(); }, 250);
          }}
          // Clipped to one card: the next and last don't peek in at the sides.
          style={styles.slides}
        />
      ) : (
        <Slide trip={null} navigation={navigation} onPlanOwn={onPlanOwn} />
      )}

      {count > 1 && (
        <View style={styles.dots}>
          {slides.trips.map((t, i) => (
            <TouchableOpacity
              key={t.shareId}
              onPress={() => goTo(loops ? i + 1 : i)}
              hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
              accessibilityRole="button"
              accessibilityLabel={`${t.name}, ${i + 1} of ${count}`}
              accessibilityState={{ selected: i === index }}
            >
              <View style={[styles.dot, i === index && styles.dotOn]} />
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((COLORS) => StyleSheet.create({
  // The Memories heading follows right after, without its usual extra space.
  wrap: { marginBottom: SIZES.spacing_lg },
  head: { marginBottom: SIZES.spacing_md },
  title: {
    flexShrink: 1,
    fontSize: SIZES.xxl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  // "Good in December": a subheading under the title, outside the card.
  // Why these trips: a quiet line under the title, not a second heading.
  label: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  labelText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  slides: { flexGrow: 0, borderRadius: 26, overflow: 'hidden' },
  card: {
    width: SLIDE_W,
    height: CARD_HEIGHT,
    borderRadius: 26,
    overflow: 'hidden',
    backgroundColor: '#24323F',
  },
  plainCard: { backgroundColor: '#24323F' },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },

  top: { position: 'absolute', top: 16, left: 16, right: 16, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flexShrink: 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.4)',
  },
  chipText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: '#FFFFFF', includeFontPadding: false },
  // Which slide: quiet, it's only a hint.
  counter: { paddingTop: 6, paddingRight: 2 },
  counterText: { fontSize: 11, fontFamily: 'Poppins_500Medium', color: 'rgba(255,255,255,0.7)', includeFontPadding: false },

  content: { position: 'absolute', left: 20, right: 20, bottom: 20 },
  route: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 6, overflow: 'hidden' },
  routeText: {
    flexShrink: 1,
    fontSize: 11,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    fontFamily: 'Poppins_600SemiBold',
    color: 'rgba(255,255,255,0.85)',
    includeFontPadding: false,
  },
  routeDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: COLORS.accent },
  name: {
    fontSize: SIZES.xxl,
    lineHeight: 32,
    fontFamily: 'Poppins_700Bold',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  desc: {
    marginTop: 6,
    fontSize: SIZES.sm + 1,
    lineHeight: 19,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.85)',
    includeFontPadding: false,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_base,
    paddingTop: SIZES.spacing_base,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.35)',
  },
  price: { flexShrink: 1 },
  priceLabel: { fontSize: 10, letterSpacing: 1, fontFamily: 'Poppins_600SemiBold', color: 'rgba(255,255,255,0.7)', includeFontPadding: false },
  priceValue: { marginTop: 2, fontSize: SIZES.xl, fontFamily: 'Poppins_700Bold', color: '#FFFFFF', includeFontPadding: false },
  priceUnit: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: 'rgba(255,255,255,0.8)', includeFontPadding: false },
  seeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 20,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
  },
  planButton: { marginTop: SIZES.spacing_lg, alignSelf: 'flex-start' },
  seeText: { fontSize: SIZES.md + 1, fontFamily: 'Poppins_600SemiBold', color: '#1C2833', includeFontPadding: false },

  dots: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: SIZES.spacing_md },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.border },
  dotOn: { width: 20, backgroundColor: COLORS.accent },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SIZES.spacing_sm },
  // Planning your own: a small pill by the title, out of the slides' way.
  ownButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  ownButtonText: { fontSize: SIZES.sm + 1, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
}));
