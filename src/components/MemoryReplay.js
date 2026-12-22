import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Modal, Platform, useWindowDimensions } from 'react-native';
import Animated, {
  FadeInDown,
  FadeIn,
  useReducedMotion,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withDelay,
  Easing,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Svg, { Defs, RadialGradient, Stop, Circle, Pattern, Rect } from 'react-native-svg';
import MapView, { Marker, Polyline, PROVIDER_DEFAULT } from 'react-native-maps';
import Image from './PlaceImage';
import { MUTED_STYLE_DARK } from './DayMap';
import { formatMoney } from '../utils/money';

/**
 * A finished trip, told one slide at a time, full screen ("Day replay"). A
 * progress bar on top (tap a segment to jump), the trip's name and dates, one
 * big card (tap its left part to go back, the rest to go on), a line under
 * it, and See full trip.
 *
 * The trip tells itself as a story: first a collage of your story's photos
 * (or, with none yet, the trip's cover), then the route on a map (drawn
 * stop to stop), the days, the plans, the money and who came. With no
 * photos yet, a last card asks for them. "Read story" (or "Add photos")
 * sits beside See full trip throughout.
 *
 * No auto-advance; "next" on the last slide closes it, as does Back.
 * Reduce Motion: no drift, no counting, no drawing; everything just shows.
 *
 * @param {{ trip, collage: string[], photoCount, cover, story: { id, title } | null, place, dates, empty } | null} memory
 * @param {() => void} onClose
 * @param {(trip) => void} onOpenTrip
 * @param {(trip) => void} onAddPhotos
 * @param {(story) => void} onReadStory
 */

const BG = '#0F141C';
const TEXT = '#F2EFEA';
const TEXT_2 = '#A9B2BF';
const SOFT = 'rgba(242,239,234,0.8)';
const LIGHT = '#F7F4EE';
const ON_LIGHT = '#14181F';
const ACCENT = '#DB633B';
const GOOD = '#7CC08A';
// Design sizes at a 390-wide screen.
const PHOTO_H = 446;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
// Each numbers slide: its base gradient (dark enough for white text) and
// two glows that drift slowly over it.
const LOOKS = {
  days: { base: ['#1E3157', '#0F1729'], glow: ['#4C7BD1', '#8E6BD8'] },
  plans: { base: ['#22391F', '#101B10'], glow: ['#5FAF62', '#C9B458'] },
  money: { base: ['#4A3216', '#1F160C'], glow: ['#E0A045', '#DB633B'] },
  people: { base: ['#35224F', '#170F24'], glow: ['#9B6BE0', '#E06BA8'] },
  end: { base: ['#5A2616', '#1E0D08'], glow: ['#F08A5D', '#E0A045'] },
};

/** A Cloudinary photo cropped to w × h around what matters (faces first). */
export function cloudinaryFill(url, w, h) {
  if (!url || typeof url !== 'string' || !url.includes('res.cloudinary.com')) return url;
  const marker = '/image/upload/';
  const at = url.indexOf(marker);
  if (at < 0) return url;
  const rest = url.slice(at + marker.length);
  if (/^[a-z]{1,3}_[^/]*\//.test(rest)) return url;
  return `${url.slice(0, at + marker.length)}w_${Math.round(w)},h_${Math.round(h)},c_fill,g_auto,q_auto,f_auto/${rest}`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const shortName = (name) => (name || '').split(',')[0].trim();
const dateOf = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
const dayMonth = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;

/** Straight-line km between two stops. */
function km(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * A trip with no photos, as slides: only the ones it has something for, so a
 * bare trip never shows "0 plans".
 */
function tripSlides(memory, place) {
  const { trip } = memory;
  const slides = memory.collage?.length
    ? [{
      kind: 'collage',
      key: 'collage',
      photos: memory.collage,
      more: Math.max(0, (memory.photoCount || 0) - memory.collage.length),
      line: `${plural(memory.photoCount || memory.collage.length, 'photo', 'photos')} from ${place}`,
    }]
    : [{ kind: 'cover', key: 'cover', uri: memory.cover, line: `Looking back at ${place}` }];

  const stops = (Array.isArray(trip.stops) ? trip.stops : [])
    .filter((st) => Number.isFinite(st?.latitude) && Number.isFinite(st?.longitude))
    .map((st) => ({ name: shortName(st.name), latitude: st.latitude, longitude: st.longitude }));
  if (stops.length) {
    let distance = 0;
    for (let i = 1; i < stops.length; i += 1) distance += km(stops[i - 1], stops[i]);
    slides.push({
      kind: 'route',
      key: 'route',
      stops,
      distance: Math.round(distance),
      line: stops.length > 1 ? `${plural(stops.length, 'stop', 'stops')} along the way` : `Where you went`,
    });
  }

  const s = dateOf(trip.startDate);
  const e = dateOf(trip.endDate);
  if (s && e) {
    const days = Math.round((e - s) / DAY_MS) + 1;
    if (days > 0) {
      slides.push({
        kind: 'days',
        key: 'days',
        value: days,
        unit: days === 1 ? 'day' : 'days',
        start: s,
        sub: days > 1 ? `${plural(days - 1, 'night', 'nights')} · ${dayMonth(s)} → ${dayMonth(e)}` : dayMonth(s),
        line: days === 1 ? `A day in ${place}` : `${days} days in ${place}`,
      });
    }
  }

  const sum = trip.summary || {};
  if (sum.itineraryItems > 0) {
    slides.push({
      kind: 'plans',
      key: 'plans',
      value: sum.itineraryItems,
      unit: sum.itineraryItems === 1 ? 'plan' : 'plans',
      sub: sum.plannedDays > 0 ? `Over ${plural(sum.plannedDays, 'day', 'days')}` : 'On the itinerary',
      line: 'The plan you made',
    });
  }

  const spent = Number(sum.spent) || 0;
  const people = trip.memberCount || 0;
  const members = (Array.isArray(trip.members) ? trip.members : []).slice(0, 4);
  if (spent > 0) {
    slides.push({
      kind: 'money',
      key: 'money',
      value: spent,
      currency: trip.currency,
      budget: Number(trip.totalBudget) || 0,
      people,
      members,
      unit: people > 1 ? 'spent together' : 'spent',
      line: 'What it all came to',
    });
  }

  if (people > 1) {
    slides.push({ kind: 'people', key: 'people', count: people, members, line: `${plural(people, 'traveller', 'travellers')}, one trip` });
  }

  // No photos yet: a last card asking for them. A trip with a story ends on
  // its last fact (its photos were the first slide).
  if (!memory.collage?.length) slides.push({ kind: 'end', key: 'end', line: 'Your photos go here' });
  return slides;
}

/** A number that counts up from 0 when the slide arrives. */
function useCountUp(target, reduced, { duration = 1100, delay = 200 } = {}) {
  const [value, setValue] = useState(reduced ? target : 0);
  useEffect(() => {
    if (reduced) {
      setValue(target);
      return undefined;
    }
    let raf;
    let start = null;
    const step = (ts) => {
      if (start == null) start = ts;
      const k = Math.min(1, (ts - start) / duration);
      setValue(target * (1 - (1 - k) ** 3));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    const t = setTimeout(() => { raf = requestAnimationFrame(step); }, delay);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
    };
  }, [target, reduced, duration, delay]);
  return value;
}

/**
 * Arrives without a bounce: fades in while growing a little (to full size,
 * never past it), after `delay` ms.
 */
function settle(delay = 0) {
  return () => {
    'worklet';
    return {
      initialValues: { opacity: 0, transform: [{ scale: 0.88 }] },
      animations: {
        opacity: withDelay(delay, withTiming(1, { duration: 260 })),
        transform: [{ scale: withDelay(delay, withTiming(1, { duration: 340, easing: Easing.out(Easing.cubic) })) }],
      },
    };
  };
}

/** Rises in a moment after the slide arrives. */
function Rise({ delay = 0, reduced, children, style }) {
  return (
    <Animated.View style={style} entering={reduced ? undefined : FadeInDown.duration(420).delay(delay)}>
      {children}
    </Animated.View>
  );
}

/** A soft round glow that drifts back and forth. */
function Glow({ color, size, x, y, dx, dy, duration, reduced }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (!reduced) t.set(withRepeat(withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [t, reduced, duration]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: dx * t.get() }, { translateY: dy * t.get() }],
  }));
  const id = `g${color.slice(1)}`;
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: x - size / 2, top: y - size / 2, width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity="0.55" />
            <Stop offset="1" stopColor={color} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

/** Faint dots over the card, like paper. */
function Dots() {
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
          <Circle cx="2" cy="2" r="1" fill="#FFFFFF" fillOpacity="0.07" />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#dots)" />
    </Svg>
  );
}

/** A numbers slide's card: its gradient, two drifting glows, dots, a faint icon. */
function Panel({ kind, icon, size, reduced, children, center = false }) {
  const look = LOOKS[kind];
  const { w, h } = size;
  return (
    <View style={styles.fill}>
      <LinearGradient colors={look.base} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fill} />
      {w > 0 && (
        <>
          <Glow color={look.glow[0]} size={w * 1.1} x={w * 0.15} y={h * 0.12} dx={w * 0.25} dy={h * 0.15} duration={7000} reduced={reduced} />
          <Glow color={look.glow[1]} size={w * 0.95} x={w * 0.95} y={h * 0.85} dx={-w * 0.3} dy={-h * 0.12} duration={9000} reduced={reduced} />
        </>
      )}
      <Dots />
      <Ionicons name={icon} size={220} color="rgba(255,255,255,0.05)" style={styles.watermark} />
      <View style={[styles.panelBody, center && styles.panelCenter]}>{children}</View>
    </View>
  );
}

