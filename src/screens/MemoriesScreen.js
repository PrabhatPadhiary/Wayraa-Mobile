import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, SectionList, ScrollView, Platform, StatusBar, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import MapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ScreenHeader } from '../components';
import { LazyPhoto, LazyPhotoArea } from '../components/LazyPhotos';
import { tripPhase } from '../components/TripBoardingPass';
import MemoryReplay from '../components/MemoryReplay';
import { MUTED_STYLE_DARK } from '../components/DayMap';
import { showAlert } from '../components/AppDialog';
import { getMyTrips, peekMyTrips, onMyTripsChanged, getStoredUser, useAgencyMode, tripsForSide } from '../services';
import { tripRole } from '../utils/tripActions';
import { tripDates, tripYear, useTripStories, memoryOf, replayOf, memoryLine } from '../utils/memories';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';

/**
 * Memories: every finished trip, opened from My Trips ("See all", "+N more
 * trips"). A map of everywhere you've been, then the trips by year (newest
 * first), two photo cards a row. Year chips under the title jump to a year.
 * Tap a card for its replay (MemoryReplay), hold it for a short menu.
 *
 * Params: `segment` ('all' | 'mine' | 'joined'), the My Trips filter it was
 * opened from, so the count matches what you tapped.
 */

const GAP = 12;
// Dots on the map, at most (one per place, the newest trips' first).
const MAX_DOTS = 80;

/** Where you've been: every finished trip's stops, as dots on a still map. */
function PlacesMap({ trips, height }) {
  const styles = useStyles();
  const { isDark } = useTheme();
  const [width, setWidth] = useState(0);
  const dots = useMemo(() => {
    const seen = new Set();
    const out = [];
    trips.forEach((t) => (Array.isArray(t.stops) ? t.stops : []).forEach((st) => {
      if (!Number.isFinite(st?.latitude) || !Number.isFinite(st?.longitude)) return;
      // One dot per place (about a kilometre apart).
      const key = `${st.latitude.toFixed(2)},${st.longitude.toFixed(2)}`;
      if (seen.has(key) || out.length >= MAX_DOTS) return;
      seen.add(key);
      out.push({ key, latitude: st.latitude, longitude: st.longitude });
    }));
    return out;
  }, [trips]);
  const region = useMemo(() => {
    if (!dots.length) return null;
    const lats = dots.map((d) => d.latitude);
    const lngs = dots.map((d) => d.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    return {
      latitude: (minLat + maxLat) / 2,
      longitude: (minLng + maxLng) / 2,
      latitudeDelta: Math.max((maxLat - minLat) * 1.6, 0.4),
      longitudeDelta: Math.max((maxLng - minLng) * 1.6, 0.4),
    };
  }, [dots]);
  // Dots are drawn once, then left alone (see MemoryReplay's Pin).
  const [track, setTrack] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setTrack(false), 800);
    return () => clearTimeout(t);
  }, [dots.length]);
  if (!region) return null;
  return (
    <View
      style={[styles.map, { height }]}
      onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      accessible
      accessibilityLabel={`Map of ${dots.length} ${dots.length === 1 ? 'place' : 'places'} you've been`}
    >
      {width > 0 && (
        <MapView
          provider={PROVIDER_DEFAULT}
          style={{ width, height }}
          initialRegion={region}
          pointerEvents="none"
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          showsPointsOfInterest={false}
          showsCompass={false}
          userInterfaceStyle={isDark ? 'dark' : 'light'}
          customMapStyle={Platform.OS === 'android' && isDark ? MUTED_STYLE_DARK : undefined}
        >
          {dots.map((d) => (
            <Marker key={d.key} coordinate={d} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={track}>
              <View style={styles.dot} />
            </Marker>
          ))}
        </MapView>
      )}
      <View style={styles.mapBadge} pointerEvents="none">
        <Ionicons name="location" size={13} color="#FFFFFF" />
        <Text style={styles.mapBadgeText}>{dots.length} {dots.length === 1 ? 'place' : 'places'}</Text>
      </View>
    </View>
  );
}

