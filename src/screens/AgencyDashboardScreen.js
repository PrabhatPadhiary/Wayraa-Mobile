import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, StatusBar } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import useUnreadNotifications from '../hooks/useUnreadNotifications';
import { useOnReconnect } from '../hooks/useNetwork';
import { getMyTrips, peekMyTrips, onMyTripsChanged, getMyAgency, peekMyAgency } from '../services';
import { tripPhase, tripAttention } from '../components/TripBoardingPass';
import { AgencyLogo } from '../components/AccountSwitch';
import { VerifiedTick } from '../components/AgencyPreview';
import { PressScale } from '../components/Motion';
import { formatDateRange, daysUntil, dayCount } from '../utils/tripDates';
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import { tripsForSide, isAgencySideTrip } from '../services/agencyMode';

/**
 * Agency mode's first tab (services/agencyMode): the agency's trips at a
 * glance. Who's travelling today, what's coming up and what still needs
 * doing on it, how many customers joined, and one button for a new trip.
 * Only agency trips count; personal ones stay on the personal side.
 */

const UPCOMING_SHOWN = 5;

// Customers on a trip: everyone but the agency (the owner).
const customersOn = (trip) => Math.max(0, (trip.memberCount || 0) - 1);

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function AgencyDashboardScreen({ navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const insets = useSafeAreaInsets();
  const onBarScroll = useHideTabBarOnScroll();
  const unread = useUnreadNotifications(true);
  const [agency, setAgency] = useState(() => peekMyAgency() || null);
  const [trips, setTrips] = useState(() => peekMyTrips() || []);
  const [loading, setLoading] = useState(() => !peekMyTrips());
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [list] = await Promise.all([
        getMyTrips(),
        getMyAgency().then((a) => { if (a) setAgency(a); }).catch(() => {}),
      ]);
      setTrips(Array.isArray(list) ? list : []);
    } catch {
      setError('Couldn\'t load your trips. Pull down to try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);
  useOnReconnect(load);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  // A trip made, changed or deleted elsewhere.
  useEffect(() => onMyTripsChanged(() => {
    const cached = peekMyTrips();
    if (Array.isArray(cached)) setTrips(cached);
  }), []);

  const { now, upcoming, drafts, customers } = useMemo(() => {
    const mine = tripsForSide(trips, true);
    const byStart = (a, b) => new Date(a.startDate) - new Date(b.startDate);
    const live = mine.filter((t) => tripPhase(t) === 'now').sort(byStart);
    const next = mine.filter((t) => tripPhase(t) === 'upcoming').sort(byStart);
    return {
      now: live,
      upcoming: next,
      drafts: mine.filter((t) => tripPhase(t) === 'draft'),
      customers: [...live, ...next].reduce((n, t) => n + customersOn(t), 0),
    };
  }, [trips]);
  const hasAny = trips.some(isAgencySideTrip);

  const openTrip = (trip) => navigation.navigate('TripDetail', { tripId: trip.id, tripName: trip.name });
  const openTrips = () => navigation.navigate('MyTrips');
  const newTrip = () => navigation.navigate('CreateTrip');

  const stats = [
    { key: 'now', value: now.length, label: 'Travelling now', icon: 'radio-button-on', color: COLORS.success },
    { key: 'next', value: upcoming.length, label: 'Coming up', icon: 'airplane', color: COLORS.accent },
    { key: 'people', value: customers, label: customers === 1 ? 'Customer joined' : 'Customers joined', icon: 'people', color: COLORS.primaryLight },
  ];

  return (
    <View style={styles.screen}>
      <StatusBar barStyle={statusBar} />
      <ScrollView
        onScroll={onBarScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + SIZES.spacing_base }]}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={COLORS.accent}
            colors={[COLORS.accent]}
            progressViewOffset={insets.top}
          />
        )}
      >
        {/* The agency, and the bell. */}
        <View style={styles.header}>
          <AgencyLogo name={agency?.name} logoUrl={agency?.logoUrl} size={46} />
          <View style={styles.headerText}>
            <Text style={styles.kicker} numberOfLines={1}>{greeting()}</Text>
            <Text style={styles.agencyName} numberOfLines={1} accessibilityRole="header">{agency?.name || 'Your agency'}</Text>
          </View>
          <TouchableOpacity
            style={styles.bell}
            onPress={() => navigation.navigate('Notifications')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={unread ? `Notifications, ${unread} unread` : 'Notifications'}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons name="notifications-outline" size={23} color={COLORS.textSecondary} />
            {unread > 0 && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText} allowFontScaling={false}>{unread > 9 ? '9+' : unread}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* Verified, or waiting to be. */}
        {!!agency && (agency.verified ? (
          <View style={styles.verifiedRow}>
            <VerifiedTick />
            <Text style={styles.verifiedText}>Customers see the Verified badge on your trips.</Text>
          </View>
        ) : (
          <View style={styles.pending}>
            <Ionicons name="hourglass-outline" size={18} color={COLORS.primaryLight} />
            <Text style={styles.pendingText}>
              <Text style={styles.pendingStrong}>Waiting for verification. </Text>
              Wayraa checks every new agency. Once it's done, a Verified badge shows on your trips.
            </Text>
          </View>
        ))}

        {/* At a glance */}
        <View style={styles.stats}>
          {stats.map((st) => (
            <View key={st.key} style={styles.stat} accessible accessibilityLabel={`${st.value} ${st.label}`}>
              <Ionicons name={st.icon} size={16} color={st.color} />
              <Text style={styles.statValue}>{loading ? '–' : st.value}</Text>
              <Text style={styles.statLabel} numberOfLines={2}>{st.label}</Text>
            </View>
          ))}
        </View>

        <PressScale style={styles.newTrip} onPress={newTrip} haptic accessibilityRole="button" accessibilityLabel="Plan a trip for a customer">
          <Ionicons name="add" size={20} color={COLORS.white} />
          <Text style={styles.newTripText}>Plan a trip for a customer</Text>
        </PressScale>

        {!!error && <Text style={styles.error}>{error}</Text>}

        {/* No agency trips yet: how it works. */}
        {!loading && !hasAny && (
          <View style={styles.howCard}>
            <Text style={styles.howTitle}>Send your first trip</Text>
            {[
              { icon: 'map-outline', text: 'Plan the days, stays and things to carry.' },
              { icon: 'logo-whatsapp', text: 'Send the link on WhatsApp. No app needed to open it.' },
              { icon: 'notifications-outline', text: 'Customers who tap Get live updates see every change you make.' },
            ].map((p, i) => (
              <View key={p.icon} style={styles.howRow}>
                <View style={styles.howNum}><Text style={styles.howNumText}>{i + 1}</Text></View>
                <Ionicons name={p.icon} size={17} color={COLORS.primaryLight} />
                <Text style={styles.howText}>{p.text}</Text>
              </View>
            ))}
          </View>
        )}

        {now.length > 0 && (
          <Section title="Travelling now" count={now.length}>
            {now.map((t) => <TripRow key={t.id} trip={t} live onPress={() => openTrip(t)} />)}
          </Section>
        )}

        {upcoming.length > 0 && (
          <Section
            title="Coming up"
            count={upcoming.length}
            action={upcoming.length > UPCOMING_SHOWN ? { label: 'See all', onPress: openTrips } : null}
          >
            {upcoming.slice(0, UPCOMING_SHOWN).map((t) => <TripRow key={t.id} trip={t} onPress={() => openTrip(t)} />)}
          </Section>
        )}

        {drafts.length > 0 && (
          <TouchableOpacity style={styles.drafts} onPress={openTrips} activeOpacity={0.8} accessibilityRole="button">
            <Ionicons name="create-outline" size={18} color={COLORS.primaryLight} />
            <Text style={styles.draftsText}>
              {drafts.length} {drafts.length === 1 ? 'trip needs' : 'trips need'} dates before you send {drafts.length === 1 ? 'it' : 'them'}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
          </TouchableOpacity>
        )}
      </ScrollView>
    </View>
  );
}

