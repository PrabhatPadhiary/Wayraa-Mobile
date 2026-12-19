import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { DAY_SLOTS, ITINERARY_CATEGORY, slotOf, compareInSlot, isoToDay, timeLabel, dayLabel } from '../utils/itinerary';
import DaySky, { skyForDay, skyColors, useSkyClock } from './DaySky';

const SLOT_ORDER = new Map(DAY_SLOTS.map((s, i) => [s.key, i]));
const SLOT_LABEL = Object.fromEntries(DAY_SLOTS.map((s) => [s.key, s.label]));
const SKY_ICON = { clear: 'sunny', partly: 'partly-sunny', rain: 'rainy', storm: 'thunderstorm', snow: 'snow' };
// No weather yet: the banner in the app's slate.
const PLAIN_SKY = ['#2F4A63', '#6089B0'];
const STAY = ITINERARY_CATEGORY.stay;
const TEXT_SHADOW = {
  textShadowColor: 'rgba(0,0,0,0.25)',
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 4,
};

/**
 * The trip page's first card in the last days before the trip (3 days out to
 * the day it starts), in three simple parts:
 *  - a sky banner: when, where, and day 1's weather
 *  - two tiles: the first plan, and where you sleep the first night
 *  - progress bars for packing and the checklist (when not done)
 * Tiles and bars open the itinerary / checklist.
 *
 * @param {object} trip         the trip (with the list's `summary` when there is one)
 * @param {number} until        days until it starts (0..3)
 * @param {object[]} days       tripDays(trip, sortedDests)
 * @param {object[]|null} planItems  itinerary items (null while loading)
 * @param {object|null} weather  getTripWeather's answer
 * @param {(day: number) => void} onOpenDay     the itinerary at that day
 * @param {() => void} onOpenChecklist
 */
