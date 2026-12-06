import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useReducedMotion,
  withRepeat,
  withSequence,
  withTiming,
  withDelay,
  Easing,
} from 'react-native-reanimated';
import { dayToIso } from '../utils/itinerary';
import { parseTime } from '../services/weatherService';
import { SIZES } from '../constants';

/*
 * The itinerary day card's sky: the time of day and the weather, a little
 * like the iPhone Weather app. Clouds drift, stars twinkle, rain falls,
 * slowly and behind everything. With "Reduce motion" on it's a still picture.
 *
 *  - Today, while there: the sky right now (dawn, day, dusk or night, from
 *    the place's sunrise and sunset) and the temperature now.
 *  - Coming days in the forecast: a daytime sky in that day's weather, with
 *    the high and low.
 *  - Anything else: null (the card keeps its usual look).
 */

const MIN = 60 * 1000;

/** dawn | day | dusk | night, now, from the day's sunrise and sunset. */
function phaseNow(forecastDay, now) {
  const t = Date.now();
  const rise = parseTime(forecastDay?.sunrise);
  const set = parseTime(forecastDay?.sunset);
  if (Number.isFinite(rise) && Number.isFinite(set)) {
    if (t < rise - 40 * MIN) return 'night';
    if (t < rise + 50 * MIN) return 'dawn';
    if (t < set - 80 * MIN) return 'day';
    if (t < set + 25 * MIN) return 'dusk';
    return 'night';
  }
  if (now) return now.isDaytime ? 'day' : 'night';
  return 'day';
}

/**
 * What the card shows for a day, or null for no weather.
 * @returns {{ phase, sky, temp, high, low, text, rainChance, isToday } | null}
 */
export function skyForDay(weather, stopId, day, isToday) {
  const dest = weather?.destinations?.find((d) => d.destinationId === stopId);
  if (!dest) return null;
  const date = (dayToIso(day) || '').slice(0, 10);
  const fc = (dest.days || []).find((d) => d.date === date) || null;
  const now = isToday ? dest.now : null;
  if (!fc && !now) return null;
  const phase = isToday ? phaseNow(fc, now) : 'day';
  const sky = now?.sky || (phase === 'night' ? fc?.nightSky : fc?.sky) || 'partly';
  return {
    phase,
    sky,
    temp: now?.temp ?? null,
    high: fc?.high ?? null,
    low: fc?.low ?? null,
    text: now?.text || fc?.text || null,
    rainChance: fc?.rainChance ?? null,
    isToday,
  };
}

/** Re-renders every few minutes while it's today, so dusk turns to night. */
export function useSkyClock(active) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => tick((n) => n + 1), 5 * MIN);
    return () => clearInterval(id);
  }, [active]);
}

const GREY = new Set(['cloudy', 'rain', 'storm', 'snow', 'fog']);

const DAY_COLORS = {
  clear: ['#2C7BCB', '#6CB2E8'],
  partly: ['#3878BA', '#80B2DA'],
  // Overcast is often bright where people travel: a soft blue-grey, not
  // gloomy. The darker greys are for rain and storms.
  cloudy: ['#5A7694', '#9AB2C8'],
  fog: ['#6A8098', '#A6B8C8'],
  rain: ['#405468', '#6B8095'],
  storm: ['#232C3B', '#465264'],
  snow: ['#527090', '#8CA6C0'],
};

/** The card's gradient for a sky. */
export function skyColors(s) {
  const grey = GREY.has(s.sky);
  if (s.phase === 'night') return grey ? ['#141C2A', '#344257'] : ['#0B1430', '#25376A'];
  if (s.phase === 'dawn') return grey ? ['#56647A', '#B0938A'] : ['#4F74B0', '#EBA07A'];
  if (s.phase === 'dusk') return grey ? ['#3C445E', '#9A7672'] : ['#36437E', '#DD7B57'];
  return DAY_COLORS[s.sky] || DAY_COLORS.partly;
}

function skyIcon(s) {
  const night = s.phase === 'night';
  switch (s.sky) {
    case 'clear': return night ? 'moon' : 'sunny';
    case 'partly': return night ? 'cloudy-night' : 'partly-sunny';
    case 'rain': return 'rainy';
    case 'storm': return 'thunderstorm';
    case 'snow': return 'snow';
    default: return 'cloudy';
  }
}

const deg = (v) => `${Math.round(v)}°`;

const rainy = (sky) => sky.rainChance != null && sky.rainChance >= 30
  && (sky.sky === 'rain' || sky.sky === 'storm' || sky.sky === 'partly' || sky.sky === 'cloudy');

/** Icon and the big temperature: now (today) or the day's high. */
export function SkyTemp({ sky, small = false }) {
  const big = sky.isToday && sky.temp != null ? sky.temp : sky.high;
  if (big == null) return null;
  return (
    <View
      style={styles.temp}
      accessible
      accessibilityLabel={[sky.isToday && sky.temp != null ? `Now ${deg(big)}` : `High ${deg(big)}`, sky.text].filter(Boolean).join(', ')}
    >
      <Ionicons name={skyIcon(sky)} size={small ? 17 : 20} color="#FFFFFF" />
      <Text style={[styles.tempText, small && styles.tempTextSmall]}>{deg(big)}</Text>
    </View>
  );
}

