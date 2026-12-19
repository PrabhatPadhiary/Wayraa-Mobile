import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import PlaceImage from '../components/PlaceImage';
import { COLORS, SIZES } from '../constants';
import useAuth from '../hooks/useAuth';
import { showSignIn } from '../components/SignInHost';
import { showAlert } from '../components/AppDialog';
import { getPublicTrip, getMyTripFromLink, joinFromPublicLink, agencyContactLinks } from '../services';

const DAY = 86400000;
const CATEGORY = {
  stay: { label: 'Stay', color: COLORS.primary },
  food: { label: 'Food', color: '#C8352B' },
  activity: { label: 'Activity', color: '#3E8E63' },
  transport: { label: 'Travel', color: '#5E7A93' },
  custom: { label: 'Plan', color: COLORS.textMuted },
};
const SLOT_RANK = { morning: 0, afternoon: 1, evening: 2, anytime: 3 };

const ymd = (iso) => String(iso || '').slice(0, 10);
const dayLabel = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
function clock(t) {
  const [h, m] = String(t).split(':').map(Number);
  if (!Number.isFinite(h)) return t;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
function slotOf(item) {
  const s = (item.slot || '').toLowerCase();
  if (SLOT_RANK[s] != null) return s;
  if (item.startTime) {
    const h = Number(item.startTime.split(':')[0]);
    return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
  }
  return 'anytime';
}
function timeLabel(item) {
  if (item.startTime) return clock(item.startTime);
  const s = slotOf(item);
  return s === 'anytime' ? 'Any time' : s[0].toUpperCase() + s.slice(1);
}
const initialsOf = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

/** Every day of the trip with its plans (as the website's /t/<id> page). */
function buildDays(trip) {
  const byDate = new Map();
  (trip.itinerary || []).forEach((i) => {
    const d = ymd(i.scheduledDate);
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(i);
  });
  let dates = [...byDate.keys()];
  if (trip.startDate && trip.endDate) {
    dates = [];
    const end = Date.parse(ymd(trip.endDate));
    for (let at = Date.parse(ymd(trip.startDate)); at <= end && dates.length < 120; at += DAY) {
      dates.push(new Date(at).toISOString().slice(0, 10));
    }
    byDate.forEach((_, d) => { if (!dates.includes(d)) dates.push(d); });
  }
  dates.sort();
  const stops = trip.destinations || [];
  return dates.map((date, i) => {
    const items = (byDate.get(date) || []).slice().sort((a, b) =>
      (a.stayRole === 'checkout' ? -1 : SLOT_RANK[slotOf(a)]) - (b.stayRole === 'checkout' ? -1 : SLOT_RANK[slotOf(b)])
      || (a.startTime || '99').localeCompare(b.startTime || '99'));
    const dated = stops.find((s) => s.startDate && s.endDate && ymd(s.startDate) <= date && date <= ymd(s.endDate));
    const id = items.find((x) => !x.stayRole)?.destinationId || items[0]?.destinationId;
    const stop = dated || stops.find((s) => s.id === id) || (stops.length === 1 ? stops[0] : null);
    return { n: i + 1, date, items, stop };
  });
}

/**
 * A trip's public link opened in the app (https://wayraa.com/t/<id>).
 *
 * On the trip already: straight into it. Otherwise the plan, read-only (as
 * the website shows it), with the agency's contact buttons, and for agency
 * trips "Get live updates": sign in and join as a viewer.
 */
export default function PublicTripScreen({ navigation, route }) {
  const shareId = route?.params?.shareId || '';
  const insets = useSafeAreaInsets();
  const { isAuthenticated, isAuthReady } = useAuth();
  const [trip, setTrip] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | gone | error
  const [joining, setJoining] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);

  const openTrip = useCallback((tripId, tripName) => {
    navigation.replace('TripDetail', { tripId, tripName });
  }, [navigation]);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const t = await getPublicTrip(shareId);
      setTrip(t);
      setState('ready');
    } catch (e) {
      setState(e?.status === 404 || e?.status === 400 ? 'gone' : 'error');
    }
  }, [shareId]);

  useEffect(() => { load(); }, [load]);

  // On this trip already: open it instead of the read-only plan.
  useEffect(() => {
    if (!isAuthReady || !isAuthenticated || !shareId) return;
    getMyTripFromLink(shareId)
      .then((tripId) => { if (tripId) openTrip(tripId, trip?.name); })
      .catch(() => {});
  }, [isAuthReady, isAuthenticated, shareId]); // eslint-disable-line react-hooks/exhaustive-deps

  const join = async () => {
    if (joining) return;
    setJoining(true);
    try {
      const { tripId } = await joinFromPublicLink(shareId);
      openTrip(tripId, trip?.name);
    } catch (e) {
      showAlert('Couldn\'t join', e?.message || 'Please try again.');
      setJoining(false);
    }
  };

  const getUpdates = () => {
    if (isAuthenticated) { join(); return; }
    showSignIn({ title: 'Sign in to get live updates', onSignedIn: () => join() });
  };

  const days = useMemo(() => (trip ? buildDays(trip) : []), [trip]);
  const stays = useMemo(() => (trip?.destinations || []).flatMap((d) => (d.stays || []).map((s) => ({ ...s, stopName: d.name }))), [trip]);
  const contacts = agencyContactLinks(trip?.agency, trip?.name);
  const open = (url) => url && Linking.openURL(url).catch(() => {});

  const back = (
    <TouchableOpacity
      style={[styles.back, { top: insets.top + SIZES.spacing_sm }]}
      onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('MyTripsHome'))}
      accessibilityRole="button"
      accessibilityLabel="Go back"
    >
      <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
    </TouchableOpacity>
  );

  if (state !== 'ready') {
    return (
      <View style={[styles.container, styles.center]}>
        <StatusBar barStyle="dark-content" />
        {state === 'loading' ? (
          <ActivityIndicator color={COLORS.accent} />
        ) : (
          <View style={styles.message}>
            <Ionicons name={state === 'gone' ? 'link-outline' : 'cloud-offline-outline'} size={36} color={COLORS.textMuted} />
            <Text style={styles.messageTitle}>{state === 'gone' ? 'This trip link isn\'t working' : 'Couldn\'t load the trip'}</Text>
            <Text style={styles.messageText}>
              {state === 'gone' ? 'It may have been turned off or replaced. Ask whoever sent it for the latest link.' : 'Check your connection and try again.'}
            </Text>
            {state === 'error' && (
              <TouchableOpacity style={styles.button} onPress={load} accessibilityRole="button">
                <Text style={styles.buttonText}>Try again</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
        {back}
      </View>
    );
  }

  const agency = trip.agency;
  const cover = !coverFailed && trip.coverPhotoUrl;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}>
        {/* Cover */}
        <View style={[styles.hero, { height: 300 + insets.top }]}>
          {cover && <PlaceImage source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" onError={() => setCoverFailed(true)} />}
          <LinearGradient colors={['rgba(28,40,51,0.05)', 'rgba(28,40,51,0.85)']} locations={[0.3, 1]} style={StyleSheet.absoluteFill} />
          <View style={styles.heroText}>
            {!!agency && <Text style={styles.heroAgency} numberOfLines={1}>{agency.name}</Text>}
            <Text style={styles.heroTitle}>{trip.name}</Text>
            {!!days.length && (
              <Text style={styles.heroFacts}>
                {days.length} day{days.length === 1 ? '' : 's'}
                {trip.startDate ? ` · ${dayLabel(ymd(trip.startDate))}` : ''}
                {trip.endDate && ymd(trip.endDate) !== ymd(trip.startDate) ? ` – ${dayLabel(ymd(trip.endDate))}` : ''}
              </Text>
            )}
          </View>
        </View>

        <View style={styles.body}>
          {/* Route */}
          {!!trip.destinations?.length && (
            <View style={styles.route}>
              {trip.destinations.map((d, i) => (
                <View key={d.id} style={styles.routeChip}>
                  <View style={styles.routeN}><Text style={styles.routeNText}>{i + 1}</Text></View>
                  <Text style={styles.routeName} numberOfLines={1}>{d.name}</Text>
                </View>
              ))}
            </View>
          )}
          {!!trip.description && <Text style={styles.description}>{trip.description}</Text>}

          {/* The agency */}
          {!!agency && (
            <View style={styles.card}>
              <View style={styles.agencyRow}>
                <View style={[styles.agencyLogo, !!agency.logoUrl && styles.agencyLogoFramed]}>
                  {agency.logoUrl
                    ? <Image source={{ uri: agency.logoUrl }} style={styles.agencyLogoImage} contentFit="contain" />
                    : <Text style={styles.agencyInitials}>{initialsOf(agency.name)}</Text>}
                </View>
                <View style={styles.flex}>
                  <Text style={styles.kicker}>YOUR TRAVEL AGENCY</Text>
                  <Text style={styles.agencyName}>{agency.name}</Text>
                  {!!agency.city && <Text style={styles.agencyCity}>{agency.city}</Text>}
                </View>
              </View>
              <View style={styles.chips}>
                {!!contacts.whatsApp && (
                  <TouchableOpacity style={[styles.chip, styles.chipWa]} onPress={() => open(contacts.whatsApp)} accessibilityRole="button">
                    <Ionicons name="logo-whatsapp" size={16} color={COLORS.white} />
                    <Text style={[styles.chipText, styles.chipTextWa]}>WhatsApp</Text>
                  </TouchableOpacity>
                )}
                {!!contacts.call && (
                  <TouchableOpacity style={styles.chip} onPress={() => open(contacts.call)} accessibilityRole="button">
                    <Ionicons name="call-outline" size={15} color={COLORS.textPrimary} />
                    <Text style={styles.chipText}>Call</Text>
                  </TouchableOpacity>
                )}
                {!!contacts.email && (
                  <TouchableOpacity style={styles.chip} onPress={() => open(contacts.email)} accessibilityRole="button">
                    <Ionicons name="mail-outline" size={15} color={COLORS.textPrimary} />
                    <Text style={styles.chipText}>Email</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {/* Live updates (agency trips) */}
          {!!trip.canJoin && (
            <View style={[styles.card, styles.updates]}>
              <Text style={styles.updatesTitle}>Get live updates</Text>
              <Text style={styles.updatesText}>Changes to the plan, pickup times and reminders as they happen, plus the things to carry.</Text>
              <TouchableOpacity style={[styles.button, joining && styles.buttonBusy]} onPress={getUpdates} disabled={joining} accessibilityRole="button">
                {joining ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.buttonText}>Get updates</Text>}
              </TouchableOpacity>
            </View>
          )}

          {/* Stays */}
          {!!stays.length && (
            <>
              <Text style={styles.section}>Where you'll stay</Text>
              {stays.map((s) => (
                <View key={s.id} style={styles.card}>
                  <Text style={styles.kicker}>{s.stopName.toUpperCase()}</Text>
                  <Text style={styles.stayName}>{s.placeName}</Text>
                  {!!s.checkIn && (
                    <Text style={styles.stayDates}>
                      {dayLabel(ymd(s.checkIn))}{s.checkInTime ? `, ${clock(s.checkInTime)}` : ''}
                      {s.checkOut ? ` → ${dayLabel(ymd(s.checkOut))}${s.checkOutTime ? `, ${clock(s.checkOutTime)}` : ''}` : ''}
                    </Text>
                  )}
                </View>
              ))}
            </>
          )}

          {/* Day by day */}
          {!!days.length && <Text style={styles.section}>Day by day</Text>}
          {days.map((d) => (
            <View key={d.date} style={styles.card}>
              <Text style={styles.dayN}>DAY {d.n}</Text>
              <Text style={styles.dayTitle}>{dayLabel(d.date)}{d.stop ? ` · ${d.stop.name}` : ''}</Text>
              {d.items.length ? d.items.map((item, idx) => {
                const cat = CATEGORY[item.category] || CATEGORY.custom;
                return (
                  <View key={item.id} style={styles.item}>
                    <Text style={styles.itemTime}>{timeLabel(item)}{item.startTime && item.endTime ? `\nto ${clock(item.endTime)}` : ''}</Text>
                    <View style={styles.itemRail}>
                      <View style={[styles.itemDot, { borderColor: cat.color }]} />
                      {idx < d.items.length - 1 && <View style={styles.itemLine} />}
                    </View>
                    <View style={styles.flex}>
                      <Text style={[styles.itemCat, { color: cat.color }]}>{cat.label.toUpperCase()}</Text>
                      <Text style={styles.itemTitle}>{item.title}</Text>
                      {!!item.notes && <Text style={styles.itemNotes}>{item.notes}</Text>}
                    </View>
                  </View>
                );
              }) : <Text style={styles.free}>Free day, nothing planned yet.</Text>}
            </View>
          ))}
        </View>
      </ScrollView>
      {back}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.backgroundWarm },
  center: { alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0 },
  back: {
    position: 'absolute',
    left: SIZES.spacing_base,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  message: { alignItems: 'center', paddingHorizontal: SIZES.spacing_xl, gap: SIZES.spacing_sm },
  messageTitle: { fontSize: SIZES.lg, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, textAlign: 'center', includeFontPadding: false },
  messageText: { fontSize: SIZES.sm, lineHeight: 20, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, textAlign: 'center', includeFontPadding: false },
  hero: { justifyContent: 'flex-end', backgroundColor: COLORS.primary, overflow: 'hidden' },
  heroText: { padding: SIZES.spacing_base, paddingBottom: SIZES.spacing_lg },
  heroAgency: { alignSelf: 'flex-start', marginBottom: SIZES.spacing_sm, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.92)', fontSize: SIZES.xs, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  heroTitle: { fontSize: 28, lineHeight: 33, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  heroFacts: { marginTop: 6, fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: 'rgba(255,255,255,0.92)', includeFontPadding: false },
  body: { paddingHorizontal: SIZES.spacing_base, paddingTop: SIZES.spacing_base },
  route: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.spacing_sm },
  routeChip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, paddingLeft: 5, paddingRight: 12, borderRadius: 999, backgroundColor: COLORS.white, maxWidth: '100%' },
  routeN: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.accent },
  routeNText: { fontSize: 11, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  routeName: { flexShrink: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
  description: { marginTop: SIZES.spacing_base, fontSize: SIZES.sm, lineHeight: 21, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary },
  card: { marginTop: SIZES.spacing_md, padding: SIZES.spacing_base, borderRadius: SIZES.radius_lg, backgroundColor: COLORS.white },
  agencyRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md },
  agencyLogo: { width: 48, height: 48, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primary },
  // A logo sits inside a clear rounded square (pale, thin border), whatever its shape.
  agencyLogoFramed: { backgroundColor: '#F6F8F9', borderWidth: 1, borderColor: '#E3E9ED' },
  agencyLogoImage: { position: 'absolute', top: 5, left: 5, right: 5, bottom: 5 },
  agencyInitials: { fontSize: SIZES.base, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  kicker: { fontSize: 10, letterSpacing: 0.6, fontFamily: 'Poppins_700Bold', color: COLORS.textMuted, includeFontPadding: false },
  agencyName: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  agencyCity: { fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.spacing_sm, marginTop: SIZES.spacing_md },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: '#EEF2F4' },
  chipWa: { backgroundColor: '#1FA855' },
  chipText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  chipTextWa: { color: COLORS.white },
  updates: { backgroundColor: '#FDEFEA' },
  updatesTitle: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  updatesText: { marginTop: 4, fontSize: SIZES.sm, lineHeight: 20, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  button: { height: 46, marginTop: SIZES.spacing_md, paddingHorizontal: SIZES.spacing_lg, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.accent },
  buttonBusy: { opacity: 0.8 },
  buttonText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  section: { marginTop: SIZES.spacing_xl, fontSize: SIZES.lg, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  stayName: { marginTop: 2, fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  stayDates: { marginTop: 2, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  dayN: { fontSize: 11, letterSpacing: 0.8, fontFamily: 'Poppins_700Bold', color: COLORS.accentDeep, includeFontPadding: false },
  dayTitle: { marginTop: 2, marginBottom: SIZES.spacing_md, fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  item: { flexDirection: 'row', gap: SIZES.spacing_sm, minHeight: 52 },
  itemTime: { width: 66, textAlign: 'right', fontSize: 12, lineHeight: 17, fontFamily: 'Poppins_600SemiBold', color: COLORS.textSecondary, includeFontPadding: false },
  itemRail: { width: 14, alignItems: 'center' },
  itemDot: { width: 14, height: 14, marginTop: 2, borderRadius: 7, borderWidth: 3, backgroundColor: COLORS.white },
  itemLine: { flex: 1, width: 2, marginVertical: 2, backgroundColor: '#E3E9ED' },
  itemCat: { fontSize: 10, letterSpacing: 0.5, fontFamily: 'Poppins_700Bold', includeFontPadding: false },
  itemTitle: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  itemNotes: { marginTop: 2, marginBottom: SIZES.spacing_md, fontSize: SIZES.sm, lineHeight: 19, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary },
  free: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textMuted, includeFontPadding: false },
});
