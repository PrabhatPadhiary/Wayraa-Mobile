import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  StatusBar,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ScreenHeader, GridSkeleton, BookableActivities, useActivityOffers } from '../components';
import GoogleMapsLogo from '../components/GoogleMapsLogo';
import PlaceGridCard from '../components/PlaceGridCard';
import { getNearbyPlaces, getCurrentLocation, findCityOf } from '../services';
import { cachedFetch, peekCache, CacheKeys } from '../services/cache';
import { showAlert } from '../components/AppDialog';
import { distanceKm } from '../utils/itinerary';
import RefreshSpinner from '../components/RefreshSpinner';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';

// Tourist spots across the city.
const TYPE = 'tourist_attraction';
const RADIUS = 30000; // metres
const FIRST = 10; // shown at first, the rest on "Show more": each photo is a paid Google request

function distanceLabel(km) {
  if (km == null) return null;
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m away`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km away`;
}

/** Nearest first, each with its distance from you. */
function withDistance(places, from) {
  const origin = from ? { latitude: from.lat, longitude: from.lng } : null;
  return places
    .map((p) => ({
      ...p,
      km: origin ? distanceKm(origin, { latitude: p.lat, longitude: p.lng }) : null,
    }))
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
}

/**
 * The first places and the ones behind "Show more" (only those with a photo),
 * each nearest first, so showing more never moves the ones already there.
 */
function inOrder(list, from) {
  return [
    ...withDistance(list.slice(0, FIRST), from),
    ...withDistance(list.slice(FIRST).filter((p) => p.photoUrl), from),
  ];
}

/** The list already loaded around here since the app was opened, if any. */
function loadedList(here) {
  const list = here && peekCache(CacheKeys.nearby(TYPE, here.lat, here.lng));
  return list?.length ? inOrder(list, here) : null;
}

/**
 * "Near you" → See all: tours to book in the area (Viator; hidden when there
 * are none), then the tourist spots around you: ten, ten more on "Show more
 * places", then a way on to the city's own page.
 *
 * The list is kept in memory while the app is open, so coming back here shows
 * the same places without a new search. Pulling down, or being in another
 * area, loads a new one.
 *
 * Route params (all optional — the screen finds your location itself):
 *  - coords ({ lat, lng }) where Home looked them up
 *  - label (city name for the subtitle)
 *  - places (Home's "Near you" list, shown at once)
 */
