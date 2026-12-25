import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  SectionList,
  ScrollView,
  RefreshControl,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ScreenHeader, Skeleton } from '../components';
import { TripCard, openTripIdea } from '../components/TripIdeas';
import { getReadyMadeTrips } from '../services/agencyService';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { LENGTH_LABELS, MONTH_NAMES, goodInMonth, lengthOf } from '../utils/tripSeason';

// Full width, tall: a big photo per trip.
const CARD_W = Dimensions.get('window').width - SIZES.spacing_base * 2;
const CARD_H = Math.round(Math.min(CARD_W * 1.05, 440));

/**
 * Every trip idea, from Explore's "See all": one big photo card each, the
 * ones good this month first, then the rest; pills above narrow by length.
 *
 * Route params: trips (the list Explore already has, shown at once).
 */
export default function TripIdeasScreen({ route: navRoute, navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const onBarScroll = useHideTabBarOnScroll();
  const month = new Date().getMonth();

  const [headerHeight, setHeaderHeight] = useState(0);
  const [trips, setTrips] = useState(navRoute?.params?.trips || null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [length, setLength] = useState('all');

  // From a destination with several ideas: just those (by share id).
  const only = navRoute?.params?.only;
  const load = useCallback(async () => {
    try {
      const all = await getReadyMadeTrips();
      setTrips(only ? all.filter((t) => only.includes(t.shareId)) : all);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [only]);

  useEffect(() => { load(); }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  // Only the lengths some trip has.
  const lengths = useMemo(() => [
    { key: 'all', label: 'All' },
    ...Object.keys(LENGTH_LABELS)
      .filter((key) => (trips || []).some((t) => lengthOf(t.days) === key))
      .map((key) => ({ key, label: LENGTH_LABELS[key] })),
  ], [trips]);

  const sections = useMemo(() => {
    const list = (trips || []).filter((t) => length === 'all' || lengthOf(t.days) === length);
    const now = list.filter((t) => goodInMonth(t.bestTime, month));
    const later = list.filter((t) => !goodInMonth(t.bestTime, month));
    return [
      { key: 'now', title: `Good in ${MONTH_NAMES[month]}`, sub: 'The weather is right for these now', data: now },
      { key: 'later', title: 'Other times of the year', sub: 'Worth planning ahead', data: later },
    ].filter((s) => s.data.length);
  }, [trips, length, month]);

  const header = lengths.length > 2 ? (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.pills}
      style={styles.pillsScroll}
    >
      {lengths.map((f) => {
        const on = f.key === length;
        return (
          <TouchableOpacity
            key={f.key}
            style={[styles.pill, on && styles.pillOn]}
            onPress={() => setLength(f.key)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
          >
            <Text style={[styles.pillText, on && styles.pillTextOn]}>{f.label}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  ) : null;

  let empty;
  if (!trips && !failed) {
    empty = (
      <View style={styles.skeletons}>
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} width="100%" height={CARD_H} radius={22} />)}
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
        <Text style={styles.noticeText}>No trip ideas of that length yet.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle={statusBar} />

      <SectionList
        sections={sections}
        keyExtractor={(t) => t.shareId}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <TripCard
              trip={item}
              size={{ width: CARD_W, height: CARD_H }}
              large
              onPress={(origin) => openTripIdea(navigation, item, origin)}
            />
          </View>
        )}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionSub}>{section.sub}</Text>
          </View>
        )}
        stickySectionHeadersEnabled={false}
        ItemSeparatorComponent={() => <View style={styles.gap} />}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={{ paddingTop: headerHeight + SIZES.spacing_sm, paddingBottom: 140 }}
        showsVerticalScrollIndicator={false}
        onScroll={onBarScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} progressViewOffset={headerHeight} />}
      />

      <ScreenHeader
        title={navRoute?.params?.title || 'Trip ideas'}
        subtitle="Every day planned, ready to make your own"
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

  // Length pills: their own sideways row, so they never run off the screen.
  pillsScroll: { flexGrow: 0 },
  pills: { paddingHorizontal: SIZES.spacing_base, paddingVertical: SIZES.spacing_xs, gap: SIZES.spacing_sm },
  pill: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pillOn: { backgroundColor: COLORS.inkFill, borderColor: COLORS.inkFill },
  pillText: { fontSize: SIZES.sm + 1, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },
  pillTextOn: { color: '#FFFFFF' },

  sectionHead: {
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: SIZES.spacing_lg,
    paddingBottom: SIZES.spacing_md,
  },
  sectionTitle: { fontSize: SIZES.xl, fontFamily: 'Poppins_700Bold', color: COLORS.textPrimary, includeFontPadding: false },
  sectionSub: { marginTop: 2, fontSize: SIZES.md, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },

  gap: { height: SIZES.spacing_base },
  card: { paddingHorizontal: SIZES.spacing_base },
  skeletons: { paddingHorizontal: SIZES.spacing_base, paddingTop: SIZES.spacing_lg, gap: SIZES.spacing_md },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginHorizontal: SIZES.spacing_base,
    marginTop: SIZES.spacing_lg,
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