/** The big number: room above and below so no digit is clipped. */
function Big({ children, small = false }) {
  return (
    <Text style={[styles.big, small && styles.bigSmall]} numberOfLines={1} allowFontScaling={false}>
      {children}
    </Text>
  );
}

/** Cover: the trip's photo and its name. */
function CoverSlide({ slide, place, dates, reduced }) {
  return (
    <View style={styles.fill}>
      {slide.uri ? (
        <Image source={{ uri: slide.uri }} style={styles.fill} contentFit="cover" cachePolicy="memory-disk" accessibilityIgnoresInvertColors />
      ) : (
        <LinearGradient colors={LOOKS.days.base} style={styles.fill} />
      )}
      <LinearGradient colors={['rgba(10,14,12,0)', 'rgba(10,14,12,0.9)']} style={styles.coverFade} />
      <View style={styles.coverWords}>
        <Rise reduced={reduced}><Text style={styles.kicker}>A TRIP TO</Text></Rise>
        <Rise reduced={reduced} delay={80}>
          <Text style={styles.coverPlace} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>{place}</Text>
        </Rise>
        {!!dates && <Rise reduced={reduced} delay={160}><Text style={styles.cardSub}>{dates}</Text></Rise>}
      </View>
    </View>
  );
}

/**
 * A numbered pin. Its picture is taken once it has drawn, then left alone
 * (Android redraws a tracked marker on every map change, and a marker that
 * isn't tracked from the start can come out blank).
 */
