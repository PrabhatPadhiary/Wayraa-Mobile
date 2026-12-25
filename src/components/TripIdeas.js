import React, { useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, FlatList } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import PlaceImage from './PlaceImage';
import { SIZES } from '../constants';
import { themedStyles, useTheme } from '../context/ThemeContext';
import { costText, goodThisMonthFirst } from '../utils/tripSeason';

export const CARD_WIDTH = 260;
export const CARD_HEIGHT = 340;
const GAP = 14;
// Smaller cards, where trip ideas are a side note (a destination's page).
const COMPACT = { width: 170, height: 210 };

const length = (days) => (days ? `${days} day${days === 1 ? '' : 's'}` : null);
const route = (stops) => {
  const list = stops || [];
  return list.slice(0, 3).join(' → ') + (list.length > 3 ? ' …' : '');
};

/** One trip idea: its photo, name, length, best time and route. `size` sets another width and height (a grid). */
export function TripCard({ trip, onPress, size, large, compact }) {
  const styles = useStyles();
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);
  const cover = !failed && trip.coverPhotoUrl;
  const days = length(trip.days);
  return (
    <TouchableOpacity
      ref={ref}
      style={[styles.card, size && { width: size.width, height: size.height }]}
      activeOpacity={0.9}
      // Where the card is on screen: its photo grows from there to fill it.
      onPress={() => {
        if (!ref.current?.measureInWindow) { onPress(null); return; }
        ref.current.measureInWindow((x, y, width, height) => onPress(width > 0 ? { x, y, width, height } : null));
      }}
      accessibilityRole="button"
      accessibilityLabel={`${trip.name}${days ? `, ${days}` : ''}. See the plan`}
    >
      {cover && (
        <PlaceImage source={{ uri: cover }} style={styles.image} contentFit="cover" transition={200} onError={() => setFailed(true)} />
      )}
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.2)', 'rgba(0,0,0,0.72)']}
        locations={[0, 0.45, 1]}
        style={styles.fill}
        pointerEvents="none"
      />
      <View style={styles.badges}>
        {!!days && (
          <View style={styles.days}>
            <Text style={styles.daysText}>{days.toUpperCase()}</Text>
          </View>
        )}
        {!!trip.bestTime && (
          <View style={styles.when}>
            <Ionicons name="sunny-outline" size={11} color="#FFFFFF" />
            <Text style={styles.whenText}>{trip.bestTime}</Text>
          </View>
        )}
      </View>
      <View style={[styles.text, large && styles.textLarge, compact && styles.textCompact]}>
        <Text style={[styles.name, large && styles.nameLarge, compact && styles.nameCompact]} numberOfLines={2}>{trip.name}</Text>
        {/* The route; not on a destination's own page, where it only repeats the place. */}
        {!compact && !!trip.stops?.length && (
          <View style={styles.routeRow}>
            <Ionicons name="location" size={large ? 14 : 13} color="rgba(255,255,255,0.9)" />
            <Text style={[styles.route, large && styles.routeLarge]} numberOfLines={1}>
              {large ? (trip.stops || []).join(' → ') : route(trip.stops)}
            </Text>
          </View>
        )}
        {large && !!trip.description && (
          <Text style={styles.desc} numberOfLines={2}>{trip.description}</Text>
        )}
        {large && !!costText(trip.cost) && (
          <View style={styles.costRow}>
            <Ionicons name="wallet-outline" size={14} color="#FFFFFF" />
            <Text style={styles.costText}>About {costText(trip.cost)} per person</Text>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

/**
 * Explore's "Trip ideas": Wayraa's full plans, every day planned, to look at
 * and follow. Each card opens the plan (PublicTrip, by its share id).
 *
 * @param {Array} trips   from getReadyMadeTrips()
 * @param {object} navigation
 */
export default function TripIdeas({ trips, navigation, limit, onSeeAll, compact }) {
  const styles = useStyles();
  // A limited row: the trips that are good this month first, then "See all".
  const data = useMemo(() => {
    if (!limit) return trips;
    const ordered = goodThisMonthFirst(trips);
    const shown = ordered.slice(0, limit);
    // The end card's mosaic: photos of trips not already in the row.
    const photos = ordered.slice(limit).map((t) => t.coverPhotoUrl).filter(Boolean).slice(0, 4);
    return onSeeAll && trips.length > limit ? [...shown, { seeAll: true, shareId: 'see-all', photos }] : shown;
  }, [trips, limit, onSeeAll]);
  return (
    <FlatList
      data={data}
      keyExtractor={(t) => t.shareId}
      renderItem={({ item }) => (item.seeAll ? (
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.9}
          onPress={onSeeAll}
          accessibilityRole="button"
          accessibilityLabel={`See all ${trips.length} trip ideas`}
        >
          {/* A 2×2 mosaic of the trips still to see. */}
          <View style={styles.mosaic}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={styles.tile}>
                {!!item.photos[i] && (
                  <PlaceImage source={{ uri: item.photos[i] }} style={styles.image} contentFit="cover" transition={200} />
                )}
              </View>
            ))}
          </View>
          <LinearGradient
            colors={['rgba(0,0,0,0.15)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.82)']}
            locations={[0, 0.45, 1]}
            style={styles.fill}
            pointerEvents="none"
          />
          <View style={styles.seeAllText}>
            <Text style={styles.seeAllCount}>{trips.length} TRIP IDEAS</Text>
            <Text style={styles.seeAllTitle}>See them all</Text>
            <Text style={styles.seeAllSub}>Find one by month or by how many days you have</Text>
            <View style={styles.seeAllArrow}>
              <Ionicons name="arrow-forward" size={20} color="#1C2833" />
            </View>
          </View>
        </TouchableOpacity>
      ) : (
        <TripCard
          trip={item}
          size={compact ? COMPACT : undefined}
          compact={compact}
          onPress={(origin) => openTripIdea(navigation, item, origin)}
        />
      ))}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={(compact ? COMPACT.width : CARD_WIDTH) + GAP}
      decelerationRate="fast"
      contentContainerStyle={[styles.list, compact && styles.listCompact]}
    />
  );
}