export default function NearbyPlacesScreen({ navigation, route }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  // The bottom bar slides away while scrolling down, back on scroll up.
  const onBarScroll = useHideTabBarOnScroll();
  const { coords: startCoords = null, label = null, places: startPlaces = [] } = route?.params || {};

  const [coords, setCoords] = useState(startCoords);
  const [places, setPlaces] = useState(() => loadedList(startCoords) || inOrder(startPlaces, startCoords));
  const [showAll, setShowAll] = useState(false);
  const [openingCity, setOpeningCity] = useState(false);
  const [loading, setLoading] = useState(true); // until the full list is in (Home's few may show meanwhile)
  const [refreshing, setRefreshing] = useState(false);
  const [locationOff, setLocationOff] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(0);

  const load = useCallback(async ({ force = false } = {}) => {
    let here = coords;
    if (!here) {
      const loc = await getCurrentLocation();
      if (!loc?.granted) {
        setLocationOff(true);
        return;
      }
      here = { lat: loc.lat, lng: loc.lng };
      setLocationOff(false);
      setCoords(here);
    }
    const list = await cachedFetch(
      CacheKeys.nearby(TYPE, here.lat, here.lng),
      () => getNearbyPlaces(here.lat, here.lng, RADIUS, { type: TYPE, limit: FIRST, all: true }),
      // An empty list can be a failed request: not kept, so it's tried again.
      { maxAge: force ? 0 : Infinity, keepIf: (found) => found.length > 0 },
    );
    if (!list.length) return; // keep what's on screen
    setPlaces(inOrder(list, here));
  }, [coords]);

  useEffect(() => {
    let active = true;
    load().finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await load({ force: true });
    } finally {
      setRefreshing(false);
    }
  };

  // Tours to book around here, above the places. Same source as Home's row, so
  // they're usually loaded already.
  const toursSource = coords
    ? { kind: 'destination', name: label || '', lat: coords.lat, lng: coords.lng }
    : null;
  const { result: tours, loading: toursLoading } = useActivityOffers(toursSource);
  const hasTours = toursLoading || tours?.items?.length > 0;
  const listHeader = hasTours || places.length > 0 ? (
    <View>
      {hasTours && (
      <BookableActivities
        variant="plain"
        inset={SIZES.spacing_base}
        style={styles.tours}
        source={toursSource}
        title={(r) => {
          const area = r.areaName || label;
          return area ? `Things to book in ${area}` : 'Things to book near you';
        }}
      />
      )}
      <View style={styles.titleRow}>
        <Text style={styles.sectionTitle}>Top places to visit</Text>
        <GoogleMapsLogo style={styles.logo} />
      </View>
    </View>
  ) : null;

  // The city's own page (more things to do, food and stays). Its place id is
  // only looked up on the tap.
  const openCity = async () => {
    if (openingCity) return;
    setOpeningCity(true);
    const city = await findCityOf({ query: label, lat: coords?.lat, lng: coords?.lng }).catch(() => null);
    setOpeningCity(false);
    if (!city) {
      showAlert(`Couldn't open ${label}`, 'Please try again.');
      return;
    }
    navigation.navigate('DestinationDetail', { placeId: city.placeId, name: city.name, secondary: city.secondary || '' });
  };

  const shown = showAll ? places : places.slice(0, FIRST);
  const renderFooter = () => {
    if (loading || places.length === 0) return null;
    if (shown.length < places.length) {
      return (
        <TouchableOpacity style={styles.showMore} onPress={() => setShowAll(true)} activeOpacity={0.85} accessibilityRole="button">
          <Text style={styles.showMoreText}>Show more places</Text>
          <Ionicons name="chevron-down" size={18} color={COLORS.accentText} />
        </TouchableOpacity>
      );
    }
    if (!label) return null;
    return (
      <TouchableOpacity
        style={styles.cityCard}
        onPress={openCity}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`Looking for more? Explore ${label}`}
        accessibilityState={{ busy: openingCity }}
      >
        <View style={styles.cityText}>
          <Text style={styles.cityTitle} numberOfLines={1}>{`Explore ${label}`}</Text>
          <Text style={styles.citySub}>Looking for more? See things to do, food and stays.</Text>
        </View>
        {openingCity
          ? <ActivityIndicator color={COLORS.accentText} />
          : <Ionicons name="arrow-forward" size={20} color={COLORS.accentText} />}
      </TouchableOpacity>
    );
  };

  const openPlace = (p) => navigation.navigate('PlaceDetail', {
    placeId: p.placeId,
    name: p.name,
    vicinity: p.vicinity,
    photoUrl: p.photoUrl,
    rating: p.rating,
  });

  const renderCard = ({ item }) => (
    <PlaceGridCard
      style={styles.cardCell}
      name={item.name}
      photoUrl={item.photoUrl}
      rating={item.rating}
      reviews={item.userRatingsTotal}
      distance={distanceLabel(item.km)}
      subtitle={item.vicinity}
      accessibilityLabel={`${item.name}${item.km != null ? `, ${distanceLabel(item.km)}` : ''}`}
      onPress={() => openPlace(item)}
    />
  );

  const renderEmpty = () => {
    if (loading) return <GridSkeleton label="Loading places" />;
    if (locationOff) {
      return (
        <View style={styles.state}>
          <Ionicons name="location-outline" size={44} color={COLORS.textMuted} />
          <Text style={styles.stateTitle}>Location is off</Text>
          <Text style={styles.stateText}>Turn on location to see places near you.</Text>
        </View>
      );
    }
    return (
      <View style={styles.state}>
        <Ionicons name="camera-outline" size={44} color={COLORS.textMuted} />
        <Text style={styles.stateTitle}>Nothing found nearby</Text>
        <Text style={styles.stateText}>Pull down to try again.</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <StatusBar barStyle={statusBar} />

      {/* Only the rows on screen are drawn, so only their photos load (each is
          a paid Google request). A row here is two cards. */}
      <FlatList
        initialNumToRender={2}
        maxToRenderPerBatch={1}
        windowSize={1.2}
        onScroll={onBarScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
        data={shown}
        keyExtractor={(item) => item.placeId}
        renderItem={renderCard}
        numColumns={2}
        columnWrapperStyle={shown.length > 0 ? styles.column : undefined}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={renderFooter()}
        contentContainerStyle={[styles.list, { paddingTop: headerHeight + SIZES.spacing_base }]}
        showsVerticalScrollIndicator={false}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.accent}
            progressViewOffset={headerHeight}
          />
        )}
      />

      {/* iPhone: the refresh spinner, below the header (see RefreshSpinner). */}
      <RefreshSpinner refreshing={refreshing} top={headerHeight} />
      <ScreenHeader
        title="Near you"
        subtitle={label ? `Around ${label}` : 'Places around you'}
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
    </SafeAreaView>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm,
  },
  list: {
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: 120, // clear the floating tab bar
    flexGrow: 1,
  },
  column: {
    gap: SIZES.spacing_base,
  },
  // Two-column grid cell (the card itself is PlaceGridCard).
  cardCell: {
    maxWidth: '48.5%',
  },
  showMore: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    minHeight: 50,
    marginTop: SIZES.spacing_sm,
    borderRadius: SIZES.radius_xl,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
    backgroundColor: COLORS.surface,
  },
  showMoreText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  cityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_sm,
    padding: SIZES.spacing_base,
    borderRadius: SIZES.radius_xl,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
    backgroundColor: COLORS.surface,
  },
  cityText: {
    flex: 1,
  },
  cityTitle: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  citySub: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Runs edge to edge: the list's own side padding is undone here.
  tours: {
    marginHorizontal: -SIZES.spacing_base,
    marginBottom: SIZES.spacing_lg,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SIZES.spacing_md,
  },
  logo: {
    marginRight: 0,
  },
  sectionTitle: {
    flexShrink: 1,
    fontSize: SIZES.lg + 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  state: {
    alignItems: 'center',
    paddingTop: SIZES.spacing_xxl,
    paddingHorizontal: SIZES.spacing_xl,
    gap: SIZES.spacing_sm,
  },
  stateTitle: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  stateText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
}));