function Pin({ stop, n, end }) {
  const [track, setTrack] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setTrack(false), 600);
    return () => clearTimeout(t);
  }, []);
  return (
    <Marker coordinate={stop} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={track}>
      <View style={[styles.pin, end && styles.pinEnd]}>
        <Text style={styles.pinText}>{n}</Text>
      </View>
    </Marker>
  );
}

/** Route: a dark map, the line drawing itself from stop to stop, pins as it reaches them. */
function RouteSlide({ slide, size, reduced }) {
  const { stops } = slide;
  const { w, h } = size;
  const legs = stops.length - 1;
  // How far the line has got, in legs: 1.5 is halfway from stop 2 to stop 3.
  // One leg at a time, each from its stop to the next, with a pause at
  // every stop as its pin appears.
  const [at, setAt] = useState(reduced || legs < 1 ? legs : 0);
  useEffect(() => {
    if (reduced || legs < 1) return undefined;
    let raf;
    let start = null;
    const LEG = 1400;
    const PAUSE = 450;
    const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2);
    const step = (ts) => {
      if (start == null) start = ts;
      const t = ts - start;
      const leg = Math.min(legs - 1, Math.floor(t / (LEG + PAUSE)));
      const into = t - leg * (LEG + PAUSE);
      const now = leg + ease(Math.min(1, into / LEG));
      setAt(Math.min(legs, now));
      if (now < legs) raf = requestAnimationFrame(step);
    };
    const t = setTimeout(() => { raf = requestAnimationFrame(step); }, 500);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
    };
  }, [reduced, legs]);

  // The map framed on the stops, a little south so they sit above the words.
  const region = useMemo(() => {
    const lats = stops.map((s) => s.latitude);
    const lngs = stops.map((s) => s.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const latitudeDelta = Math.max((maxLat - minLat) * 2.2, 0.12);
    const longitudeDelta = Math.max((maxLng - minLng) * 1.6, 0.12);
    return {
      latitude: (minLat + maxLat) / 2 - latitudeDelta * 0.12,
      longitude: (minLng + maxLng) / 2,
      latitudeDelta,
      longitudeDelta,
    };
  }, [stops]);

  // Each leg its own line, so the ones already drawn stay put while the
  // next grows: whole legs, then part of the current one.
  const point = (st) => ({ latitude: st.latitude, longitude: st.longitude });
  const whole = Math.floor(at);
  const lines = [];
  for (let i = 0; i < Math.min(whole, legs); i += 1) lines.push([point(stops[i]), point(stops[i + 1])]);
  if (whole < legs && at > whole) {
    const a = stops[whole];
    const b = stops[whole + 1];
    const f = at - whole;
    lines.push([point(a), { latitude: a.latitude + (b.latitude - a.latitude) * f, longitude: a.longitude + (b.longitude - a.longitude) * f }]);
  }
  const names = stops.map((s) => s.name);

  return (
    <View style={styles.fill}>
      {w > 0 && (
        <MapView
          provider={PROVIDER_DEFAULT}
          style={{ width: w, height: h }}
          initialRegion={region}
          pointerEvents="none"
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          showsPointsOfInterest={false}
          showsCompass={false}
          userInterfaceStyle="dark"
          customMapStyle={Platform.OS === 'android' ? MUTED_STYLE_DARK : undefined}
        >
          {/* Dotted: round caps on very short dashes make dots. */}
          {lines.map((coords, i) => (
            <Polyline
              key={`leg${i}`}
              coordinates={coords}
              strokeColor={ACCENT}
              strokeWidth={3}
              lineCap="round"
              lineJoin="round"
              lineDashPattern={[1, 8]}
            />
          ))}
          {stops.map((s, i) => (legs === 0 || at >= i - 0.001) && (
            <Pin key={`${s.name}${i}`} stop={s} n={i + 1} end={i === 0 || i === legs} />
          ))}
        </MapView>
      )}
      <LinearGradient colors={['rgba(15,20,28,0.85)', 'rgba(15,20,28,0)']} style={styles.mapFadeTop} pointerEvents="none" />
      <LinearGradient colors={['rgba(15,20,28,0)', 'rgba(15,20,28,0.95)']} style={styles.mapFadeBottom} pointerEvents="none" />
      <View style={styles.mapTop} pointerEvents="none">
        <Rise reduced={reduced}><Text style={styles.kicker}>THE ROUTE</Text></Rise>
      </View>
      <View style={styles.mapBottom} pointerEvents="none">
        <Rise reduced={reduced} delay={150}>
          <Text style={styles.routeNames} numberOfLines={3}>{names.join('  →  ')}</Text>
        </Rise>
        {slide.distance > 0 && (
          <Rise reduced={reduced} delay={260}>
            <Text style={styles.cardSub}>About {slide.distance.toLocaleString('en-IN')} km between stops</Text>
          </Rise>
        )}
      </View>
    </View>
  );
}