/** One small line: the low (or high and low today), and rain or the sky. */
export function SkyDetail({ sky }) {
  const parts = [];
  if (sky.isToday && sky.temp != null && sky.high != null && sky.low != null) parts.push(`H ${deg(sky.high)} L ${deg(sky.low)}`);
  else if (sky.low != null) parts.push(`${deg(sky.low)} low`);
  if (rainy(sky)) parts.push(`${sky.rainChance}% rain`);
  else if (sky.text) parts.push(sky.text);
  if (!parts.length) return null;
  const line = parts.join(' · ');
  return (
    <Text style={styles.detail} numberOfLines={1} accessibilityLabel={line.replace(' · ', ', ')}>
      {line}
    </Text>
  );
}

// ---- The moving parts ------------------------------------------------------

function Cloud({ width, y, size, duration, start, color, still }) {
  const from = -size * 1.6;
  const to = width + size * 0.2;
  const x = useSharedValue(from + (to - from) * start);
  useEffect(() => {
    if (still) return;
    const first = duration * (1 - start);
    x.value = withSequence(
      withTiming(to, { duration: first, easing: Easing.linear }),
      withRepeat(
        withSequence(
          withTiming(from, { duration: 0 }),
          withTiming(to, { duration, easing: Easing.linear }),
        ),
        -1,
        false,
      ),
    );
  }, [still, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <Animated.View style={[styles.layer, { top: y }, style]} pointerEvents="none">
      <Ionicons name="cloud" size={size} color={color} />
    </Animated.View>
  );
}

function Star({ x, y, size, delay, still }) {
  const o = useSharedValue(0.7);
  useEffect(() => {
    if (still) return;
    o.value = withDelay(delay, withRepeat(withSequence(
      withTiming(1, { duration: 1500 }),
      withTiming(0.25, { duration: 1500 }),
    ), -1, true));
  }, [still]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.layer, { left: x, top: y, width: size, height: size, borderRadius: size / 2, backgroundColor: '#FFFFFF' }, style]}
    />
  );
}

function Drop({ x, height, delay, duration, snow, still }) {
  const y = useSharedValue(still ? height * ((x * 7) % 100) / 100 : -20);
  useEffect(() => {
    if (still) return;
    y.value = withDelay(delay, withRepeat(withSequence(
      withTiming(-20, { duration: 0 }),
      withTiming(height + 20, { duration, easing: Easing.linear }),
    ), -1, false));
  }, [still, height]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { rotate: snow ? '0deg' : '14deg' }] }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.layer, { left: x, top: 0 }, snow ? styles.flake : styles.drop, style]}
    />
  );
}

function Flash({ still }) {
  const o = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    o.value = withRepeat(withSequence(
      withDelay(5200, withTiming(0.32, { duration: 70 })),
      withTiming(0, { duration: 110 }),
      withTiming(0.22, { duration: 60 }),
      withTiming(0, { duration: 380 }),
    ), -1, false);
  }, [still]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View pointerEvents="none" style={[styles.fill, styles.flash, style]} />;
}

// A soft glow: rings fading outward (no hard edge), mostly off the card's
// corner so text never sits on a bright patch.
const RINGS = [
  [210, 0.05],
  [160, 0.07],
  [118, 0.09],
  [80, 0.14],
];