function Section({ title, count, action, children }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Text style={styles.sectionCount}>{count}</Text>
        <View style={styles.flex} />
        {!!action && (
          <TouchableOpacity onPress={action.onPress} hitSlop={8} accessibilityRole="button">
            <Text style={styles.sectionLink}>{action.label}</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

/** One trip: cover, name, when, customers, and what's left to do. */
function TripRow({ trip, live, onPress }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const cover = placePhotoUrl(trip.primaryPlaceId) || normalizePhotoUrl(trip.coverPhotoUrl);
  const until = daysUntil(trip.startDate);
  const total = dayCount(trip.startDate, trip.endDate);
  const when = live
    ? (total ? `Day ${Math.min(total, 1 - until)} of ${total}` : 'Today')
    : until === 1 ? 'Tomorrow' : `In ${until} days`;
  const people = customersOn(trip);
  // No budget on agency trips: only the plan and the checklist.
  const todo = tripAttention(trip).filter((a) => a.key !== 'money')[0];
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`${trip.name}, ${when}, ${people} ${people === 1 ? 'customer' : 'customers'}`}
    >
      {cover ? (
        <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" cachePolicy="memory-disk" />
      ) : (
        <View style={[styles.cover, styles.coverEmpty]}>
          <Ionicons name="map-outline" size={18} color={COLORS.textMuted} />
        </View>
      )}
      <View style={styles.rowText}>
        <Text style={styles.rowName} numberOfLines={1}>{trip.name}</Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {formatDateRange(trip.startDate, trip.endDate) || trip.primaryDestination || ''}
        </Text>
        <View style={styles.rowChips}>
          <View style={[styles.chip, live && styles.chipLive]}>
            <Text style={[styles.chipText, live && styles.chipTextLive]}>{when}</Text>
          </View>
          <View style={styles.chipPlain}>
            <Ionicons name="people-outline" size={12} color={COLORS.textSecondary} />
            <Text style={styles.chipPlainText}>{people}</Text>
          </View>
          {!!todo && todo.tone !== 'done' && (
            <View style={styles.chipPlain}>
              <Ionicons name={todo.icon} size={12} color={COLORS.accentText} />
              <Text style={[styles.chipPlainText, styles.todoText]} numberOfLines={1}>{todo.text}</Text>
            </View>
          )}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
    </TouchableOpacity>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.backgroundWarm },
  content: { paddingHorizontal: SIZES.spacing_base, paddingBottom: 140 },
  flex: { flex: 1 },

  header: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md },
  headerText: { flex: 1, minWidth: 0 },
  kicker: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  agencyName: { fontSize: SIZES.xl, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  bell: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  bellBadge: {
    position: 'absolute',
    top: 6,
    right: 5,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  bellBadgeText: { fontSize: 10, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },

  verifiedRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_sm, marginTop: SIZES.spacing_base },
  verifiedText: { flex: 1, fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  pending: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_base,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.border,
  },
  pendingText: { flex: 1, fontSize: SIZES.xs, lineHeight: 18, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary },
  pendingStrong: { fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary },

  stats: { flexDirection: 'row', gap: SIZES.spacing_sm, marginTop: SIZES.spacing_lg },
  stat: {
    flex: 1,
    gap: 4,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.surface,
  },
  statValue: { fontSize: 26, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  statLabel: { fontSize: SIZES.xs, lineHeight: 16, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },

  newTrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 52,
    marginTop: SIZES.spacing_base,
    borderRadius: 999,
    backgroundColor: COLORS.accent,
  },
  newTripText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },

  error: { marginTop: SIZES.spacing_base, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.error, textAlign: 'center' },

  howCard: {
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_xl,
    padding: SIZES.spacing_base,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.surface,
  },
  howTitle: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  howRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_sm },
  howNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.backgroundWarm,
  },
  howNumText: { fontSize: 11, fontFamily: 'Poppins_600SemiBold', color: COLORS.primary, includeFontPadding: false },
  howText: { flex: 1, fontSize: SIZES.sm, lineHeight: 19, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary },

  section: { marginTop: SIZES.spacing_xl },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SIZES.spacing_sm },
  sectionTitle: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  sectionCount: { fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: COLORS.textMuted, includeFontPadding: false },
  sectionLink: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText, includeFontPadding: false },
  card: { borderRadius: SIZES.radius_lg, backgroundColor: COLORS.surface, overflow: 'hidden' },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  cover: { width: 56, height: 56, borderRadius: SIZES.radius_md },
  coverEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.sand },
  rowText: { flex: 1, minWidth: 0 },
  rowName: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  rowMeta: { marginTop: 1, fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  rowChips: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, flexWrap: 'nowrap' },
  chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: COLORS.backgroundWarm },
  chipLive: { backgroundColor: isDark ? '#17302A' : '#E6F4EC' },
  chipText: { fontSize: 11, fontFamily: 'Poppins_600SemiBold', color: COLORS.primary, includeFontPadding: false },
  chipTextLive: { color: '#237A4B' },
  chipPlain: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1, minWidth: 0 },
  chipPlainText: { fontSize: 11, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },
  todoText: { color: COLORS.accentText, flexShrink: 1 },

  drafts: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_base,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.surface,
  },
  draftsText: { flex: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
}));