/** Days: the count, and a dot per day lighting up in turn. */
function DaysSlide({ slide, size, reduced }) {
  const n = Math.round(useCountUp(slide.value, reduced, { duration: 700 }));
  const shown = Math.min(slide.value, 14);
  return (
    <Panel kind="days" icon="calendar" size={size} reduced={reduced}>
      <Rise reduced={reduced}><Text style={styles.kicker}>TIME AWAY</Text></Rise>
      <Big>{n}</Big>
      <Rise reduced={reduced} delay={140}><Text style={styles.unit}>{slide.unit}</Text></Rise>
      <View style={styles.dayRow}>
        {Array.from({ length: shown }, (_, i) => {
          const day = new Date(slide.start.getTime() + i * DAY_MS);
          return (
            <Animated.View
              key={i}
              entering={reduced ? undefined : settle(300 + i * 70)}
              style={styles.day}
            >
              <Text style={styles.dayLetter}>{WEEKDAYS[day.getUTCDay()]}</Text>
              <Text style={styles.dayNum}>{day.getUTCDate()}</Text>
            </Animated.View>
          );
        })}
        {slide.value > shown && <Text style={styles.dayMore}>+{slide.value - shown}</Text>}
      </View>
      <Rise reduced={reduced} delay={300 + shown * 70}><Text style={styles.cardSub}>{slide.sub}</Text></Rise>
    </Panel>
  );
}

/** Plans: the count, and ticks filling in. */
function PlansSlide({ slide, size, reduced }) {
  const n = Math.round(useCountUp(slide.value, reduced));
  const ticks = Math.min(slide.value, 10);
  return (
    <Panel kind="plans" icon="list" size={size} reduced={reduced}>
      <Rise reduced={reduced}><Text style={styles.kicker}>ON THE PLAN</Text></Rise>
      <Big>{n}</Big>
      <Rise reduced={reduced} delay={140}><Text style={styles.unit}>{slide.unit}</Text></Rise>
      <View style={styles.tickRow}>
        {Array.from({ length: ticks }, (_, i) => (
          <Animated.View key={i} entering={reduced ? undefined : settle(250 + i * 90)} style={styles.tick}>
            <Ionicons name="checkmark" size={14} color="#162616" />
          </Animated.View>
        ))}
      </View>
      <Rise reduced={reduced} delay={300}><Text style={styles.cardSub}>{slide.sub}</Text></Rise>
    </Panel>
  );
}

