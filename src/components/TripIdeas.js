import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, FlatList } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import PlaceImage from './PlaceImage';
import { SIZES } from '../constants';
import { themedStyles } from '../context/ThemeContext';

const CARD_WIDTH = 260;
const CARD_HEIGHT = 340;
const GAP = 14;

const length = (days) => (days ? `${days} day${days === 1 ? '' : 's'}` : null);
const route = (stops) => {
  const list = stops || [];
  return list.slice(0, 3).join(' → ') + (list.length > 3 ? ' …' : '');
};

function TripCard({ trip, onPress }) {
  const styles = useStyles();
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);
  const cover = !failed && trip.coverPhotoUrl;
  const days = length(trip.days);
  return (
    <TouchableOpacity
      ref={ref}
      style={styles.card}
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
export default function TripIdeas({ trips, navigation }) {
  const styles = useStyles();
  return (
    <FlatList
      data={trips}
      keyExtractor={(t) => t.shareId}
      renderItem={({ item }) => (
        <TripCard
          trip={item}
          onPress={(origin) => navigation.navigate('PublicTrip', {
            shareId: item.shareId,
            // The page opens from the card: its photo and name show at once, while the plan loads.
            origin,
            preview: { name: item.name, coverPhotoUrl: item.coverPhotoUrl, description: item.description, days: item.days, bestTime: item.bestTime },
          })}
        />
      )}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={CARD_WIDTH + GAP}
      decelerationRate="fast"
      contentContainerStyle={styles.list}
    />
  );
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
