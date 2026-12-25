import React, { useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, FlatList } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import PlaceImage from './PlaceImage';
import { SIZES } from '../constants';
import { themedStyles, useTheme } from '../context/ThemeContext';
import { goodThisMonthFirst } from '../utils/tripSeason';

export const CARD_WIDTH = 260;
export const CARD_HEIGHT = 340;
const GAP = 14;

const length = (days) => (days ? `${days} day${days === 1 ? '' : 's'}` : null);
const route = (stops) => {
  const list = stops || [];
  return list.slice(0, 3).join(' → ') + (list.length > 3 ? ' …' : '');
};

/** One trip idea: its photo, name, length, best time and route. `size` sets another width and height (a grid). */
export function TripCard({ trip, onPress, size }) {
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
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={2}>{trip.name}</Text>
        {!!trip.stops?.length && (
          <View style={styles.routeRow}>
            <Ionicons name="location" size={13} color="rgba(255,255,255,0.9)" />
            <Text style={styles.route} numberOfLines={1}>{route(trip.stops)}</Text>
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
export default function TripIdeas({ trips, navigation, limit, onSeeAll }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  // A limited row: the trips that are good this month first, then "See all".
  const data = useMemo(() => {
    if (!limit) return trips;
    const shown = goodThisMonthFirst(trips).slice(0, limit);
    return onSeeAll && trips.length > limit ? [...shown, { seeAll: true, shareId: 'see-all' }] : shown;
  }, [trips, limit, onSeeAll]);
  return (
    <FlatList
      data={data}
      keyExtractor={(t) => t.shareId}
      renderItem={({ item }) => (item.seeAll ? (
        <TouchableOpacity
          style={[styles.card, styles.seeAll]}
          activeOpacity={0.85}
          onPress={onSeeAll}
          accessibilityRole="button"
          accessibilityLabel={`See all ${trips.length} trip ideas`}
        >
          <View style={styles.seeAllIcon}>
            <Ionicons name="arrow-forward" size={22} color={COLORS.accentText} />
          </View>
          <Text style={styles.seeAllTitle}>See all trip ideas</Text>
          <Text style={styles.seeAllSub}>{trips.length} plans, every day planned</Text>
        </TouchableOpacity>
      ) : (
        <TripCard trip={item} onPress={(origin) => openTripIdea(navigation, item, origin)} />
      ))}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={CARD_WIDTH + GAP}
      decelerationRate="fast"
      contentContainerStyle={styles.list}
    />
  );
}

/** Opens a trip idea's plan; it grows from the card (`origin`), its photo and name there at once. */
export function openTripIdea(navigation, item, origin) {
  navigation.navigate('PublicTrip', {
    shareId: item.shareId,
    origin,
    preview: { name: item.name, coverPhotoUrl: item.coverPhotoUrl, description: item.description, days: item.days, bestTime: item.bestTime },
  });
}

const useStyles = themedStyles((COLORS) => StyleSheet.create({
  list: { paddingHorizontal: SIZES.spacing_lg, gap: GAP },
  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: COLORS.sand,
  },
  seeAll: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: SIZES.spacing_lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  seeAllIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.backgroundWarm,
    marginBottom: 6,
  },
  seeAllTitle: { fontSize: SIZES.lg, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  seeAllSub: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, textAlign: 'center', includeFontPadding: false },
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