/** Money: the total counting up, the budget bar filling, each person's share popping in. */
function MoneySlide({ slide, size, reduced }) {
  const amount = useCountUp(slide.value, reduced, { duration: 1400 });
  const text = formatMoney(Math.round(amount), slide.currency);
  const finalText = formatMoney(slide.value, slide.currency);
  const fill = useSharedValue(reduced ? 1 : 0);
  const share = slide.budget > 0 ? Math.min(1, slide.value / slide.budget) : 0;
  useEffect(() => {
    if (!reduced) fill.set(withDelay(500, withTiming(1, { duration: 1100, easing: Easing.out(Easing.cubic) })));
  }, [fill, reduced]);
  const barStyle = useAnimatedStyle(() => ({ width: `${share * 100 * fill.get()}%` }));
  const over = slide.budget > 0 && slide.value > slide.budget;
  const each = slide.people > 1 ? formatMoney(Math.round(slide.value / slide.people), slide.currency) : null;
  return (
    <Panel kind="money" icon="wallet" size={size} reduced={reduced}>
      <Rise reduced={reduced}><Text style={styles.kicker}>THE COST</Text></Rise>
      {/* Sized for the final amount, so it doesn't jump as it counts. */}
      <Big small={finalText.length > 5}>{text}</Big>
      <Rise reduced={reduced} delay={140}><Text style={styles.unit}>{slide.unit}</Text></Rise>

      {slide.budget > 0 && (
        <Rise reduced={reduced} delay={300} style={styles.budget}>
          <View style={styles.barTrack}>
            <Animated.View style={[styles.barFill, { backgroundColor: over ? ACCENT : GOOD }, barStyle]} />
          </View>
          <Text style={styles.cardSubTight}>
            {over ? 'Over' : 'Within'} the {formatMoney(slide.budget, slide.currency)} budget
          </Text>
        </Rise>
      )}

      {!!each && (
        <View style={styles.shares}>
          {slide.members.slice(0, 4).map((m, i) => (
            <Animated.View
              key={m.userId || i}
              entering={reduced ? undefined : settle(900 + i * 140)}
              style={styles.shareChip}
            >
              <Face member={m} size={26} />
              <Text style={styles.shareText}>{each}</Text>
            </Animated.View>
          ))}
          {slide.people > slide.members.length && (
            <Animated.View entering={reduced ? undefined : FadeIn.delay(900 + slide.members.length * 140)}>
              <Text style={styles.cardSubTight}>+{slide.people - slide.members.length} more, about {each} each</Text>
            </Animated.View>
          )}
        </View>
      )}
    </Panel>
  );
}

/** A face, or its first letter. */
function Face({ member, size }) {
  return (
    <View style={[styles.face, { width: size, height: size, borderRadius: size / 2 }]}>
      {member?.photoUrl
        ? <ExpoImage source={{ uri: member.photoUrl }} style={styles.faceImg} cachePolicy="memory-disk" />
        : <Text style={[styles.faceInitial, { fontSize: size * 0.4 }]}>{(member?.name || '?').trim().charAt(0).toUpperCase()}</Text>}
    </View>
  );
}

