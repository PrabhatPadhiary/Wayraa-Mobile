import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { CURATED_DESTINATIONS } from '../constants/curatedDestinations';
import { peekMyTrips, tripsForSide } from '../services';

const RECENT_MAX = 5;
const POPULAR_MAX = 6;

/**
 * New trip, agency mode, before anything's typed: places to start from.
 *   - Your recent destinations: the main places of the agency's own trips,
 *     newest first (agencies sell the same places again and again).
 *   - Popular: the app's curated picks (no Google cost), India first.
 * Text rows only: no photos, no lookups. Each gives `onPick` a destination
 * like the search's result ({ placeId, name, secondary, photoUrl }).
 */
export default function AgencyDestinationSuggestions({ onPick }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();

  const recent = useMemo(() => {
    const trips = tripsForSide(peekMyTrips() || [], true);
    const sorted = [...trips].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    const seen = new Set();
    const out = [];
    sorted.forEach((t) => {
      const placeId = t.primaryPlaceId;
      const full = (t.primaryDestination || '').trim();
      if (!placeId || !full || seen.has(placeId)) return;
      seen.add(placeId);
      const [name, ...rest] = full.split(',').map((x) => x.trim()).filter(Boolean);
      out.push({ placeId, name, secondary: rest.join(', ') || undefined });
    });
    return out.slice(0, RECENT_MAX);
  }, []);

  const popular = useMemo(() => {
    const seen = new Set(recent.map((r) => r.placeId));
    const all = Object.values(CURATED_DESTINATIONS).flat()
      .filter((d) => d.kind !== 'place' && d.placeId && !seen.has(d.placeId) && (seen.add(d.placeId) || true));
    const india = all.filter((d) => d.country === 'India');
    const rest = all.filter((d) => d.country !== 'India');
    return [...india, ...rest].slice(0, POPULAR_MAX)
      // The curated photo is free (not Google's): it becomes the trip's cover.
      .map((d) => ({ placeId: d.placeId, name: d.name, secondary: d.country, photoUrl: d.image }));
  }, [recent]);

  const Row = ({ item, icon, first }) => (
    <TouchableOpacity
      style={[styles.row, !first && styles.rowDivider]}
      onPress={() => onPick(item)}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={[item.name, item.secondary].filter(Boolean).join(', ')}
    >
      <View style={styles.icon}>
        <Ionicons name={icon} size={15} color={COLORS.textSecondary} />
      </View>
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
        {!!item.secondary && <Text style={styles.secondary} numberOfLines={1}>{item.secondary}</Text>}
      </View>
      <Ionicons name="arrow-forward" size={15} color={COLORS.textMuted} />
    </TouchableOpacity>
  );

  return (
    <View>
      {recent.length > 0 && (
        <>
          <Text style={styles.label}>YOUR RECENT DESTINATIONS</Text>
          <View style={styles.group}>
            {recent.map((item, i) => <Row key={item.placeId} item={item} icon="time-outline" first={i === 0} />)}
          </View>
        </>
      )}
      <Text style={styles.label}>POPULAR</Text>
      <View style={styles.group}>
        {popular.map((item, i) => <Row key={item.placeId} item={item} icon="trending-up" first={i === 0} />)}
      </View>
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  label: {
    marginTop: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_sm,
    fontSize: 10,
    letterSpacing: 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  group: {
    borderRadius: 16,
    backgroundColor: COLORS.surface,
    borderWidth: isDark ? 1 : 0,
    borderColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 54,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: isDark ? 'rgba(255,255,255,0.1)' : COLORS.border,
  },
  icon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? COLORS.field : COLORS.backgroundWarm,
  },
  text: { flex: 1, minWidth: 0 },
  name: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  secondary: { marginTop: 2, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
}));
