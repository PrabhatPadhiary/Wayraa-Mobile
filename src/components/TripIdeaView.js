import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Dimensions,
  StatusBar,
  ActivityIndicator,
  FlatList,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedScrollHandler,
  useAnimatedReaction,
  useAnimatedRef,
  withTiming,
  withDelay,
  interpolate,
  Extrapolation,
  Easing,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import PlaceImage from './PlaceImage';
import RouteMap from './RouteMap';
import DuplicateTripSheet from './DuplicateTripSheet';
import { showSignIn } from './SignInHost';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import useAuth from '../hooks/useAuth';
import { copyTripIdea } from '../services';
import { CATEGORY, clock, timeLabel, nightsLabel, buildDays } from '../utils/publicTrip';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
// Opening and closing: a calm ease-out, no overshoot.
const GROW = { duration: 420, easing: Easing.bezier(0.22, 1, 0.36, 1) };
const SHRINK = { duration: 340, easing: Easing.bezier(0.4, 0, 0.2, 1) };
const CARD_RADIUS = 22;
// Past this far down, the big "Use this plan" has scrolled away: the bottom bar takes over.
const BAR_FROM = SCREEN_H * 0.55;

// Day by day: cards to swipe through, the next one peeking in.
const DAY_GAP = 12;
const DAY_CARD_W = SCREEN_W - SIZES.spacing_base * 2 - 28;
const DAY_MAP_HEIGHT = 180;