/** People: a slowly turning ring, faces springing onto it, the count in the middle. */
function PeopleSlide({ slide, size, reduced }) {
  const n = Math.round(useCountUp(slide.count, reduced, { duration: 800 }));
  const ring = Math.min(size.w * 0.62, size.h * 0.52, 240);
  const face = Math.round(ring * 0.3);
  const spin = useSharedValue(0);
  useEffect(() => {
    if (!reduced) spin.set(withRepeat(withTiming(1, { duration: 24000, easing: Easing.linear }), -1, false));
  }, [spin, reduced]);
  const ringStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.get() * 360}deg` }] }));
  const others = slide.count - slide.members.length;
  // Faces round the ring; a "+N" bubble takes the next place.
  const seats = [...slide.members.map((m) => ({ m })), ...(others > 0 ? [{ more: others }] : [])];
  const names = slide.members.map((m) => (m?.name || '').split(' ')[0]).filter(Boolean);
  return (
    <Panel kind="people" icon="people" size={size} reduced={reduced} center>
      <Rise reduced={reduced} style={styles.selfCenter}><Text style={styles.kicker}>WHO CAME</Text></Rise>
      <View style={{ width: ring + face, height: ring + face, marginVertical: 8 }}>
        <Animated.View style={[{ position: 'absolute', left: face / 2, top: face / 2, width: ring, height: ring }, ringStyle]}>
          <Svg width={ring} height={ring}>
            <Circle cx={ring / 2} cy={ring / 2} r={ring / 2 - 1} stroke="rgba(242,239,234,0.35)" strokeWidth={1.5} strokeDasharray="4 7" fill="none" />
          </Svg>
        </Animated.View>
        <View style={[styles.ringCentre, { left: face / 2, top: face / 2, width: ring, height: ring }]}>
          <Text style={styles.ringCount} allowFontScaling={false}>{n}</Text>
          <Text style={styles.ringLabel}>travellers</Text>
        </View>
        {seats.map((seat, i) => {
          const angle = (-90 + (i * 360) / seats.length) * (Math.PI / 180);
          const cx = (ring + face) / 2 + (ring / 2) * Math.cos(angle);
          const cy = (ring + face) / 2 + (ring / 2) * Math.sin(angle);
          return (
            <Animated.View
              key={seat.m?.userId || `seat${i}`}
              entering={reduced ? undefined : settle(250 + i * 160)}
              style={{ position: 'absolute', left: cx - face / 2, top: cy - face / 2 }}
            >
              {seat.more ? (
                <View style={[styles.face, styles.moreFace, { width: face, height: face, borderRadius: face / 2 }]}>
                  <Text style={[styles.faceInitial, { fontSize: face * 0.34 }]}>+{seat.more}</Text>
                </View>
              ) : (
                <Face member={seat.m} size={face} />
              )}
            </Animated.View>
          );
        })}
      </View>
      {!!names.length && (
        <Rise reduced={reduced} delay={300 + seats.length * 160} style={styles.selfCenter}>
          <Text style={[styles.cardSubTight, styles.centerText]} numberOfLines={2}>
            {others > 0 ? `${names.join(', ')} and ${plural(others, 'other', 'others')}` : names.join(', ')}
          </Text>
        </Rise>
      )}
    </Panel>
  );
}

/** Last: a camera, a nudge to add photos. */
function EndSlide({ trip, size, reduced }) {
  return (
    <Panel kind="end" icon="images" size={size} reduced={reduced}>
      <Animated.View entering={reduced ? undefined : settle(0)} style={styles.endIcon}>
        <Ionicons name="camera" size={30} color="#FFFFFF" />
      </Animated.View>
      <Rise reduced={reduced} delay={120}>
        <Text style={styles.endTitle}>Add your photos from {trip.name}</Text>
      </Rise>
      <Rise reduced={reduced} delay={220}>
        <Text style={styles.cardSub}>Write a story about the trip and its photos become this replay, one slide each.</Text>
      </Rise>
    </Panel>
  );
}

// The collage's rows, by how many photos: how many side by side in each.
const COLLAGE_ROWS = { 1: [1], 2: [2], 3: [1, 2], 4: [2, 2], 5: [2, 3], 6: [2, 2, 2] };

/** First slide with story photos: all of them as a mosaic, the place over the foot. */
function CollageSlide({ slide, place, dates, reduced }) {
  const rows = COLLAGE_ROWS[slide.photos.length] || COLLAGE_ROWS[6];
  let n = 0;
  return (
    <View style={[styles.fill, styles.collage]}>
      {rows.map((across, r) => (
        <View key={`r${r}`} style={styles.collageRow}>
          {Array.from({ length: across }, () => {
            const i = n;
            n += 1;
            const lastTile = i === slide.photos.length - 1;
            return (
              <Animated.View key={slide.photos[i]} entering={reduced ? undefined : settle(i * 90)} style={styles.collageTile}>
                <Image source={{ uri: slide.photos[i] }} style={styles.fill} contentFit="cover" cachePolicy="memory-disk" accessibilityIgnoresInvertColors />
                {lastTile && slide.more > 0 && (
                  <View style={[styles.fill, styles.collageMore]}>
                    <Text style={styles.collageMoreText}>+{slide.more}</Text>
                  </View>
                )}
              </Animated.View>
            );
          })}
        </View>
      ))}
      <LinearGradient colors={['rgba(10,14,12,0)', 'rgba(10,14,12,0.88)']} style={styles.coverFade} pointerEvents="none" />
      <View style={styles.coverWords} pointerEvents="none">
        <Rise reduced={reduced} delay={300}><Text style={styles.kicker}>A TRIP TO</Text></Rise>
        <Rise reduced={reduced} delay={380}>
          <Text style={styles.coverPlace} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>{place}</Text>
        </Rise>
        {!!dates && <Rise reduced={reduced} delay={460}><Text style={styles.cardSub}>{dates}</Text></Rise>}
      </View>
    </View>
  );
}

/** One numbers slide. */
function NumberCard({ slide, trip, place, dates, reduced }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const body = () => {
    switch (slide.kind) {
      case 'cover': return <CoverSlide slide={slide} place={place} dates={dates} reduced={reduced} />;
      case 'collage': return <CollageSlide slide={slide} place={place} dates={dates} reduced={reduced} />;
      case 'route': return <RouteSlide slide={slide} size={size} reduced={reduced} />;
      case 'days': return <DaysSlide slide={slide} size={size} reduced={reduced} />;
      case 'plans': return <PlansSlide slide={slide} size={size} reduced={reduced} />;
      case 'money': return <MoneySlide slide={slide} size={size} reduced={reduced} />;
      case 'people': return <PeopleSlide slide={slide} size={size} reduced={reduced} />;
      default: return <EndSlide trip={trip} size={size} reduced={reduced} />;
    }
  };
  return (
    <View
      style={styles.fill}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (Math.round(w) !== size.w || Math.round(h) !== size.h) setSize({ w: Math.round(w), h: Math.round(h) });
      }}
    >
      {size.w > 0 && body()}
    </View>
  );
}

export default function MemoryReplay({ memory, onClose, onOpenTrip, onAddPhotos, onReadStory }) {
  // The last memory stays drawn while the window fades out: emptied at once,
  // the fading window flashed white. Transparent, so it fades straight back
  // to My Trips. A fresh open starts at the first slide (the key).
  const [shown, setShown] = useState(null);
  const [opens, setOpens] = useState(0);
  useEffect(() => {
    if (!memory) return;
    setShown(memory);
    setOpens((n) => n + 1);
  }, [memory]);
  return (
    <Modal
      visible={!!memory}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      {!!shown && (
        <Replay
          key={opens}
          memory={shown}
          onClose={onClose}
          onOpenTrip={onOpenTrip}
          onAddPhotos={onAddPhotos}
          onReadStory={onReadStory}
        />
      )}
    </Modal>
  );
}

function Replay({ memory, onClose, onOpenTrip, onAddPhotos, onReadStory }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const { trip } = memory;
  const place = memory.place || trip.name;
  const slides = useMemo(() => tripSlides(memory, place), [memory, place]);
  const last = slides.length - 1;
  const slide = slides[Math.min(index, last)];

  // Card size: the design's, scaled to the screen; on short screens the
  // card gives way first (flexShrink), never the words or the buttons.
  const photoH = Math.round(PHOTO_H * (width / 390));

  const go = (i) => {
    // On past the last slide: the replay's over.
    if (i > last) {
      onClose();
      return;
    }
    const to = Math.max(0, Math.min(last, i));
    if (to === index) return;
    Haptics.selectionAsync().catch(() => {});
    setIndex(to);
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, height }]}>
      {slides.length > 1 && (
        <View style={styles.bar}>
          {slides.map((s, i) => (
            <Pressable
              key={s.key}
              onPress={() => go(i)}
              style={styles.segmentHit}
              accessibilityRole="button"
              accessibilityLabel={`Slide ${i + 1} of ${slides.length}`}
              accessibilityState={{ selected: i === index }}
            >
              <View style={[styles.segment, { opacity: i <= index ? 1 : 0.35 }]} />
            </Pressable>
          ))}
        </View>
      )}

      <View style={styles.top}>
        <View style={styles.topWords}>
          <Text style={styles.name} numberOfLines={1}>{trip.name}</Text>
          {!!memory.dates && <Text style={styles.dates} numberOfLines={1}>{memory.dates}</Text>}
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={6}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Ionicons name="close" size={22} color={TEXT} />
        </Pressable>
      </View>

      <View style={[styles.card, { height: photoH }]}>
        <Animated.View key={slide.key} style={styles.fill} entering={reduced ? undefined : FadeIn.duration(250)}>
          <NumberCard slide={slide} trip={trip} place={place} dates={memory.dates} reduced={reduced} />
        </Animated.View>
        <View style={styles.taps}>
          <Pressable style={styles.tapBack} onPress={() => go(index - 1)} accessibilityRole="button" accessibilityLabel="Previous" />
          <Pressable style={styles.tapNext} onPress={() => go(index + 1)} accessibilityRole="button" accessibilityLabel="Next" />
        </View>
      </View>

      <Text style={styles.caption} numberOfLines={2}>{slide.line}</Text>

      <View style={styles.buttons}>
        {!!memory.story && !!onReadStory && (
          <Pressable
            onPress={() => {
              onClose();
              onReadStory(memory.story);
            }}
            style={({ pressed }) => [styles.button, styles.buttonOutline, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Read your story"
          >
            <Ionicons name="book-outline" size={19} color="#FFFFFF" />
            <Text style={[styles.buttonText, { color: '#FFFFFF' }]}>Read story</Text>
          </Pressable>
        )}
        {memory.empty && !!onAddPhotos && (
          <Pressable
            onPress={() => {
              onClose();
              onAddPhotos(trip);
            }}
            style={({ pressed }) => [styles.button, slide.kind === 'end' ? styles.buttonAccent : styles.buttonOutline, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Add your photos"
          >
            <Ionicons name="camera-outline" size={19} color="#FFFFFF" />
            <Text style={[styles.buttonText, { color: '#FFFFFF' }]}>Add photos</Text>
          </Pressable>
        )}
        <Pressable
          onPress={() => {
            onClose();
            onOpenTrip(trip);
          }}
          style={({ pressed }) => [styles.button, styles.buttonLight, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="See full trip"
        >
          <Text style={styles.buttonText}>See full trip</Text>
          <Ionicons name="arrow-forward" size={18} color={ON_LIGHT} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: BG,
    paddingHorizontal: 16,
    gap: 16,
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  bar: {
    flexDirection: 'row',
    gap: 4,
  },
  segmentHit: {
    flex: 1,
    height: 24,
    justifyContent: 'center',
  },
  segment: {
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  topWords: {
    flex: 1,
  },
  name: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 17,
    lineHeight: 24,
    color: TEXT,
  },
  dates: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 13,
    lineHeight: 20,
    color: TEXT_2,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  pressed: {
    opacity: 0.8,
  },
  card: {
    flexShrink: 1,
    minHeight: 260,
    borderRadius: 32,
    overflow: 'hidden',
    backgroundColor: '#1B222D',
  },
  taps: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
  },
  tapBack: {
    width: '35%',
  },
  tapNext: {
    flex: 1,
  },
  caption: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 26,
    lineHeight: 34,
    color: TEXT,
  },

  // Numbers slides.
  watermark: {
    position: 'absolute',
    right: -46,
    bottom: -36,
  },
  panelBody: {
    flex: 1,
    justifyContent: 'center',
    padding: 28,
  },
  panelCenter: {
    alignItems: 'center',
  },
  selfCenter: {
    alignSelf: 'center',
  },
  centerText: {
    textAlign: 'center',
  },
  kicker: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 12,
    lineHeight: 18,
    letterSpacing: 2,
    color: 'rgba(242,239,234,0.72)',
    marginBottom: 4,
  },
  // No lineHeight: a tight one clips the top of the digits on Android, and
  // so does negative letter spacing.
  big: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 96,
    color: TEXT,
    marginVertical: -10,
    paddingRight: 6,
    fontVariant: ['tabular-nums'],
  },
  bigSmall: {
    fontSize: 54,
    marginVertical: -4,
  },
  unit: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 22,
    lineHeight: 30,
    color: TEXT,
  },
  cardSub: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: SOFT,
    marginTop: 12,
  },
  cardSubTight: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 14,
    lineHeight: 20,
    color: SOFT,
  },

  coverFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '60%',
  },
  coverWords: {
    position: 'absolute',
    left: 24,
    right: 24,
    bottom: 26,
  },
  coverPlace: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 42,
    lineHeight: 54,
    color: TEXT,
  },

  collage: {
    gap: 3,
    backgroundColor: BG,
  },
  collageRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 3,
  },
  collageTile: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: '#1B222D',
  },
  collageMore: {
    backgroundColor: 'rgba(10,14,12,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  collageMoreText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 26,
    color: TEXT,
  },
  mapFadeTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 90,
  },
  mapFadeBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '45%',
  },
  mapTop: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: 22,
  },
  mapBottom: {
    position: 'absolute',
    left: 24,
    right: 24,
    bottom: 24,
  },
  routeNames: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 20,
    lineHeight: 28,
    color: TEXT,
  },
  pin: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#2C3542',
    borderWidth: 2,
    borderColor: TEXT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinEnd: {
    backgroundColor: ACCENT,
  },
  pinText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 11,
    color: '#FFFFFF',
    includeFontPadding: false,
  },

  dayRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 18,
  },
  day: {
    width: 34,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
  },
  dayLetter: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 10,
    lineHeight: 14,
    color: 'rgba(242,239,234,0.7)',
  },
  dayNum: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 14,
    lineHeight: 20,
    color: TEXT,
  },
  dayMore: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 14,
    color: SOFT,
    marginLeft: 4,
  },

  tickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 18,
  },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#B9E0A5',
    alignItems: 'center',
    justifyContent: 'center',
  },

  budget: {
    marginTop: 18,
    gap: 8,
  },
  barTrack: {
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(255,255,255,0.15)',
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 5,
  },
  shares: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 18,
  },
  shareChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 3,
    paddingRight: 10,
    paddingVertical: 3,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  shareText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 13,
    color: TEXT,
  },

  face: {
    borderWidth: 2,
    borderColor: 'rgba(242,239,234,0.9)',
    backgroundColor: '#5B4380',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  moreFace: {
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  faceImg: {
    width: '100%',
    height: '100%',
  },
  faceInitial: {
    fontFamily: 'Poppins_600SemiBold',
    color: TEXT,
  },
  ringCentre: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCount: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 56,
    color: TEXT,
    marginVertical: -8,
  },
  ringLabel: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 14,
    color: SOFT,
  },

  endIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  endTitle: {
    fontFamily: 'Poppins_700Bold',
    fontSize: 28,
    lineHeight: 38,
    color: TEXT,
  },

  buttons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 'auto',
  },
  button: {
    flex: 1,
    height: 56,
    borderRadius: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonLight: {
    backgroundColor: LIGHT,
  },
  buttonOutline: {
    borderWidth: 1.5,
    borderColor: 'rgba(247,244,238,0.4)',
  },
  buttonAccent: {
    backgroundColor: ACCENT,
  },
  buttonText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 16,
    color: ON_LIGHT,
  },
});