function Glow({ phase, still }) {
  const s = useSharedValue(1);
  useEffect(() => {
    if (still) return;
    s.value = withRepeat(withTiming(1.06, { duration: 4200, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [still]); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  if (phase === 'night') {
    return (
      <View pointerEvents="none" style={[styles.layer, styles.moonWrap]}>
        <View style={styles.moonGlow} />
        <Ionicons name="moon" size={26} color="rgba(243,238,216,0.9)" style={styles.moon} />
      </View>
    );
  }
  const low = phase === 'dawn' || phase === 'dusk';
  const tint = low ? '255,196,130' : '255,238,180';
  return (
    <Animated.View pointerEvents="none" style={[styles.layer, low ? styles.sunLow : styles.sunHigh, style]}>
      {RINGS.map(([d, a]) => (
        <View
          key={d}
          style={{ position: 'absolute', width: d, height: d, borderRadius: d / 2, backgroundColor: `rgba(${tint},${low ? a * 1.4 : a})` }}
        />
      ))}
    </Animated.View>
  );
}

const STARS = [
  [0.08, 0.14, 2], [0.18, 0.42, 1.5], [0.27, 0.1, 2.5], [0.36, 0.6, 1.5], [0.45, 0.22, 2],
  [0.55, 0.48, 1.5], [0.62, 0.08, 2], [0.7, 0.66, 1.5], [0.12, 0.78, 1.5], [0.4, 0.88, 2],
  [0.5, 0.72, 1.5], [0.86, 0.84, 2],
];

/**
 * The moving sky, drawn behind the card's content (absolute, fills it).
 * @param {{ phase, sky }} sky
 */
export default function DaySky({ sky, clouds: showClouds = true }) {
  const reduced = useReducedMotion();
  const [size, setSize] = useState(null);
  const { phase } = sky;
  const kind = sky.sky;
  const night = phase === 'night';
  const grey = GREY.has(kind);
  const still = reduced;

  // [top (share of the card's height), size, ms to cross, where it starts,
  // opacity]. Spread over the whole card, at different heights and speeds;
  // the text keeps its shadow and the left shade, so it stays readable.
  let clouds = [];
  if (kind === 'partly') {
    clouds = [
      [-0.08, 64, 52000, 0.15, 0.55], [0.3, 48, 64000, 0.6, 0.4],
      [0.58, 72, 78000, 0.35, 0.35], [0.8, 40, 58000, 0.85, 0.3],
    ];
  } else if (grey) {
    clouds = [
      [-0.1, 84, 70000, 0.05, 0.5], [0.16, 60, 56000, 0.5, 0.42], [0.36, 92, 84000, 0.8, 0.36],
      [0.55, 56, 62000, 0.25, 0.38], [0.72, 78, 76000, 0.65, 0.32], [0.86, 50, 54000, 0.95, 0.3],
    ];
  } else if (!night) {
    // A clear day still has a wisp or two.
    clouds = [[0.12, 44, 70000, 0.3, 0.3], [0.62, 36, 86000, 0.8, 0.22]];
  }
  const cloudTint = (a) => {
    if (night) return `rgba(190,200,225,${a * 0.6})`;
    if (kind === 'storm' || kind === 'rain') return `rgba(215,222,232,${a * 0.8})`;
    return `rgba(255,255,255,${a})`;
  };

  return (
    <View
      pointerEvents="none"
      style={styles.fill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (!size || size.width !== width || size.height !== height) setSize({ width, height });
      }}
    >
      {!!size && (
        <>
          {night && !grey && STARS.map(([x, y, r], i) => (
            <Star key={i} x={x * size.width} y={y * size.height} size={r} delay={i * 260} still={still} />
          ))}
          {(!grey || night) && kind !== 'storm' && <Glow phase={phase} still={still} />}
          {showClouds && clouds.map(([y, s, d, start, a], i) => (
            <Cloud key={i} width={size.width} y={y * size.height} size={s} duration={d} start={start} color={cloudTint(a)} still={still} />
          ))}
          {(kind === 'rain' || kind === 'storm') && Array.from({ length: 16 }, (_, i) => (
            <Drop key={i} x={(i / 16) * size.width + ((i * 37) % 17)} height={size.height} delay={(i * 173) % 900} duration={760 + ((i * 53) % 260)} still={still} />
          ))}
          {kind === 'snow' && Array.from({ length: 14 }, (_, i) => (
            <Drop key={i} snow x={(i / 14) * size.width + ((i * 29) % 19)} height={size.height} delay={(i * 431) % 4000} duration={5200 + ((i * 97) % 1800)} still={still} />
          ))}
          {kind === 'storm' && <Flash still={still} />}
        </>
      )}
      {/* A soft shade from the left, behind the text: white words stay readable
          whatever drifts by. */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(8,16,32,0.28)', 'rgba(8,16,32,0.1)', 'rgba(8,16,32,0)']}
        locations={[0, 0.55, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.fill}
      />
    </View>
  );
}

const TEXT_SHADOW = {
  textShadowColor: 'rgba(0,0,0,0.22)',
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 4,
};

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  layer: {
    position: 'absolute',
  },
  flash: {
    backgroundColor: '#FFFFFF',
  },
  drop: {
    width: 1.5,
    height: 14,
    borderRadius: 1,
    backgroundColor: 'rgba(220,232,245,0.55)',
  },
  flake: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  // Centred near the top-right corner, mostly off the card.
  sunHigh: {
    top: -105,
    right: -105,
    width: 210,
    height: 210,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Low over the bottom-right edge, at dawn and dusk.
  sunLow: {
    bottom: -125,
    right: -40,
    width: 210,
    height: 210,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Between the day and the temperature, small.
  moonWrap: {
    top: 6,
    right: 120,
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moonGlow: {
    position: 'absolute',
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(240,235,210,0.08)',
  },
  moon: {
    transform: [{ rotate: '-20deg' }],
  },
  temp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tempText: {
    ...TEXT_SHADOW,
    fontSize: 26,
    lineHeight: 32,
    fontFamily: 'Poppins_600SemiBold',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  tempTextSmall: {
    fontSize: 20,
    lineHeight: 26,
  },
  detail: {
    ...TEXT_SHADOW,
    flexShrink: 1,
    marginLeft: 'auto',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.88)',
    includeFontPadding: false,
  },
});