export default function BeforeYouGoCard({ trip, until, days, planItems, weather, onOpenDay, onOpenChecklist }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const first = days[0];
  // On the day itself the sky follows the clock (dusk, then night). A hook,
  // so before the early return.
  useSkyClock(until === 0);
  if (!first) return null;

  const when = until === 0 ? 'Today' : until === 1 ? 'Tomorrow' : `In ${until} days`;
  const where = (first.stop?.name || trip.primaryDestination || '').split(',')[0];
  const openDay1 = () => onOpenDay(first.day);

  // Day 1's weather.
  const sky = first.stop ? skyForDay(weather, first.stop.id, first.day, until === 0) : null;
  const temp = sky ? (sky.isToday && sky.temp != null ? sky.temp : sky.high) : null;
  const hasSky = temp != null;
  const night = hasSky && sky.phase === 'night';
  const skyIcon = !hasSky ? null
    : night ? (sky.sky === 'clear' ? 'moon' : sky.sky === 'partly' ? 'cloudy-night' : SKY_ICON[sky.sky] || 'cloudy')
      : SKY_ICON[sky.sky] || 'cloudy';

  // Day 1's first plan, and the first night's bed.
  const dayItems = (planItems || [])
    .filter((it) => isoToDay(it.scheduledDate) === first.day)
    .sort((a, b) => ((SLOT_ORDER.get(slotOf(a)) ?? 9) - (SLOT_ORDER.get(slotOf(b)) ?? 9)) || compareInSlot(a, b));
  const firstPlan = dayItems.find((it) => it.category !== 'stay');
  const planCat = firstPlan ? (ITINERARY_CATEGORY[firstPlan.category] || ITINERARY_CATEGORY.custom) : null;
  const stay = [...dayItems].reverse().find((it) => it.category === 'stay');
  const stayName = stay ? (stay.title || '').replace(/^check (in|out)\s*·\s*/i, '') : null;
  const showStay = days.length > 1;

  // What's still to do (the list's summary, when the trip came from My Trips).
  const s = trip.summary;
  const bars = [];
  if (s?.packingTotal > 0 && s.packingDone < s.packingTotal) {
    bars.push({ key: 'pack', icon: 'bag-handle', label: 'Packing', done: s.packingDone, total: s.packingTotal, unit: 'packed' });
  }
  if (s?.checklistTotal > 0 && s.checklistDone < s.checklistTotal) {
    bars.push({ key: 'list', icon: 'checkbox', label: 'Checklist', done: s.checklistDone, total: s.checklistTotal, unit: 'done' });
  }
  const allSet = planItems != null && !!firstPlan && (!showStay || !!stayName) && bars.length === 0;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Before you go</Text>

      {/* When and where, with day 1's sky. */}
      <TouchableOpacity activeOpacity={0.9} onPress={openDay1} accessibilityRole="button" accessibilityHint="Opens day 1 in the itinerary">
        <LinearGradient
          colors={hasSky ? skyColors(sky) : PLAIN_SKY}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.banner}
        >
          {/* The moving sky: clouds drift, rain falls, stars twinkle (still
              with Reduce Motion), the same as the itinerary's day card. */}
          {hasSky && <DaySky key={`${sky.phase}-${sky.sky}`} sky={sky} />}
          <View style={styles.flex}>
            <Text style={styles.bannerWhen}>{when}</Text>
            <Text style={styles.bannerWhere} numberOfLines={1}>
              {dayLabel(first.day)}{where ? ` · ${where}` : ''}
            </Text>
          </View>
          {hasSky ? (
            <View style={styles.bannerSky}>
              <View style={styles.bannerTempRow}>
                <Ionicons name={skyIcon} size={26} color={COLORS.white} />
                <Text style={styles.bannerTemp}>{Math.round(temp)}°</Text>
              </View>
              {!!sky.text && <Text style={styles.bannerSkyText} numberOfLines={1}>{sky.text}</Text>}
            </View>
          ) : (
            <Ionicons name="airplane" size={30} color="rgba(255,255,255,0.9)" />
          )}
        </LinearGradient>
      </TouchableOpacity>

      {/* First plan and first night, side by side. */}
      {planItems != null && (
        <View style={styles.tiles}>
          <TouchableOpacity style={styles.tile} onPress={openDay1} activeOpacity={0.8} accessibilityRole="button">
            <View style={[styles.tileIcon, { backgroundColor: planCat ? planCat.tint : '#FDEFEA' }]}>
              <Ionicons name={planCat ? planCat.icon : 'add'} size={18} color={planCat ? planCat.color : COLORS.accentDeep} />
            </View>
            <Text style={styles.tileLabel}>
              {firstPlan ? `FIRST UP${timeLabel(firstPlan.startTime) ? ` · ${timeLabel(firstPlan.startTime)}` : ` · ${(SLOT_LABEL[slotOf(firstPlan)] || '').toUpperCase()}`}` : 'DAY 1'}
            </Text>
            <Text style={[styles.tileValue, !firstPlan && styles.tileTodo]} numberOfLines={2}>
              {firstPlan ? firstPlan.title : 'Nothing planned yet'}
            </Text>
          </TouchableOpacity>

          {showStay && (
            <TouchableOpacity style={styles.tile} onPress={openDay1} activeOpacity={0.8} accessibilityRole="button">
              <View style={[styles.tileIcon, { backgroundColor: stayName ? STAY.tint : '#FDEFEA' }]}>
                <Ionicons name="bed" size={18} color={stayName ? STAY.color : COLORS.accentDeep} />
              </View>
              <Text style={styles.tileLabel}>NIGHT 1</Text>
              <Text style={[styles.tileValue, !stayName && styles.tileTodo]} numberOfLines={2}>
                {stayName || 'No stay added'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Packing and the checklist, while not done. */}
      {bars.map((b) => (
        <TouchableOpacity key={b.key} style={styles.bar} onPress={onOpenChecklist} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`${b.label}: ${b.done} of ${b.total} ${b.unit}`}>
          <View style={[styles.tileIcon, styles.barIcon]}>
            <Ionicons name={b.icon} size={16} color={COLORS.accentText} />
          </View>
          <View style={styles.flex}>
            <View style={styles.barHead}>
              <Text style={styles.barLabel}>{b.label}</Text>
              <Text style={styles.barCount}>{b.done}/{b.total} {b.unit}</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(4, Math.round((b.done / b.total) * 100))}%` }]} />
            </View>
          </View>
        </TouchableOpacity>
      ))}

      {allSet && (
        <View style={styles.allSet}>
          <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
          <Text style={styles.allSetText}>You're all set. Have a great trip!</Text>
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_xl,
    padding: SIZES.spacing_base,
    marginBottom: SIZES.spacing_md,
    gap: SIZES.spacing_md,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
    shadowColor: '#2B3F51',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },

  banner: {
    overflow: 'hidden',
    minHeight: 84,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    borderRadius: 16,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md + 2,
  },
  bannerWhen: {
    ...TEXT_SHADOW,
    fontSize: 22,
    lineHeight: 28,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  bannerWhere: {
    ...TEXT_SHADOW,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.9)',
    includeFontPadding: false,
  },
  bannerSky: {
    alignItems: 'flex-end',
  },
  bannerTempRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bannerTemp: {
    ...TEXT_SHADOW,
    fontSize: 26,
    lineHeight: 32,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  bannerSkyText: {
    ...TEXT_SHADOW,
    maxWidth: 120,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.9)',
    includeFontPadding: false,
  },

  tiles: {
    flexDirection: 'row',
    gap: SIZES.spacing_md,
  },
  tile: {
    flex: 1,
    borderRadius: 16,
    backgroundColor: COLORS.backgroundWarm,
    padding: SIZES.spacing_md,
    gap: 4,
  },
  tileIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  tileLabel: {
    fontSize: 10,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  tileValue: {
    fontSize: SIZES.md,
    lineHeight: 20,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  tileTodo: {
    color: COLORS.accentText,
  },

  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
  },
  barIcon: {
    marginBottom: 0,
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  barHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  barLabel: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  barCount: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.borderLight,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.accent,
  },

  allSet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  allSetText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.success,
    includeFontPadding: false,
  },
}));
