import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Image from './PlaceImage';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { formatDateRange, dayCount, daysUntil } from '../utils/tripDates';
import { fallbackGradientFor } from './PlaceTile';
import Skeleton from './Skeleton';
import { PressScale } from './Motion';

export const NEXT_TRIP_CARD_HEIGHT = 190;

/** Label above the trip and the pill at the bottom right, by trip status. */
function describeTrip(trip) {
  const status = (trip.status || '').toLowerCase();

  if (status === 'in_progress') {
    const total = dayCount(trip.startDate, trip.endDate);
    const started = daysUntil(trip.startDate);
    const day = started != null ? 1 - started : null;
    return {
      eyebrow: 'Happening now',
      pill: total && day > 0 ? `Day ${Math.min(day, total)} of ${total}` : 'In progress',
    };
  }

  if (status === 'planning') {
    const days = daysUntil(trip.startDate);
    let pill = 'Upcoming';
    if (days === 0) pill = 'Starts today';
    else if (days === 1) pill = 'Tomorrow';
    else if (days > 1) pill = `In ${days} days`;
    return { eyebrow: 'Your next trip', pill };
  }

  return { eyebrow: 'Continue planning', pill: 'Add dates' };
}

// Longest the card waits for its photo before showing the text anyway.
const REVEAL_TIMEOUT_MS = 2500;

/**
 * Featured card for the user's most relevant trip, shown at the top of Explore.
 *
 * The card stays under a pulsing skeleton until its photo has loaded, so the
 * text and image appear together. If there's no photo, it fails, or it takes
 * longer than REVEAL_TIMEOUT_MS, the card reveals anyway (with the fallback
 * gradient if the photo never arrives).
 *
 * @param {object} trip       a trip from GET /api/Trips
 * @param {string|null} [imageUri]
 * @param {() => void} onPress
 * @param {boolean} [stacked]  in a wallet stack (no side margin, a fine edge)
 * @param {boolean} [behind]   behind the front card: only its top strip shows,
 *   so the trip's name is there instead of its label
 * @param {boolean} [loadPhoto]  false while the card is still off screen: it
 *   stays a skeleton and its photo (a paid Google request) waits
 */
export default function NextTripCard({ trip, imageUri, onPress, stacked = false, behind = false, loadPhoto = true }) {
  const styles = useStyles();
  const [failed, setFailed] = useState(false);
  const [revealed, setRevealed] = useState(!imageUri);

  // A new photo gets another chance to load (and hides the card again).
  useEffect(() => {
    setFailed(false);
    setRevealed(!imageUri);
    if (!imageUri || !loadPhoto) return undefined;
    const timer = setTimeout(() => setRevealed(true), REVEAL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [imageUri, loadPhoto]);

  const { eyebrow, pill } = describeTrip(trip);
  const destination = trip.primaryDestination || trip.name;
  const dates = formatDateRange(trip.startDate, trip.endDate) || 'Dates not set';
  const showImage = !!imageUri && !failed;
  // Who's going and how much is planned: "2 travellers · 5 places saved".
  const people = Math.max(trip.travelersCount || 0, trip.memberCount || 0);
  const saved = Array.isArray(trip.placeIds) ? trip.placeIds.length : 0;
  const plan = [
    people > 1 ? `${people} travellers` : null,
    saved > 0 ? `${saved} ${saved === 1 ? 'place' : 'places'} saved` : null,
  ].filter(Boolean).join(' · ');

  return (
    <PressScale
      style={[styles.card, stacked && styles.cardStacked]}
      scale={0.98}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${eyebrow}: ${trip.name}, ${pill}`}
    >
      {showImage && !loadPhoto ? null : showImage ? (
        <Image
          source={{ uri: imageUri }}
          style={styles.image}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={200}
          onLoad={() => setRevealed(true)}
          onError={() => {
            setFailed(true);
            setRevealed(true);
          }}
        />
      ) : (
        <LinearGradient
          colors={fallbackGradientFor(destination)}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.image}
        />
      )}

      <LinearGradient
        colors={[behind ? 'rgba(0,0,0,0.6)' : 'rgba(0,0,0,0.25)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.7)']}
        locations={[0, 0.4, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {behind ? (
        <View style={styles.strip}>
          <Text style={styles.stripName} numberOfLines={1} maxFontSizeMultiplier={1.1}>{trip.name}</Text>
          <Text style={styles.stripPill} numberOfLines={1} maxFontSizeMultiplier={1.1}>{pill}</Text>
        </View>
      ) : (
        <View style={styles.eyebrowChip}>
          <Text style={styles.eyebrowText}>{eyebrow}</Text>
        </View>
      )}

      <View style={styles.footer}>
        <View style={styles.footerText}>
          <Text style={styles.name} numberOfLines={1}>{trip.name}</Text>
          <View style={styles.metaRow}>
            <Ionicons name="location-outline" size={13} color="rgba(255,255,255,0.85)" />
            <Text style={styles.metaText} numberOfLines={1}>{destination}</Text>
          </View>
          <View style={styles.metaRow}>
            <Ionicons name="calendar-outline" size={13} color="rgba(255,255,255,0.85)" />
            <Text style={styles.metaText} numberOfLines={1}>{dates}</Text>
          </View>
          {!!plan && (
            <View style={styles.metaRow}>
              <Ionicons name="people-outline" size={13} color="rgba(255,255,255,0.85)" />
              <Text style={styles.metaText} numberOfLines={1}>{plan}</Text>
            </View>
          )}
        </View>

        <View style={styles.pill}>
          <Text style={styles.pillText}>{pill}</Text>
        </View>
      </View>

      {/* Covers everything until the photo is ready, then disappears. The
          image underneath keeps loading the whole time. */}
      {!revealed && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Skeleton width="100%" height="100%" radius={0} />
        </View>
      )}
    </PressScale>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  card: {
    height: NEXT_TRIP_CARD_HEIGHT,
    marginHorizontal: SIZES.spacing_lg,
    borderRadius: SIZES.radius_lg,
    overflow: 'hidden',
    backgroundColor: COLORS.sand,
  },
  // The stack sets the spacing; the fine edge tells the cards apart.
  cardStacked: {
    marginHorizontal: 0,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
  },
  // The part that shows above the card in front.
  strip: {
    position: 'absolute',
    top: 4,
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_md,
  },
  stripName: {
    flex: 1,
    fontSize: SIZES.sm,
    lineHeight: 18,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  stripPill: {
    fontSize: SIZES.sm,
    lineHeight: 18,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.9)',
    includeFontPadding: false,
  },
  image: {
    ...StyleSheet.absoluteFill,
  },
  eyebrowChip: {
    position: 'absolute',
    top: SIZES.spacing_md,
    left: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 5,
    borderRadius: SIZES.radius_full,
    backgroundColor: isDark ? 'rgba(23, 33, 42, 0.9)' : 'rgba(255,255,255,0.92)',
  },
  eyebrowText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_md,
  },
  footerText: {
    flex: 1,
  },
  name: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    marginBottom: 2,
    includeFontPadding: false,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  metaText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.9)',
    includeFontPadding: false,
  },
  pill: {
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 6,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accentDeep,
  },
  pillText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
}));