/** A finished trip: its photo, a dark fade, the name and dates, how many photos. */
function MemoryCard({ memory, width, onOpen, onMenu }) {
  const styles = useStyles();
  const { trip } = memory;
  return (
    <Pressable
      onPress={onOpen}
      onLongPress={onMenu}
      delayLongPress={350}
      style={({ pressed }) => [styles.card, { width, height: Math.round(width * 1.3) }, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${trip.name}, ${tripDates(trip)}. Replay the trip`}
      accessibilityHint="Hold for more"
    >
      {memory.photo ? <LazyPhoto uri={memory.photo} style={[styles.fill, styles.photoBack]} /> : <View style={[styles.fill, styles.photoBack]} />}
      <LinearGradient colors={['rgba(10,14,12,0)', 'rgba(10,14,12,0.9)']} style={styles.cardFade} pointerEvents="none" />
      <View style={styles.badge}>
        <Ionicons name={memory.count ? 'images' : 'image-outline'} size={12} color="#FFFFFF" />
        <Text style={styles.badgeText}>
          {memory.count ? `${memory.count} ${memory.count === 1 ? 'photo' : 'photos'}` : 'No photos yet'}
        </Text>
      </View>
      <View style={styles.cardWords}>
        <Text style={styles.cardName} numberOfLines={2}>{trip.name}</Text>
        {!!tripDates(trip) && <Text style={styles.cardDates} numberOfLines={1}>{tripDates(trip)}</Text>}
      </View>
    </Pressable>
  );
}

export default function MemoriesScreen({ navigation, route }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const { width } = useWindowDimensions();
  const onBarScroll = useHideTabBarOnScroll();
  const segment = route?.params?.segment || 'all';
  const agencyMode = useAgencyMode();
  const [allTrips, setAllTrips] = useState(() => peekMyTrips() || []);
  const [myUserId, setMyUserId] = useState(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [replay, setReplay] = useState(null);
  const [year, setYear] = useState(null);
  const list = useRef(null);
  const area = useRef(null);
  const stories = useTripStories();

  useEffect(() => {
    getStoredUser().then((u) => setMyUserId(u?.id || null)).catch(() => {});
    if (!peekMyTrips()) getMyTrips().then(setAllTrips).catch(() => {});
    const stop = onMyTripsChanged(() => {
      const cached = peekMyTrips();
      if (Array.isArray(cached)) setAllTrips(cached);
    });
    return () => { stop(); };
  }, []);

  // Finished trips on this side (personal / agency) and in the filter you
  // came from, newest first.
  const trips = useMemo(() => tripsForSide(allTrips, agencyMode)
    .filter((t) => tripPhase(t) === 'past')
    .filter((t) => {
      if (segment === 'all') return true;
      const mine = tripRole(t, myUserId) === 'owner';
      return segment === 'mine' ? mine : !mine;
    })
    .sort((a, b) => new Date(b.startDate || 0) - new Date(a.startDate || 0)), [allTrips, agencyMode, segment, myUserId]);

  const memories = useMemo(() => trips.map((trip) => memoryOf({ trip }, stories)), [trips, stories]);

  // By year, newest first; rows of two.
  const sections = useMemo(() => {
    const byYear = new Map();
    memories.forEach((m) => {
      const y = tripYear(m.trip) ?? 'Undated';
      if (!byYear.has(y)) byYear.set(y, []);
      byYear.get(y).push(m);
    });
    return [...byYear.entries()].map(([y, items]) => {
      const rows = [];
      for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
      return { key: String(y), year: y, count: items.length, data: rows };
    });
  }, [memories]);
  const years = sections.map((s) => s.key);
  const activeYear = year && years.includes(year) ? year : years[0];

  const cardW = Math.floor((width - SIZES.spacing_base * 2 - GAP) / 2);
  const open = (m) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setReplay(replayOf(m));
  };
  const openTrip = (trip) => navigation.navigate('TripDetail', { tripId: trip.id, tripName: trip.name });
  const addPhotos = (trip) => navigation.navigate('WriteJournal', { tripId: trip.id });
  const readStory = (story) => navigation.navigate('JournalDetail', { journalId: story.id, title: story.title });
  const menu = (m) => {
    Haptics.selectionAsync().catch(() => {});
    showAlert(m.trip.name, undefined, [
      { text: 'Open trip', icon: 'map-outline', onPress: () => openTrip(m.trip) },
      m.story
        ? { text: 'Read story', icon: 'book-outline', onPress: () => readStory(m.story) }
        : { text: 'Add photos', icon: 'camera-outline', onPress: () => addPhotos(m.trip) },
      { text: 'Cancel', style: 'cancel' },
    ], { sheet: true });
  };
  const goToYear = (key) => {
    const i = sections.findIndex((s) => s.key === key);
    if (i < 0) return;
    Haptics.selectionAsync().catch(() => {});
    setYear(key);
    list.current?.scrollToLocation({ sectionIndex: i, itemIndex: 0, viewOffset: headerHeight + 44, animated: true });
    setTimeout(() => area.current?.check(), 500);
  };

  const mapH = Math.round(Math.min(220, width * 0.5));

  return (
    <View style={styles.screen}>
      <StatusBar barStyle={statusBar} />
      <ScreenHeader
        title="Memories"
        subtitle={memoryLine(trips) || 'Where you\'ve been'}
        onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
        left={(
          <Pressable
            style={styles.back}
            onPress={() => navigation.goBack()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={24} color={COLORS.textPrimary} />
          </Pressable>
        )}
      >
        {years.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.years}>
            {years.map((y) => {
              const on = y === activeYear;
              return (
                <Pressable
                  key={y}
                  onPress={() => goToYear(y)}
                  hitSlop={6}
                  style={[styles.year, on && styles.yearOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Trips from ${y}`}
                >
                  <Text style={[styles.yearText, on && styles.yearTextOn]}>{y}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </ScreenHeader>

      <LazyPhotoArea ref={area} style={styles.flex}>
        <SectionList
          ref={list}
          sections={sections}
          // Also asked about year headings (while tracking which year is on
          // screen), which aren't rows of trips.
          keyExtractor={(row, i) => (Array.isArray(row) && row[0]?.trip ? String(row[0].trip.id) : `row-${i}`)}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={[styles.content, { paddingTop: headerHeight + SIZES.spacing_md }]}
          showsVerticalScrollIndicator={false}
          onScroll={(e) => {
            onBarScroll(e);
            area.current?.check();
          }}
          {...onBarScroll.drag}
          scrollEventThrottle={16}
          onViewableItemsChanged={({ viewableItems }) => {
            const first = viewableItems.find((v) => v.section);
            if (first) setYear(first.section.key);
          }}
          viewabilityConfig={{ itemVisiblePercentThreshold: 40 }}
          onScrollToIndexFailed={() => {}}
          ListHeaderComponent={<PlacesMap trips={trips} height={mapH} />}
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHead} accessibilityRole="header">
              <Text style={styles.sectionYear}>{section.year}</Text>
              <Text style={styles.sectionCount}>{section.count} {section.count === 1 ? 'trip' : 'trips'}</Text>
            </View>
          )}
          renderItem={({ item: row }) => (
            <View style={styles.row}>
              {row.map((m) => (
                <MemoryCard key={String(m.trip.id)} memory={m} width={cardW} onOpen={() => open(m)} onMenu={() => menu(m)} />
              ))}
            </View>
          )}
          ListEmptyComponent={(
            <View style={styles.empty}>
              <Ionicons name="images-outline" size={40} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>Finished trips show up here.</Text>
            </View>
          )}
        />
      </LazyPhotoArea>

      <MemoryReplay
        memory={replay}
        onClose={() => setReplay(null)}
        onOpenTrip={openTrip}
        onAddPhotos={addPhotos}
        onReadStory={readStory}
      />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm,
  },
  flex: {
    flex: 1,
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  back: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  years: {
    gap: 6,
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: SIZES.spacing_sm,
  },
  year: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(20,32,44,0.05)',
  },
  yearOn: {
    backgroundColor: COLORS.primaryFill,
  },
  yearText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  yearTextOn: {
    color: COLORS.white,
  },
  content: {
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: 140,
  },
  map: {
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: COLORS.sand,
    marginBottom: 8,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  mapBadge: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(10,14,12,0.6)',
  },
  mapBadgeText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 12,
    color: '#FFFFFF',
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingTop: 20,
    paddingBottom: 12,
    paddingHorizontal: 4,
  },
  sectionYear: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 22,
    lineHeight: 30,
    color: COLORS.textPrimary,
  },
  sectionCount: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  row: {
    flexDirection: 'row',
    gap: GAP,
    marginBottom: GAP,
  },
  card: {
    borderRadius: 22,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  pressed: {
    opacity: 0.9,
  },
  photoBack: {
    backgroundColor: isDark ? '#1B222D' : COLORS.sand,
  },
  cardFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '55%',
  },
  badge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(10,14,12,0.55)',
  },
  badgeText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 11,
    color: '#FFFFFF',
  },
  cardWords: {
    padding: 14,
  },
  cardName: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 16,
    lineHeight: 21,
    color: '#F2EFEA',
  },
  cardDates: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    lineHeight: 18,
    color: '#E4E0D8',
    marginTop: 2,
  },
  empty: {
    alignItems: 'center',
    gap: 10,
    paddingTop: 60,
  },
  emptyText: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 14,
    color: COLORS.textSecondary,
  },
}));
