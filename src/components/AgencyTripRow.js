import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { placeName, placeCode, tripPhase } from './TripBoardingPass';
import { formatDateRange, daysUntil } from '../utils/tripDates';

/**
 * A trip in agency mode's Trips list: a plain row, no ticket. The place's
 * code, the trip's name, its dates and travellers, and where it stands.
 *
 *   [GOA]  Goa with the Shahs                 ( In 12 days )
 *          12–18 Jan · 4 travellers
 */
export default function AgencyTripRow({ trip, onPress, onLongPress, ...rest }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const place = placeName(trip);
  const phase = tripPhase(trip);
  const until = daysUntil(trip.startDate);

  const status = phase === 'now'
    ? { tone: 'live', text: 'Travelling' }
    : phase === 'upcoming'
      ? { tone: 'muted', text: until === 1 ? 'Tomorrow' : `In ${until} days` }
      : phase === 'draft'
        ? { tone: 'warn', text: 'Add dates' }
        : { tone: 'muted', text: 'Finished' };

  const count = typeof trip.memberCount === 'number' ? trip.memberCount : (trip.members?.length || 0);
  const meta = [
    trip.startDate ? formatDateRange(trip.startDate, trip.endDate) : 'No dates yet',
    count > 0 ? `${count} ${count === 1 ? 'traveller' : 'travellers'}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${trip.name}. ${meta}. ${status.text}`}
      {...rest}
    >
      <View style={[styles.code, phase === 'past' && styles.codePast]}>
        <Text style={styles.codeText}>{place ? placeCode(place) : '···'}</Text>
      </View>
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>{trip.name}</Text>
        <Text style={styles.meta} numberOfLines={1}>{meta}</Text>
      </View>
      <View style={[styles.pill, styles[`pill_${status.tone}`]]}>
        {status.tone === 'live' && <View style={styles.liveDot} />}
        <Text style={[styles.pillText, styles[`text_${status.tone}`]]} numberOfLines={1}>{status.text}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
    </Pressable>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: isDark ? 1 : 0,
    borderColor: 'rgba(255,255,255,0.07)',
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0 : 0.06,
    shadowRadius: 8,
    elevation: isDark ? 0 : 1,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  // The place's three-letter code, like the ticket's, on a soft tile.
  code: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? COLORS.field : COLORS.backgroundWarm,
  },
  codePast: { opacity: 0.6 },
  codeText: { fontSize: SIZES.sm, letterSpacing: 0.5, fontFamily: 'Poppins_700Bold', color: COLORS.textPrimary, includeFontPadding: false },
  text: { flex: 1, minWidth: 0 },
  name: { fontSize: SIZES.md + 1, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  meta: { marginTop: 3, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pill_live: { backgroundColor: isDark ? 'rgba(93,181,133,0.16)' : '#E6F4EC' },
  pill_warn: { backgroundColor: isDark ? 'rgba(232,88,43,0.16)' : '#FBEDE6' },
  pill_muted: { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : COLORS.backgroundWarm },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.success },
  pillText: { fontSize: SIZES.xs + 1, fontFamily: 'Poppins_600SemiBold', includeFontPadding: false },
  text_live: { color: isDark ? '#6FD29A' : '#237A4B' },
  text_warn: { color: COLORS.accentText },
  text_muted: { color: COLORS.textSecondary },
}));
