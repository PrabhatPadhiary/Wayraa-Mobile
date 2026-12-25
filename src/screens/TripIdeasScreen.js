import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, StatusBar, FlatList, Dimensions, RefreshControl } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ScreenHeader, Skeleton, FilterChips } from '../components';
import { TripCard, openTripIdea } from '../components/TripIdeas';
import { getReadyMadeTrips } from '../services/agencyService';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { LENGTH_LABELS, MONTH_NAMES, goodInMonth, goodThisMonthFirst, lengthOf } from '../utils/tripSeason';

const GAP = SIZES.spacing_md;
const CARD_W = (Dimensions.get('window').width - SIZES.spacing_base * 2 - GAP) / 2;
const CARD_H = Math.round(CARD_W * 1.35);

/**
 * Every trip idea, from Explore's "See all": a grid, the ones good this
 * month first, filtered by when and how long.
 *
 * Route params: trips (the list Explore already has, shown at once).
 */
export default function TripIdeasScreen({ route, navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const onBarScroll = useHideTabBarOnScroll();
  const month = new Date().getMonth();

  const [headerHeight, setHeaderHeight] = useState(0);
  const [trips, setTrips] = useState(route?.params?.trips || null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    try {
      setTrips(await getReadyMadeTrips());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const matches = useCallback((t, f) => {
    if (f === 'all') return true;
    if (f === 'now') return goodInMonth(t.bestTime, month);
    return lengthOf(t.days) === f;
  }, [month]);

  const sorted = useMemo(() => goodThisMonthFirst(trips || [], month), [trips, month]);
  // Only the filters something matches.
  const filters = useMemo(() => [
    { key: 'all', label: 'All' },
    { key: 'now', label: `Good in ${MONTH_NAMES[month].slice(0, 3)}` },
    ...Object.keys(LENGTH_LABELS).map((key) => ({ key, label: LENGTH_LABELS[key] })),
  ].filter((f) => f.key === 'all' || sorted.some((t) => matches(t, f.key))), [sorted, month, matches]);
  const shown = useMemo(() => sorted.filter((t) => matches(t, filter)), [sorted, filter, matches]);

  const header = (
    <View style={styles.filters}>
      {filters.length > 1 && (
        <FilterChips filters={filters} activeKey={filter} onChange={setFilter} variant="pills" tinted={false} />
      )}
    </View>
  );

  let empty = null;
  if (!trips && !failed) {
    empty = (
      <View style={styles.skeletons}>
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} width={CARD_W} height={CARD_H} radius={22} />)}
      </View>
    );
  } else if (failed && !trips) {
    empty = (
      <TouchableOpacity style={styles.notice} onPress={load} activeOpacity={0.8} accessibilityRole="button">
        <Ionicons name="cloud-offline-outline" size={18} color={COLORS.textSecondary} />
        <Text style={styles.noticeText}>Couldn't load trip ideas. Tap to try again.</Text>
      </TouchableOpacity>
    );
  } else {
    empty = (
      <View style={styles.notice}>
        <Ionicons name="compass-outline" size={18} color={COLORS.textSecondary} />
        <Text style={styles.noticeText}>No trip ideas like that yet.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle={statusBar} />

      <FlatList
        data={shown}
        keyExtractor={(t) => t.shareId}
        numColumns={2}
        columnWrapperStyle={shown.length ? styles.column : undefined}
        renderItem={({ item }) => (
          <TripCard
            trip={item}
            size={{ width: CARD_W, height: CARD_H }}
            onPress={(origin) => openTripIdea(navigation, item, origin)}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={[styles.list, { paddingTop: headerHeight + SIZES.spacing_sm }]}
        showsVerticalScrollIndicator={false}
        onScroll={onBarScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} progressViewOffset={headerHeight} />}
      />

      <ScreenHeader
        title="Trip ideas"
        subtitle="Day-by-day plans you can make your own"
        onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
        left={(
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={24} color={COLORS.textPrimary} />
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const useStyles = themedStyles((COLORS) => StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.backgroundWarm },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: SIZES.spacing_base, paddingBottom: 140, gap: GAP },
  column: { gap: GAP },
  filters: { marginBottom: SIZES.spacing_xs },
  skeletons: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    padding: SIZES.spacing_md,
    borderRadius: 16,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  noticeText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
}));