/**
 * A destination's trip ideas as one slim line (photo, name, price), above its
 * places. One idea opens its plan; several open Trip ideas with just those.
 */
export function TripIdeaBanner({ trips, placeName, navigation, style }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [failed, setFailed] = useState(false);
  const ref = useRef(null);
  if (!trips?.length) return null;
  const one = trips.length === 1;
  const first = trips[0];
  const price = costText(first.cost);
  const title = one ? first.name : `${trips.length} trip ideas for ${placeName}`;
  const sub = one
    ? [first.days ? `${first.days}-day itinerary` : 'Day-by-day itinerary', price && `${price} per person`].filter(Boolean).join(' · ')
    : 'Day-by-day itineraries to make your own';

  const open = () => {
    if (!one) {
      navigation.navigate('TripIdeas', { trips, only: trips.map((t) => t.shareId), title: `Trip ideas for ${placeName}` });
      return;
    }
    if (!ref.current?.measureInWindow) { openTripIdea(navigation, first, null); return; }
    ref.current.measureInWindow((x, y, width, height) => openTripIdea(navigation, first, width > 0 ? { x, y, width, height } : null));
  };

  return (
    <TouchableOpacity style={[styles.banner, style]} onPress={open} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`${title}. ${sub}`}>
      <View ref={ref} style={styles.bannerPhoto} collapsable={false}>
        {!!first.coverPhotoUrl && !failed && (
          <PlaceImage source={{ uri: first.coverPhotoUrl }} style={styles.image} contentFit="cover" transition={200} onError={() => setFailed(true)} />
        )}
      </View>
      <View style={styles.bannerText}>
        <Text style={styles.bannerTitle} numberOfLines={1}>{title}</Text>
        <Text style={styles.bannerSub} numberOfLines={1}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
    </TouchableOpacity>
  );
}

/** Opens a trip idea's plan; it grows from the card (`origin`), its photo and name there at once. */
export function openTripIdea(navigation, item, origin) {
  navigation.navigate('PublicTrip', {
    shareId: item.shareId,
    origin,
    preview: { name: item.name, coverPhotoUrl: item.coverPhotoUrl, description: item.description, days: item.days, bestTime: item.bestTime, cost: item.cost },
  });
}

const useStyles = themedStyles((COLORS) => StyleSheet.create({
  list: { paddingHorizontal: SIZES.spacing_lg, gap: GAP },
  // Lined up with the destination page's other rows.
  listCompact: { paddingHorizontal: SIZES.spacing_base, gap: 12 },
  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: COLORS.sand,
  },
  // A destination's trip ideas, one slim line.
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    paddingRight: 14,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  bannerPhoto: { width: 52, height: 52, borderRadius: 12, overflow: 'hidden', backgroundColor: COLORS.sand },
  bannerText: { flex: 1, minWidth: 0 },
  bannerTitle: { fontSize: SIZES.md + 1, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  bannerSub: { marginTop: 3, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  // The end card: a mosaic of photos, then "See them all".
  mosaic: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', flexWrap: 'wrap', gap: 2, backgroundColor: COLORS.sand },
  tile: { width: (CARD_WIDTH - 2) / 2, height: (CARD_HEIGHT - 2) / 2, overflow: 'hidden', backgroundColor: COLORS.sand },
  seeAllText: { position: 'absolute', left: 16, right: 16, bottom: 16 },
  seeAllCount: { fontSize: 11, letterSpacing: 1, fontFamily: 'Poppins_600SemiBold', color: 'rgba(255,255,255,0.8)', includeFontPadding: false },
  seeAllTitle: { marginTop: 4, fontSize: SIZES.xl + 2, fontFamily: 'Poppins_700Bold', color: '#FFFFFF', includeFontPadding: false },
  seeAllSub: { marginTop: 4, fontSize: SIZES.sm, lineHeight: 18, fontFamily: 'Poppins_400Regular', color: 'rgba(255,255,255,0.85)', includeFontPadding: false },
  seeAllArrow: {
    marginTop: SIZES.spacing_md,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  image: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  badges: { position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  when: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(28,40,51,0.45)',
  },
  whenText: { fontSize: 10, fontFamily: 'Poppins_600SemiBold', color: '#FFFFFF', includeFontPadding: false },
  days: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  daysText: {
    fontSize: 10,
    letterSpacing: 0.6,
    fontFamily: 'Poppins_700Bold',
    color: '#1C2833',
    includeFontPadding: false,
  },
  text: { position: 'absolute', left: 14, right: 14, bottom: 14 },
  textLarge: { left: 20, right: 20, bottom: 20 },
  textCompact: { left: 12, right: 12, bottom: 12 },
  nameCompact: { fontSize: SIZES.md + 1, lineHeight: 20 },
  nameLarge: { fontSize: SIZES.xxl, lineHeight: 32, fontFamily: 'Poppins_700Bold' },
  routeLarge: { fontSize: SIZES.md },
  costRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  costText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: '#FFFFFF', includeFontPadding: false },
  desc: {
    marginTop: 8,
    fontSize: SIZES.sm + 1,
    lineHeight: 19,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.85)',
    includeFontPadding: false,
  },
  name: {
    fontSize: SIZES.lg,
    lineHeight: 23,
    fontFamily: 'Poppins_600SemiBold',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  route: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.9)',
    includeFontPadding: false,
  },
}));