// The words on the photo: each line a beat after the one above, fading in and rising a little.
const WORDS = { duration: 760, easing: Easing.out(Easing.cubic) };
const WORD_STEP = 0.12;
const WORD_SPAN = 0.52;
function wordStyle(progress, line) {
  'worklet';
  const from = line * WORD_STEP;
  return {
    opacity: interpolate(progress, [from, from + WORD_SPAN], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(progress, [from, from + WORD_SPAN], [16, 0], Extrapolation.CLAMP) }],
  };
}
// The photo's shading: dark at the bottom for the words, a little at the top for the status bar.
const HERO_SHADE = ['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.45)', 'rgba(0,0,0,0.92)'];
const HERO_SHADE_AT = [0, 0.22, 0.55, 1];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The route: map, then each stop with its nights and how to get there. */
function Route({ trip, legs }) {
  const styles = useStyles();
  const stops = trip.destinations || [];
  const nightsAt = (d) => {
    if (!d.startDate || !d.endDate) return 0;
    return Math.round((Date.parse(d.endDate.slice(0, 10)) - Date.parse(d.startDate.slice(0, 10))) / 86400000);
  };
  return (
    <View>
      <RouteMap stops={stops} />
      <View style={styles.stops}>
        {stops.map((d, i) => (
          <View key={d.id}>
            {i > 0 && !!legs[i] && (
              <View style={styles.leg}>
                <View style={styles.legLine} />
                <Ionicons name="car-outline" size={14} color={styles.legIcon.color} />
                <Text style={styles.legText}>{legs[i]}</Text>
              </View>
            )}
            <View style={styles.stop}>
              <View style={styles.stopN}><Text style={styles.stopNText}>{i + 1}</Text></View>
              <Text style={styles.stopName} numberOfLines={1}>{d.name}</Text>
              {nightsAt(d) > 0 && <Text style={styles.stopNights}>{plural(nightsAt(d), 'night')}</Text>}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** One day: its photo, title, line, its places on a map, then the plan from morning to night. */
function Day({ day, extra, tripName, showMap }) {
  const styles = useStyles();
  const { isDark } = useTheme();
  const photo = extra?.photo;
  // The day's real places, numbered in visiting order: the same numbers on the map and in the plan.
  const mapped = day.items.filter((i) => Number.isFinite(i.place?.latitude) && Number.isFinite(i.place?.longitude));
  const numberOf = new Map(mapped.map((i, k) => [i.id, k + 1]));
  const pins = mapped.map((i) => ({ id: i.id, name: i.title, latitude: i.place.latitude, longitude: i.place.longitude }));
  const numeral = String(day.n).padStart(2, '0');
  return (
    <View>
      {photo?.url ? (
        <View>
          <View style={styles.dayPhotoWrap}>
            <Image source={{ uri: photo.url }} style={styles.dayPhoto} contentFit="cover" transition={200} />
            <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)']} locations={[0.45, 1]} style={styles.fill} pointerEvents="none" />
            <View style={styles.dayBadge}>
              <Text style={styles.dayBadgeLabel}>DAY</Text>
              <Text style={styles.dayBadgeN}>{numeral}</Text>
            </View>
          </View>
          {!!photo.credit && <Text style={styles.dayCredit} numberOfLines={1}>Photo: {photo.credit}</Text>}
        </View>
      ) : (
        <View style={styles.dayBadgePlain}>
          <Text style={styles.dayBadgeLabelPlain}>DAY</Text>
          <Text style={styles.dayBadgeNPlain}>{numeral}</Text>
        </View>
      )}
      {!!day.stop && <Text style={styles.dayKicker}>{day.stop.name.toUpperCase()}</Text>}
      <Text style={styles.dayTitle}>{extra?.title || day.stop?.name || tripName}</Text>
      {!!extra?.summary && <Text style={styles.daySummary}>{extra.summary}</Text>}
      {pins.length > 0 && (
        // Only the day on screen draws its map (a map per day would be heavy); the rest keep its space.
        <View style={styles.dayMap}>
          {showMap ? <RouteMap stops={pins} height={DAY_MAP_HEIGHT} /> : <View style={styles.dayMapEmpty} />}
        </View>
      )}
      <View style={styles.timeline}>
        {day.items.map((item, idx) => {
          const cat = CATEGORY[item.category] || CATEGORY.custom;
          const color = isDark ? cat.colorDark : cat.color;
          const n = numberOf.get(item.id);
          return (
            <View key={item.id} style={styles.item}>
              <Text style={styles.itemTime}>{timeLabel(item)}{item.startTime && item.endTime ? `\nto ${clock(item.endTime)}` : ''}</Text>
              <View style={styles.itemRail}>
                {n ? (
                  <View style={styles.itemN}><Text style={styles.itemNText}>{n}</Text></View>
                ) : (
                  <View style={[styles.itemDot, { borderColor: color }]} />
                )}
                {idx < day.items.length - 1 && <View style={styles.itemLine} />}
              </View>
              <View style={styles.flex}>
                <Text style={[styles.itemCat, { color }]}>{cat.label.toUpperCase()}</Text>
                <Text style={styles.itemTitle}>{item.title}</Text>
                {!!item.notes && <Text style={styles.itemNotes}>{item.notes}</Text>}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** One day's card, at least as tall as the frame (so the cards beside it match the day on screen). */
function DayCard({ day, extra, tripName, showMap, last, frameHeight, onMeasure, onNext }) {
  const styles = useStyles();
  const sizeStyle = useAnimatedStyle(() => (frameHeight.value > 0 ? { minHeight: frameHeight.value } : {}));
  return (
    <Animated.View style={[styles.dayCard, sizeStyle]}>
      <View onLayout={(e) => onMeasure(Math.ceil(e.nativeEvent.layout.height) + SIZES.spacing_base * 2)}>
        <Day day={day} extra={extra} tripName={tripName} showMap={showMap} />
        {!last && (
          <TouchableOpacity style={styles.next} onPress={onNext} accessibilityRole="button">
            <Text style={styles.nextText}>Next: Day {day.n + 1}</Text>
            <Ionicons name="arrow-forward" size={16} color={styles.nextText.color} />
          </TouchableOpacity>
        )}
      </View>
    </Animated.View>
  );
}

/**
 * Day by day: the days as cards to swipe through (the next one peeks in).
 * The frame takes the height of the day on screen, and the cards beside it
 * are cut to the same height: the cards in view always match, with no empty
 * space under a short day. The day bar follows the swipe as it happens.
 */
function DayCarousel({ days, ideaDays, tripName }) {
  const styles = useStyles();
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const cards = useRef(null);
  const heights = useRef({});
  const frameHeight = useSharedValue(0);
  const frameStyle = useAnimatedStyle(() => (frameHeight.value > 0 ? { height: frameHeight.value } : {}));

  const fitTo = (i, animated = true) => {
    const h = heights.current[i];
    if (!h) return;
    frameHeight.value = animated && frameHeight.value > 0
      ? withTiming(h, { duration: 280, easing: Easing.out(Easing.cubic) })
      : h;
  };
  const show = (i) => {
    if (i === indexRef.current || i < 0 || i >= days.length) return;
    indexRef.current = i;
    setIndex(i);
    fitTo(i);
  };
  const go = (i) => {
    cards.current?.scrollToOffset({ offset: i * (DAY_CARD_W + DAY_GAP), animated: true });
    show(i);
  };

  return (
    <View>
      {/* Where you are: a segment per day (tap one to go to it) */}
      <View style={styles.progress}>
        <View style={styles.segments}>
          {days.map((d, i) => (
            <TouchableOpacity
              key={d.date}
              style={styles.segmentHit}
              onPress={() => go(i)}
              accessibilityRole="tab"
              accessibilityState={{ selected: i === index }}
              accessibilityLabel={`Day ${d.n}`}
            >
              <View style={[styles.segment, i <= index && styles.segmentOn]} />
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.progressText}>Day {index + 1} of {days.length}</Text>
      </View>
      <Animated.View style={[styles.dayFrame, frameStyle]}>
        <FlatList
          ref={cards}
          data={days}
          keyExtractor={(d) => d.date}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={DAY_CARD_W + DAY_GAP}
          decelerationRate="fast"
          disableIntervalMomentum
          contentContainerStyle={styles.dayCards}
          // The day bar and the height follow the swipe: a card counts once it's past halfway.
          scrollEventThrottle={16}
          onScroll={(e) => show(Math.round(e.nativeEvent.contentOffset.x / (DAY_CARD_W + DAY_GAP)))}
          renderItem={({ item, index: i }) => (
            <DayCard
              day={item}
              extra={ideaDays?.[i]}
              tripName={tripName}
              showMap={Math.abs(i - index) <= 1}
              last={i === days.length - 1}
              frameHeight={frameHeight}
              onMeasure={(h) => {
                heights.current[i] = h;
                if (i === indexRef.current) fitTo(i);
              }}
              onNext={() => go(i + 1)}
            />
          )}
        />
      </Animated.View>
    </View>
  );
}

/**
 * A trip idea (Wayraa's ready-made plans, from Explore's "Trip ideas").
 *
 * The first screen is the photo, full screen (swipe through the others),
 * with the name, a line about the trip and "Use this plan". Scrolling brings
 * the plan up over it as a sheet: the route on a map, a day picker with each
 * day's plan, and where to stay. Opened from its card (origin), the card's
 * photo grows from where the card was to fill the screen, and shrinks back
 * into it on close (× or back).
 *
 * @param {object|null} trip  from getPublicTrip (isReadyMade, with trip.idea); null while loading
 * @param {object} [preview]  from the card: { name, coverPhotoUrl, description, days, bestTime }
 * @param {{ x, y, width, height }} [origin]  the card on screen
 * @param {string} shareId
 * @param {object} navigation
 */
export default function TripIdeaView({ trip, preview, origin, shareId, navigation }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const { isAuthenticated } = useAuth();
  const idea = trip?.idea || {};
  const name = trip?.name || preview?.name || '';
  const description = trip?.description || preview?.description;
  const days = useMemo(() => (trip ? buildDays(trip) : []), [trip]);
  const stays = useMemo(
    () => (trip?.destinations || []).flatMap((d) => (d.stays || []).map((s) => ({ ...s, stopName: d.name }))),
    [trip]
  );
  const cover = preview?.coverPhotoUrl || idea.photos?.[0]?.url || trip?.coverPhotoUrl || null;
  const photos = useMemo(() => {
    const own = (idea.photos || []).filter((p) => p?.url);
    if (own.length) return own;
    return cover ? [{ url: cover }] : [];
  }, [idea.photos, cover]);

  const dayCount = days.length || preview?.days || 0;
  const nights = Math.max(0, dayCount - 1);
  const facts = [
    dayCount && { key: 'len', icon: 'calendar-outline', text: `${plural(dayCount, 'day')}${nights ? `, ${plural(nights, 'night')}` : ''}` },
    (idea.bestTime || preview?.bestTime) && { key: 'when', icon: 'sunny-outline', text: idea.bestTime || preview?.bestTime },
    idea.pace && { key: 'pace', icon: 'walk-outline', text: `${idea.pace} pace` },
  ].filter(Boolean);

  // ── Opening from the card, and closing back into it ──
  // open: 0 = the photo is the card, 1 = it fills the screen.
  const open = useSharedValue(origin ? 0 : 1);
  // The growing photo, shown while opening and closing (the page's own photo sits under it).
  const flyer = useSharedValue(origin ? 1 : 0);
  // The page itself (its photo under the growing one, and the words on it). By time, not by
  // how far the photo has grown: the ease-out's last few percent are slow, and the words
  // shouldn't wait for them. Shown just past halfway, when the photo has all but filled the screen.
  const pageIn = useSharedValue(origin ? 0 : 1);
  // The words on the photo: they come in one after another (see wordStyle).
  const wordsIn = useSharedValue(origin ? 0 : 1);
  useEffect(() => {
    if (!origin) return;
    open.value = withTiming(1, GROW, (done) => {
      if (done) flyer.value = withTiming(0, { duration: 120 });
    });
    pageIn.value = withDelay(Math.round(GROW.duration * 0.45), withTiming(1, { duration: 180 }));
    wordsIn.value = withDelay(Math.round(GROW.duration * 0.4), withTiming(1, WORDS));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const scrollY = useSharedValue(0);
  const closing = useRef(false);
  useEffect(() => {
    if (!origin) return undefined;
    return navigation.addListener('beforeRemove', (e) => {
      if (closing.current) return;
      e.preventDefault();
      closing.current = true;
      const leave = () => navigation.dispatch(e.data.action);
      // At the photo: it shrinks back into the card. Down in the plan: the page just fades.
      flyer.value = scrollY.value > 40 ? 0 : 1;
      wordsIn.value = withTiming(0, { duration: 160 });
      pageIn.value = withDelay(60, withTiming(0, { duration: 160 }));
      open.value = withTiming(0, SHRINK, (done) => {
        if (done) scheduleOnRN(leave);
      });
    });
  }, [navigation, origin, open, flyer, pageIn, wordsIn, scrollY]);

  const fromCard = origin || { x: 0, y: 0, width: SCREEN_W, height: SCREEN_H };
  const flyerStyle = useAnimatedStyle(() => ({
    opacity: flyer.value,
    left: interpolate(open.value, [0, 1], [fromCard.x, 0]),
    top: interpolate(open.value, [0, 1], [fromCard.y, 0]),
    width: interpolate(open.value, [0, 1], [fromCard.width, SCREEN_W]),
    height: interpolate(open.value, [0, 1], [fromCard.height, SCREEN_H]),
    borderRadius: interpolate(open.value, [0, 1], [CARD_RADIUS, 0]),
  }));
  // The page shows once the photo is (nearly) full screen: the screen below shows until then.
  const pageStyle = useAnimatedStyle(() => ({ opacity: pageIn.value }));
  // The growing photo darkens as it grows, to the page's own shading: no jump when the page shows.
  const flyerShadeStyle = useAnimatedStyle(() => ({ opacity: open.value }));
  // Each line of words fades in and rises a little, a beat after the one above it.
  const word0 = useAnimatedStyle(() => wordStyle(wordsIn.value, 0));
  const word1 = useAnimatedStyle(() => wordStyle(wordsIn.value, 1));
  const word2 = useAnimatedStyle(() => wordStyle(wordsIn.value, 2));
  const word3 = useAnimatedStyle(() => wordStyle(wordsIn.value, 3));
  const word4 = useAnimatedStyle(() => wordStyle(wordsIn.value, 4));

  // ── Scrolling: the plan comes up over the photo ──
  const scrollRef = useAnimatedRef();
  const onScroll = useAnimatedScrollHandler((e) => { scrollY.value = e.contentOffset.y; });
  // The photo moves slower than the sheet, and stretches when pulled down.
  const photoStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: scrollY.value > 0 ? scrollY.value * 0.45 : scrollY.value / 2 },
      { scale: scrollY.value < 0 ? 1 + -scrollY.value / SCREEN_H : 1 },
    ],
  }));
  const [barOn, setBarOn] = useState(false);
  useAnimatedReaction(
    () => scrollY.value > BAR_FROM,
    (on, was) => { if (on !== was) scheduleOnRN(setBarOn, on); }
  );
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [BAR_FROM - 60, BAR_FROM], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(scrollY.value, [BAR_FROM - 60, BAR_FROM], [16, 0], Extrapolation.CLAMP) }],
  }));
  const toPlan = () => scrollRef.current?.scrollTo({ y: SCREEN_H - insets.top - 64, animated: true });

  // The hero's photos (swipe through).
  const [photoIndex, setPhotoIndex] = useState(0);
  const credit = photos[photoIndex]?.credit;

  // "Use this plan": sign in first if needed, then pick the dates.
  const [sheetOpen, setSheetOpen] = useState(false);
  const startUsing = useCallback(() => {
    if (!trip) return;
    if (isAuthenticated) { setSheetOpen(true); return; }
    showSignIn({ title: 'Sign in to use this plan', onSignedIn: () => setSheetOpen(true) });
  }, [trip, isAuthenticated]);

  const close = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('ExploreHome'));

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" />
      <Animated.View style={[styles.page, pageStyle]}>
        <Animated.ScrollView
          ref={scrollRef}
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* The photo, full screen */}
          <View style={styles.hero}>
            <Animated.View style={[styles.heroPhotos, photoStyle]}>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / SCREEN_W))}
                accessibilityLabel="Trip photos"
              >
                {photos.map((p, i) => (
                  <PlaceImage
                    key={`${p.url}-${i}`}
                    source={{ uri: p.url }}
                    style={styles.heroPhoto}
                    contentFit="cover"
                  />
                ))}
              </ScrollView>
            </Animated.View>
            <LinearGradient
              colors={HERO_SHADE}
              locations={HERO_SHADE_AT}
              style={styles.fill}
              pointerEvents="none"
            />
            {!!credit && (
              <Text style={[styles.credit, { top: insets.top + 20 }]} numberOfLines={1}>Photo: {credit}</Text>
            )}
            <View style={[styles.heroText, { paddingBottom: insets.bottom + 36 }]}>
              <Animated.View style={[styles.heroTop, word0]}>
                <View style={styles.tag}>
                  <Ionicons name="sparkles" size={12} color="#FFFFFF" />
                  <Text style={styles.tagText}>Wayraa plan</Text>
                </View>
                {photos.length > 1 && (
                  <View style={styles.dots} pointerEvents="none">
                    {photos.map((p, i) => <View key={`${p.url}-${i}`} style={[styles.dot, i === photoIndex && styles.dotOn]} />)}
                  </View>
                )}
              </Animated.View>
              <Animated.Text style={[styles.heroTitle, word1]}>{name}</Animated.Text>
              {!!description && <Animated.Text style={[styles.heroDescription, word2]} numberOfLines={3}>{description}</Animated.Text>}
              {!!facts.length && (
                <Animated.View style={[styles.chips, word3]}>
                  {facts.map((f) => (
                    <View key={f.key} style={styles.chip}>
                      <Ionicons name={f.icon} size={13} color="#FFFFFF" />
                      <Text style={styles.chipText}>{f.text}</Text>
                    </View>
                  ))}
                </Animated.View>
              )}
              <Animated.View style={[styles.ctaRow, word4]}>
                <TouchableOpacity
                  style={[styles.cta, !trip && styles.ctaWaiting]}
                  onPress={startUsing}
                  disabled={!trip}
                  activeOpacity={0.9}
                  accessibilityRole="button"
                  accessibilityLabel="Use this plan"
                >
                  {trip ? <Text style={styles.ctaText}>Use this plan</Text> : <ActivityIndicator color="#1C2833" />}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.round}
                  onPress={toPlan}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="See the day-by-day plan"
                >
                  <Ionicons name="chevron-down" size={22} color="#FFFFFF" />
                </TouchableOpacity>
              </Animated.View>
            </View>
          </View>

          {/* The plan, as a sheet over the photo */}
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 110 }]}>
            <View style={styles.grabber} />
            {!trip ? (
              <ActivityIndicator style={styles.loading} color={COLORS.accent} />
            ) : (
              <>
                {/* The route: only with more than one stop (one place has no route). */}
                {(trip.destinations || []).length > 1 && (
                  <>
                    <Text style={[styles.section, styles.sectionFirst]}>The route</Text>
                    <Route trip={trip} legs={idea.legs || []} />
                  </>
                )}

                {!!days.length && (
                  <>
                    <Text style={styles.section}>Day by day</Text>
                    <DayCarousel days={days} ideaDays={idea.days} tripName={name} />
                  </>
                )}

                {!!stays.length && (
                  <>
                    <Text style={styles.section}>Where to stay</Text>
                    {stays.map((s) => (
                      <View key={s.id} style={styles.stay}>
                        <View style={styles.stayIcon}>
                          <Ionicons name="bed-outline" size={18} color={COLORS.textPrimary} />
                        </View>
                        <View style={styles.flex}>
                          <Text style={styles.stayKicker}>
                            {s.stopName.toUpperCase()}{nightsLabel(s, trip.startDate) ? ` · ${nightsLabel(s, trip.startDate).toUpperCase()}` : ''}
                          </Text>
                          <Text style={styles.stayName}>{s.placeName}</Text>
                        </View>
                      </View>
                    ))}
                  </>
                )}
              </>
            )}
          </View>
        </Animated.ScrollView>

        {/* Use this plan, once the big button has scrolled away */}
        <Animated.View
          style={[styles.bar, { paddingBottom: insets.bottom + SIZES.spacing_sm }, barStyle]}
          pointerEvents={barOn ? 'auto' : 'none'}
        >
          <View style={styles.flex}>
            <Text style={styles.barTitle} numberOfLines={1}>{facts[0]?.text || name}</Text>
            <Text style={styles.barSub} numberOfLines={1}>Free · every day planned</Text>
          </View>
          <TouchableOpacity style={styles.use} onPress={startUsing} disabled={!trip} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel="Use this plan">
            <Text style={styles.useText}>Use this plan</Text>
          </TouchableOpacity>
        </Animated.View>

        <TouchableOpacity
          style={[styles.close, { top: insets.top + 10 }]}
          onPress={close}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
        >
          <Ionicons name="close" size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </Animated.View>

      {/* The card's photo, growing to fill the screen (and back on close) */}
      {!!origin && !!cover && (
        <Animated.View style={[styles.flyer, flyerStyle]} pointerEvents="none">
          <PlaceImage source={{ uri: cover }} style={styles.fill} contentFit="cover" />
          <Animated.View style={[styles.fill, flyerShadeStyle]}>
            <LinearGradient colors={HERO_SHADE} locations={HERO_SHADE_AT} style={styles.fill} />
          </Animated.View>
        </Animated.View>
      )}

      <DuplicateTripSheet
        visible={sheetOpen}
        trip={trip ? { shareId, name: trip.name, startDate: trip.startDate, endDate: trip.endDate } : null}
        copy={(fields) => copyTripIdea(shareId, fields)}
        onClose={() => setSheetOpen(false)}
        onDone={(created) => {
          setSheetOpen(false);
          navigation.navigate('TripDetail', { tripId: created.id, tripName: created.name });
        }}
      />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  root: { flex: 1 },
  // The sheet's colour: what shows past the end of the plan (the photo has its own black).
  page: { flex: 1, backgroundColor: COLORS.backgroundWarm },
  scrollContent: { flexGrow: 1 },
  flex: { flex: 1, minWidth: 0 },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  flyer: { position: 'absolute', overflow: 'hidden', backgroundColor: COLORS.sand },

  // The photo, full screen
  hero: { width: SCREEN_W, height: SCREEN_H, overflow: 'hidden', backgroundColor: '#000000' },
  heroPhotos: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  heroPhoto: { width: SCREEN_W, height: SCREEN_H },
  credit: {
    position: 'absolute',
    left: SIZES.spacing_lg,
    maxWidth: '60%',
    fontSize: 10,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.75)',
    includeFontPadding: false,
  },
  heroText: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: SIZES.spacing_lg },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SIZES.spacing_md },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  tagText: { fontSize: SIZES.xs, fontFamily: 'Poppins_600SemiBold', color: '#FFFFFF', includeFontPadding: false },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.4)' },
  dotOn: { width: 18, backgroundColor: '#FFFFFF' },
  heroTitle: { fontSize: 40, lineHeight: 46, letterSpacing: -0.6, fontFamily: 'Poppins_700Bold', color: '#FFFFFF', includeFontPadding: false },
  heroDescription: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.base,
    lineHeight: 23,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.78)',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: SIZES.spacing_md },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  chipText: { fontSize: SIZES.xs, fontFamily: 'Poppins_500Medium', color: '#FFFFFF', includeFontPadding: false },
  ctaRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md, marginTop: SIZES.spacing_lg },
  cta: {
    flex: 1,
    height: 54,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  ctaWaiting: { opacity: 0.85 },
  ctaText: { fontSize: SIZES.base + 1, fontFamily: 'Poppins_600SemiBold', color: '#1C2833', includeFontPadding: false },
  round: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  close: {
    position: 'absolute',
    right: SIZES.spacing_base,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },

  // The plan, as a sheet over the photo
  sheet: {
    marginTop: -28,
    minHeight: SCREEN_H * 0.6,
    paddingHorizontal: SIZES.spacing_base,
    flexGrow: 1,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: COLORS.backgroundWarm,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginTop: 10, backgroundColor: isDark ? 'rgba(201,214,226,0.25)' : 'rgba(28,40,51,0.15)' },
  loading: { marginTop: SIZES.spacing_xl },
  section: {
    marginTop: SIZES.spacing_xl,
    marginBottom: SIZES.spacing_md,
    fontSize: SIZES.lg + 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  sectionFirst: { marginTop: SIZES.spacing_lg },
  stops: { marginTop: SIZES.spacing_md, padding: SIZES.spacing_base, borderRadius: 20, backgroundColor: COLORS.surface },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stopN: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.accent },
  stopNText: { fontSize: 12, fontFamily: 'Poppins_700Bold', color: '#FFFFFF', includeFontPadding: false },
  stopName: { flex: 1, fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  stopNights: { fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },
  leg: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingLeft: 6 },
  legLine: { position: 'absolute', left: 12, top: 0, bottom: 0, width: 2, backgroundColor: isDark ? 'rgba(201,214,226,0.18)' : 'rgba(28,40,51,0.1)' },
  legIcon: { color: COLORS.textMuted },
  legText: { marginLeft: 22, flexShrink: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  progress: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md, marginBottom: SIZES.spacing_md },
  segments: { flex: 1, flexDirection: 'row', gap: 4 },
  segmentHit: { flex: 1, paddingVertical: 8 },
  segment: { height: 4, borderRadius: 2, backgroundColor: isDark ? 'rgba(201,214,226,0.18)' : 'rgba(28,40,51,0.12)' },
  segmentOn: { backgroundColor: COLORS.accent },
  progressText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textSecondary, includeFontPadding: false },
  dayFrame: { marginHorizontal: -SIZES.spacing_base, overflow: 'hidden' },
  dayCards: { paddingHorizontal: SIZES.spacing_base, gap: DAY_GAP, alignItems: 'flex-start' },
  dayCard: { width: DAY_CARD_W, padding: SIZES.spacing_base, borderRadius: 22, backgroundColor: COLORS.surface },
  dayPhotoWrap: { borderRadius: 16, overflow: 'hidden', backgroundColor: COLORS.sand },
  dayBadge: { position: 'absolute', left: 14, bottom: 10 },
  dayBadgeLabel: { fontSize: 10, letterSpacing: 1.4, fontFamily: 'Poppins_700Bold', color: 'rgba(255,255,255,0.85)', includeFontPadding: false },
  dayBadgeN: { fontSize: 38, lineHeight: 42, letterSpacing: -1, fontFamily: 'Poppins_700Bold', color: '#FFFFFF', includeFontPadding: false },
  dayBadgePlain: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  dayBadgeLabelPlain: { fontSize: 11, letterSpacing: 1.4, fontFamily: 'Poppins_700Bold', color: COLORS.textMuted, includeFontPadding: false },
  dayBadgeNPlain: { fontSize: 38, lineHeight: 42, letterSpacing: -1, fontFamily: 'Poppins_700Bold', color: COLORS.accent, includeFontPadding: false },
  dayMap: { marginTop: SIZES.spacing_md },
  dayMapEmpty: { height: DAY_MAP_HEIGHT, borderRadius: 20, backgroundColor: COLORS.sand },
  itemN: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.accent },
  itemNText: { fontSize: 10, fontFamily: 'Poppins_700Bold', color: '#FFFFFF', includeFontPadding: false },
  dayPhoto: { width: '100%', aspectRatio: 16 / 10 },
  dayCredit: { marginTop: 4, textAlign: 'right', fontSize: 10, fontFamily: 'Poppins_400Regular', color: COLORS.textMuted, includeFontPadding: false },
  dayKicker: { marginTop: SIZES.spacing_md, fontSize: 10, letterSpacing: 0.6, fontFamily: 'Poppins_700Bold', color: COLORS.accentText, includeFontPadding: false },
  dayTitle: { marginTop: 4, fontSize: SIZES.xl, lineHeight: 28, fontFamily: 'Poppins_700Bold', color: COLORS.textPrimary, includeFontPadding: false },
  daySummary: { marginTop: 6, fontSize: SIZES.sm, lineHeight: 21, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary },
  timeline: { marginTop: SIZES.spacing_base },
  item: { flexDirection: 'row', gap: 10 },
  itemTime: { width: 64, paddingTop: 1, fontSize: 11, lineHeight: 16, fontFamily: 'Poppins_600SemiBold', color: COLORS.textSecondary, includeFontPadding: false },
  itemRail: { width: 20, alignItems: 'center' },
  itemDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2.5, backgroundColor: COLORS.surface, marginTop: 2 },
  itemLine: { flex: 1, width: 2, marginVertical: 3, backgroundColor: isDark ? 'rgba(201,214,226,0.18)' : 'rgba(28,40,51,0.1)' },
  itemCat: { fontSize: 10, letterSpacing: 0.6, fontFamily: 'Poppins_700Bold', includeFontPadding: false },
  itemTitle: { marginTop: 2, fontSize: SIZES.base, lineHeight: 21, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  itemNotes: { marginTop: 3, marginBottom: SIZES.spacing_base, fontSize: SIZES.sm, lineHeight: 20, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary },
  next: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, paddingTop: SIZES.spacing_md },
  nextText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText, includeFontPadding: false },
  stay: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: SIZES.spacing_sm, padding: SIZES.spacing_base, borderRadius: 18, backgroundColor: COLORS.surface },
  stayIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.sand },
  stayKicker: { fontSize: 10, letterSpacing: 0.6, fontFamily: 'Poppins_700Bold', color: COLORS.textMuted, includeFontPadding: false },
  stayName: { marginTop: 3, fontSize: SIZES.base, lineHeight: 21, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },

  // Use this plan, once the big button has scrolled away
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingTop: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    backgroundColor: COLORS.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: isDark ? 'rgba(201,214,226,0.12)' : 'rgba(28,40,51,0.08)',
  },
  barTitle: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  barSub: { marginTop: 2, fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  use: { height: 48, paddingHorizontal: SIZES.spacing_xl, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.accent },
  useText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: '#FFFFFF', includeFontPadding: false },
}));
