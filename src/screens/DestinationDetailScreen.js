import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  FlatList,
  ScrollView,
  Animated,
  Easing,
  Dimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import PlaceGridCard, { CardCornerButton } from '../components/PlaceGridCard';
import { FilterChips, GridSkeleton } from '../components';
import BookableActivities from '../components/BookableActivities';
import FilterSheet from '../components/FilterSheet';
import PickToggle from '../components/PickToggle';
import StopMenu from '../components/StopMenu';
import { useBottomBar } from '../context/BottomBarContext';
import {
  getPlaceDetails,
  getPlacesByCategory,
  getPlacesByFilter,
  getFavourites,
  addFavourite,
  removeFavourite,
  placeCoords,
  AuthRequiredError,
  peekFavourites,
} from '../services';
import GoogleMapsLogo from '../components/GoogleMapsLogo';
import { LazyPhotoArea } from '../components/LazyPhotos';
import { buildTripPlaceDto, toTripCategory } from '../utils/tripPlaces';
import useTripPicks, { pickCtaLabel } from '../hooks/useTripPicks';
import { showAlert } from '../components/AppDialog';
import { TripIdeaBanner } from '../components/TripIdeas';
import { getReadyMadeTrips } from '../services/agencyService';
import { ideasFor } from '../utils/tripSeason';
import { cityCentre } from '../utils/address';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';


/**
 * Category tabs. `apiCategory` maps the UI label to the backend category
 * expected by /Destinations/places (restaurants | stays | activities).
 */
// Bookable tours come after this many places (two rows of the grid).
const OFFERS_AFTER = 4;

const CATEGORIES = [
  { key: 'stays', label: 'Stays', icon: 'bed-outline', apiCategory: 'stays' },
  { key: 'food', label: 'Food', icon: 'restaurant-outline', apiCategory: 'restaurants' },
  { key: 'activities', label: 'Activities', icon: 'walk-outline', apiCategory: 'activities' },
];

// Filter chips per category — mirrors the website exactly.
// 'All' restores the cached base result with no extra API call.
const CATEGORY_FILTERS = {
  stays:      ['All', 'Hotels', 'Resorts', 'Boutique', 'Hostels', 'Villas'],
  food:       ['All', 'Fine Dining', 'Cafes', 'Street Food', 'Bars', 'Rooftop'],
  activities: ['All', 'Temples', 'Museums', 'Beaches', 'Adventure', 'Nightlife'],
};

// Icons for the filter sheet's option cards (Ionicons).
const FILTER_ICONS = {
  Hotels: 'business-outline', Resorts: 'umbrella-outline', Boutique: 'diamond-outline',
  Hostels: 'bed-outline', Villas: 'home-outline',
  'Fine Dining': 'wine-outline', Cafes: 'cafe-outline', 'Street Food': 'fast-food-outline',
  Bars: 'beer-outline', Rooftop: 'partly-sunny-outline',
  Temples: 'flower-outline', Museums: 'library-outline', Beaches: 'water-outline',
  Adventure: 'trail-sign-outline', Nightlife: 'moon-outline',
};

/**
 * DestinationDetailScreen - shows a searched place with its Stays / Food /
 * Activities, and a (stubbed) Create trip CTA.
 *
 * Route params: { placeId, name, secondary, pickForTrip }
 *
 * `pickForTrip` ({ tripId, destinationId, tripName }) turns this into a place
 * picker for that trip: each card gets an add/remove toggle instead of a heart,
 * and the bottom button becomes "Done".
 */
// No stops to switch between (one-stop trips, or not picking).
const NO_STOPS = [];

export default function DestinationDetailScreen({ navigation, route }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  // The bottom bar slides away while scrolling down, back on scroll up.
  const { placeId, name, secondary, pickForTrip } = route.params || {};
  const insets = useSafeAreaInsets();

  // Header panel top offset clears the Dynamic Island / status bar. The panel's
  // full height is measured (onLayout) so the list can start below it.
  const heroTop = insets.top + SIZES.spacing_sm;
  const [headerHeight, setHeaderHeight] = useState(0);
  // A little breathing room between the header's bottom edge and the first cards.
  const contentTop = headerHeight + SIZES.spacing_base;

  // Cards' photos load as they come on screen.
  const photoArea = useRef(null);
  const checkPhotos = () => photoArea.current?.check();

  const [details, setDetails] = useState(null);
  // Opens on the tab asked for (e.g. Activities when adding activities to a
  // trip), else Stays.
  const [activeCategory, setActiveCategory] = useState(() => (
    CATEGORIES.some((c) => c.key === route.params?.startCategory) ? route.params.startCategory : 'stays'
  ));
  // Results + load state cached per category so switching tabs is instant on revisit.
  const [resultsByCategory, setResultsByCategory] = useState({});
  const [loadingCategory, setLoadingCategory] = useState({});
  const [errorCategory, setErrorCategory] = useState({});
  // Active filter chip per category — 'All' means show base category results.
  const [activeChips, setActiveChips] = useState({ stays: 'All', food: 'All', activities: 'All' });
  // Filtered results (chip !== 'All') — stored separately so base cache isn't overwritten.
  const [filteredResults, setFilteredResults] = useState(null);
  const [loadingFilter, setLoadingFilter] = useState(false);

  const activeChip = activeChips[activeCategory] || 'All';
  const activeResults = activeChip === 'All'
    ? (resultsByCategory[activeCategory] || [])
    : (filteredResults || []);
  const isLoading = activeChip === 'All'
    ? (!!loadingCategory[activeCategory] && !resultsByCategory[activeCategory])
    : loadingFilter;
  const hasError = !!errorCategory[activeCategory];

  // ── "See all" and "Search in <destination>" (not while picking for a trip) ──
  const destinationName = name || details?.name || 'this place';

  // Wayraa's trip ideas that go here (a stop is this place, or has its name).
  const [tripIdeas, setTripIdeas] = useState([]);
  useEffect(() => {
    if (pickForTrip) return undefined;
    let cancelled = false;
    getReadyMadeTrips()
      .then((all) => { if (!cancelled) setTripIdeas(ideasFor(all, { placeId, name })); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [placeId, name, pickForTrip]);
  // Activities tab: bookable tours (Viator) above the places; Food tab: food
  // tours, cooking classes and tastings. Not while picking places for a trip
  // (that's about adding, not booking).
  const destCoords = placeCoords(details);
  const offersTheme = activeCategory === 'activities' ? 'all' : activeCategory === 'food' ? 'food' : null;
  // Trip ideas that go here: one slim line above the places, on every tab.
  const ideasHeader = tripIdeas.length ? (
    <TripIdeaBanner
      trips={tripIdeas}
      placeName={destinationName.split(',')[0]}
      navigation={navigation}
      style={styles.ideaBanner}
    />
  ) : null;
  // Bookable tours (Viator) sit among the places, after the first few, not above them.
  const offersRow = offersTheme && !pickForTrip && destCoords ? (
    <BookableActivities
      key={offersTheme}
      variant="plain"
      inset={SIZES.spacing_base}
      style={styles.activitiesOffers}
      source={{
        kind: 'destination',
        name: name || details?.name,
        lat: destCoords.lat,
        lng: destCoords.lng,
        theme: offersTheme === 'food' ? 'food' : undefined,
      }}
      title={(r) => (offersTheme === 'food'
        ? `Food tours & cooking classes in ${r.areaName || destinationName}`
        : `Top things to book in ${r.areaName || destinationName}`)}
    />
  ) : null;
  // Where the tours go: after the first OFFERS_AFTER places (two rows); with
  // fewer, under the list.
  const offersInline = !!offersRow && activeResults.length >= OFFERS_AFTER;
  const listData = offersInline
    ? [
      ...activeResults.slice(0, OFFERS_AFTER),
      { kind: 'offers', placeId: 'row-offers' },
      // Its row's second column, left empty: the tours span the row.
      { kind: 'spacer', placeId: 'row-offers-spacer' },
      ...activeResults.slice(OFFERS_AFTER),
    ]
    : activeResults;
  const categoryMeta = CATEGORIES.find((c) => c.key === activeCategory) || CATEGORIES[0];
  const openSearch = () => navigation.navigate('DestinationPlaces', {
    placeId,
    destinationName,
    mode: 'search',
    // For live suggestions limited to this destination.
    coords: placeCoords(details),
    // While adding to a trip, search adds to the same stop (with its ticks).
    pickForTrip: pickForTrip
      ? { ...pickForTrip, saved: Array.from(pickedMap.entries()) }
      : undefined,
    createTrip: pickForTrip ? undefined : createTripParams(),
    city: cityParam(),
  });
  const openSeeAll = () => navigation.navigate('DestinationPlaces', {
    createTrip: pickForTrip ? undefined : createTripParams(),
    city: cityParam(),
    // While adding to a trip, See all adds to the same stop (with its ticks
    // and the "Done · N added" button).
    pickForTrip: pickForTrip
      ? { ...pickForTrip, saved: Array.from(pickedMap.entries()) }
      : undefined,
    placeId,
    destinationName,
    mode: 'browse',
    categoryKey: activeCategory,
    apiCategory: categoryMeta.apiCategory,
    categoryLabel: activeChip === 'All' ? categoryMeta.label : activeChip,
    filters: CATEGORY_FILTERS[activeCategory] || ['All'],
    filter: activeChip,
  });

  // ── Header collapses on scroll ──
  // Scrolling down folds the subtitle and the search bar away and shrinks the
  // title; a 🔍 icon in the title row keeps search one tap away. Near the top
  // it opens again. (Thresholds differ so it doesn't flicker at the edge.)
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  // Filters bottom sheet (replaces the row of filter chips).
  const [filtersOpen, setFiltersOpen] = useState(false);
  const collapseAnim = useRef(new Animated.Value(0)).current; // 0 open, 1 collapsed
  useEffect(() => {
    Animated.timing(collapseAnim, {
      toValue: headerCollapsed ? 1 : 0,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false, // animating heights and font size
    }).start();
  }, [headerCollapsed, collapseAnim]);
  const onListScroll = (e) => {
    const y = e.nativeEvent.contentOffset.y;
    if (y > 40 && !headerCollapsed) setHeaderCollapsed(true);
    else if (y < 15 && headerCollapsed) setHeaderCollapsed(false);
  };
  // Filters button (opens the sheet). Orange tint + dot while a filter is on.
  const renderFiltersButton = (size = 44) => (
    <TouchableOpacity
      style={[
        styles.filtersButton,
        { width: size, height: size, borderRadius: size / 2 },
        activeChip !== 'All' && styles.filtersButtonOn,
      ]}
      onPress={() => setFiltersOpen(true)}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={activeChip === 'All' ? 'Filters' : `Filter: ${activeChip}. Change filters`}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
    >
      <Ionicons name="options-outline" size={18} color={activeChip !== 'All' ? COLORS.accentDeep : COLORS.textPrimary} />
      {activeChip !== 'All' && <View style={styles.filtersDot} />}
    </TouchableOpacity>
  );

  const fold = (max) => ({
    maxHeight: collapseAnim.interpolate({ inputRange: [0, 1], outputRange: [max, 0] }),
    opacity: collapseAnim.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }),
    overflow: 'hidden',
  });

  // Load the header photo/details once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const d = await getPlaceDetails(placeId);
      if (!cancelled) setDetails(d);
    })();
    return () => { cancelled = true; };
  }, [placeId]);

  // Fetch results for a category (cached; refetch on error/empty allowed).
  const loadCategory = useCallback(async (categoryKey) => {
    const cat = CATEGORIES.find((c) => c.key === categoryKey);
    if (!cat || !placeId) return;

    setLoadingCategory((prev) => ({ ...prev, [categoryKey]: true }));
    setErrorCategory((prev) => ({ ...prev, [categoryKey]: false }));
    try {
      const data = await getPlacesByCategory(placeId, cat.apiCategory);
      setResultsByCategory((prev) => ({ ...prev, [categoryKey]: data }));
    } catch (e) {
      setErrorCategory((prev) => ({ ...prev, [categoryKey]: true }));
    } finally {
      setLoadingCategory((prev) => ({ ...prev, [categoryKey]: false }));
    }
  }, [placeId]);

  // Load whenever the active category changes and isn't cached yet.
  useEffect(() => {
    if (!resultsByCategory[activeCategory] && !loadingCategory[activeCategory]) {
      loadCategory(activeCategory);
    }
    // Reset filter chip and results when switching category
    setFilteredResults(null);
  }, [activeCategory, resultsByCategory, loadingCategory, loadCategory]);

  // Handle chip selection — 'All' restores cache, others call /filter endpoint.
  const handleChipSelect = useCallback(async (chip) => {
    setActiveChips((prev) => ({ ...prev, [activeCategory]: chip }));
    if (chip === 'All') {
      setFilteredResults(null);
      return;
    }
    setLoadingFilter(true);
    setFilteredResults(null);
    try {
      const data = await getPlacesByFilter(placeId, chip.toLowerCase());
      setFilteredResults(data);
    } catch (_) {
      setFilteredResults([]);
    } finally {
      setLoadingFilter(false);
    }
  }, [activeCategory, placeId]);

  // Drive the shared persistent tab bar (collapse + CTA) via context.
  const { claimBar, releaseBar } = useBottomBar();
  const barOwner = route?.key;

  // Starting a trip to this place (also passed on to "See all" / search, which
  // keep the same "Create a trip" button in the bottom bar).
  const createTripParams = () => {
    // The backend sends { latitude, longitude }; placeCoords reads either shape.
    const location = placeCoords(details);
    return {
      placeId,
      name: name || details?.name,
      secondary: secondary || details?.formattedAddress,
      photoUrl: details?.photoUrl,
      lat: location?.lat,
      lng: location?.lng,
    };
  };
  // This city's centre, for "2.5 km from Dubai centre" on its places' pages.
  const cityParam = () => {
    const c = placeCoords(details);
    return cityCentre(name || details?.name, c?.lat, c?.lng);
  };
  const handleCreateTrip = useCallback(() => {
    navigation.navigate('CreateTrip', createTripParams());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, placeId, name, secondary, details]);

  // While focused, the shared tab bar stays collapsed (Home circle) with a
  // permanent "Create a trip" button beside it — not only after scrolling.
  // Cleared when leaving. The picking CTA ("Add (N)") is kept in sync by a
  // separate effect below so a count change doesn't reset the bar.
  // Through a ref, so the effect below doesn't re-run when the place's
  // details load (each re-run released the bar, and while picking, nothing
  // claimed it back: the normal tab bar showed until you came back to the page).
  const createTripRef = useRef(handleCreateTrip);
  createTripRef.current = handleCreateTrip;
  useFocusEffect(
    useCallback(() => {
      if (!pickForTrip) {
        claimBar(barOwner, { cta: { label: 'Create a trip', icon: 'add-circle-outline', onPress: () => createTripRef.current() } });
      }
      // Only clears the bar if this page still owns it (not if "See all" or
      // search has already set it up).
      return () => releaseBar(barOwner);
    }, [claimBar, releaseBar, barOwner, pickForTrip])
  );

  // ── Trip picking (only when opened with `pickForTrip`) ─────────────────────
  // placeId -> trip place id, for the places already saved in the target
  // destination. An empty-string id means "saved, id not known yet".
  // Seeded from the trip screen (`pickForTrip.saved`: [placeId, tripPlaceId]
  // pairs) so ticks show instantly; the focus refresh below then syncs with
  // the server in the background.
  const isFocused = useIsFocused();
  const pickTripId = pickForTrip?.tripId;
  const pickDestId = pickForTrip?.destinationId;
  // Ticks are a draft until "Add N places" saves them (and only then is
  // anyone on the trip notified).
  const {
    picked: pickedMap,
    ready: pickedReady,
    toggle: togglePlace,
    refresh: loadPicked,
    addedCount: pickAdded,
    changed: pickChanged,
    saving: pickSaving,
    commit: commitPicks,
    discard: discardPicks,
    pending: pendingPicks,
  } = useTripPicks({ tripId: pickTripId, destId: pickDestId, seed: pickForTrip?.saved });
  // The bar slides away on scroll, except while it holds "Add N places".
  const onBarScroll = useHideTabBarOnScroll(undefined, { pinned: !!pickForTrip && pickChanged });

  useFocusEffect(
    useCallback(() => {
      if (!pickTripId) return undefined;
      // On failure keep what we already know (the seed) rather than clearing the ticks.
      loadPicked().catch(() => {});
      return undefined;
    }, [pickTripId, loadPicked])
  );

  const togglePick = useCallback((item) => {
    const category = toTripCategory(activeCategory);
    togglePlace(item.placeId, () => buildTripPlaceDto(item, category));
  }, [togglePlace, activeCategory]);

  // "Add 3 places" (only additions are counted), "Save changes" or "Done".
  const doneLabel = pickCtaLabel({ addedCount: pickAdded, changed: pickChanged, saving: pickSaving });
  // Save the draft, then back to the trip.
  const confirmPicks = useCallback(async () => {
    if (!pickChanged) { navigation.goBack(); return; }
    try {
      await commitPicks();
      navigation.goBack();
    } catch (e) {
      showAlert("Couldn't save all places", e?.message || 'Please try again.');
    }
  }, [pickChanged, commitPicks, navigation]);
  useEffect(() => {
    if (!pickForTrip || !isFocused) return;
    // While picking, the bar is off screen until something is chosen, then
    // slides up as "Add N places" (a lone Home circle looked odd).
    claimBar(barOwner, {
      cta: pickChanged ? {
        label: doneLabel,
        icon: 'checkmark-circle',
        onPress: pickSaving ? () => {} : confirmPicks,
      } : null,
      away: !pickChanged,
      ctaOnly: true,
    });
  }, [pickForTrip, isFocused, doneLabel, pickChanged, pickSaving, confirmPicks, claimBar, barOwner]);

  // Multi-stop trips: switch which stop the picks go to, from a dropdown
  // under "Adding to …". The page reopens for that stop (unsaved ticks get
  // the usual "Discard?" first).
  const pickStops = pickForTrip?.stops || NO_STOPS;
  const stopSwitchRef = useRef(null);
  const [stopMenu, setStopMenu] = useState(null); // null | the switch's { x, y, w, h }
  const openStopMenu = useCallback(() => {
    stopSwitchRef.current?.measureInWindow((x, y, w, h) => setStopMenu({ x, y, w, h }));
  }, []);
  const closeStopMenu = useCallback(() => setStopMenu(null), []);
  // The menu closes itself after a pick (StopMenu), then clears stopMenu.
  const pickStop = useCallback((st) => {
    if (st.id === pickForTrip?.destinationId) return;
    navigation.replace('DestinationDetail', {
      placeId: st.googlePlaceId,
      name: st.name,
      secondary: '',
      // Keep the type being browsed (Food stays Food).
      startCategory: activeCategory,
      pickForTrip: { ...pickForTrip, destinationId: st.id, saved: st.saved },
    });
  }, [pickForTrip, navigation, activeCategory]);

  // Leaving with ticks that aren't saved: ask before throwing them away.
  // (Reads the draft as it is now: right after saving, this runs before the
  // screen has re-rendered.)
  useEffect(() => {
    if (!pickForTrip) return undefined;
    return navigation.addListener('beforeRemove', (e) => {
      const { changed, saving, added } = pendingPicks();
      if (!changed || saving) return;
      e.preventDefault();
      showAlert(
        added ? `Discard ${added} selected ${added === 1 ? 'place' : 'places'}?` : 'Discard your changes?',
        "They haven't been added to the trip yet.",
        [
          { text: 'Keep picking', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: () => { discardPicks(); navigation.dispatch(e.data.action); } },
        ],
      );
    });
  }, [pickForTrip, navigation, discardPicks, pendingPicks]);


  // Favourites: set of placeIds currently favourited, plus a per-place pending
  // flag so the heart can't be double-tapped mid-request.
  // Hearts start from your favourites as last loaded, then refresh.
  const [favedIds, setFavedIds] = useState(() => new Set((peekFavourites() || []).map((f) => f.placeId)));
  const [favPending, setFavPending] = useState(() => new Set());

  // Load the user's existing favourites so hearts reflect the real state.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        try {
          const favs = await getFavourites();
          if (!cancelled) setFavedIds(new Set(favs.map((f) => f.placeId)));
        } catch (e) {
          // Guest or error — leave hearts empty.
        }
      })();
      return () => { cancelled = true; };
    }, [])
  );

  const toggleFavourite = useCallback(async (item) => {
    const id = item.placeId;
    if (!id || favPending.has(id)) return;

    const isFaved = favedIds.has(id);
    setFavPending((prev) => new Set(prev).add(id));
    // Optimistic update.
    setFavedIds((prev) => {
      const next = new Set(prev);
      if (isFaved) next.delete(id); else next.add(id);
      return next;
    });

    try {
      let ok;
      if (isFaved) {
        ok = await removeFavourite(id);
      } else {
        const res = await addFavourite({
          placeId: id,
          placeName: item.name,
          vicinity: item.vicinity,
          rating: item.rating,
          userRatingsTotal: item.userRatingsTotal,
          photoUrl: item.photoUrl,
          category: activeCategory,
        });
        ok = res.success;
      }
      if (!ok) {
        // Revert on failure.
        setFavedIds((prev) => {
          const next = new Set(prev);
          if (isFaved) next.add(id); else next.delete(id);
          return next;
        });
      }
    } catch (e) {
      // Revert; AuthRequiredError means not signed in.
      setFavedIds((prev) => {
        const next = new Set(prev);
        if (isFaved) next.add(id); else next.delete(id);
        return next;
      });
      if (e instanceof AuthRequiredError && typeof alert !== 'undefined') {
        alert('Sign in to save favourites.');
      }
    } finally {
      setFavPending((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }, [favedIds, favPending, activeCategory]);

  const renderResult = ({ item }) => {
    if (item.kind === 'offers') return <View style={styles.offersInRow}>{offersRow}</View>;
    if (item.kind === 'spacer') return <View style={styles.offersSpacer} />;
    const isFaved = favedIds.has(item.placeId);
    const isPicked = pickedMap.has(item.placeId);
    return (
      <PlaceGridCard
        name={item.name}
        photoUrl={item.photoUrl}
        rating={item.rating}
        reviews={item.userRatingsTotal}
        subtitle={item.vicinity}
        onPress={() => navigation.navigate('PlaceDetail', {
          placeId: item.placeId,
          name: item.name,
          vicinity: item.vicinity,
          photoUrl: item.photoUrl,
          rating: item.rating,
          category: activeCategory,
          pickForTrip,
          city: cityParam(),
        })}
        corner={pickForTrip ? (
          /* Picking for a trip: add / saved toggle */
          <PickToggle
            picked={isPicked}
            pending={!pickedReady}
            onPress={() => togglePick(item)}
            label={isPicked ? `Remove ${item.name} from ${pickForTrip.tripName}` : `Add ${item.name} to ${pickForTrip.tripName}`}
          />
        ) : (
          <CardCornerButton
            icon={isFaved ? 'heart' : 'heart-outline'}
            color={isFaved ? COLORS.accent : COLORS.textPrimary}
            onPress={() => toggleFavourite(item)}
            accessibilityLabel={isFaved ? `Remove ${item.name} from favourites` : `Add ${item.name} to favourites`}
          />
        )}
      />
    );
  };

  const renderListState = () => {
    if (isLoading) {
      return <GridSkeleton label="Loading places" />;
    }
    if (hasError) {
      return (
        <View style={styles.stateContainer}>
          <Ionicons name="cloud-offline-outline" size={44} color={COLORS.textMuted} />
          <Text style={styles.stateTitle}>Couldn't load results</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => loadCategory(activeCategory)}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    const catLabel = CATEGORIES.find((c) => c.key === activeCategory)?.label?.toLowerCase();
    return (
      <View style={styles.stateContainer}>
        <Ionicons name="search-outline" size={44} color={COLORS.textMuted} />
        <Text style={styles.stateTitle}>No {catLabel} found</Text>
        <Text style={styles.stateSubtitle}>Try another category.</Text>
      </View>
    );
  };

  return (
    // No top safe-area padding: the fixed header clears the notch itself
    // (heroTop), and the list is offset by the header's measured height.
    // Padding the top here too pushed the cards down a second time.
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle={statusBar} />

      {/* BACK LAYER: results scroll the full height of the screen. Top padding
          leaves room for the framed hero + pill overlays; as you scroll, cards
          pass up behind the frosted pill bar and the hero's glass frame edges. */}
      <LazyPhotoArea ref={photoArea} style={styles.photoArea}>
      <FlatList
        data={listData}
        extraData={{ pickedMap, favedIds }}
        renderItem={renderResult}
        keyExtractor={(item) => item.placeId}
        numColumns={2}
        columnWrapperStyle={activeResults.length > 0 ? styles.column : undefined}
        contentContainerStyle={
          activeResults.length === 0
            ? [styles.listEmpty, { paddingTop: contentTop }]
            : [styles.listContent, { paddingTop: contentTop }]
        }
        ListEmptyComponent={renderListState}
        ListHeaderComponent={ideasHeader}
        // "See all" also while adding to a trip stop: that list has the same
        // add / added toggles and returns here with the picks in sync.
        ListFooterComponent={activeResults.length === 0 ? null : (
          <>
            {!offersInline && offersRow}
            <TouchableOpacity
              style={styles.seeAll}
              onPress={openSeeAll}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.seeAllText} numberOfLines={1}>
                See all {(activeChip === 'All' ? categoryMeta.label : activeChip).toLowerCase()} in {destinationName}
              </Text>
              <Ionicons name="chevron-forward" size={16} color={COLORS.accentText} />
            </TouchableOpacity>
            <GoogleMapsLogo style={styles.logo} />
          </>
        )}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => { onListScroll(e); onBarScroll(e); checkPhotos(); }}
        {...onBarScroll.drag}
        onMomentumScrollEnd={(e) => { onBarScroll.drag.onMomentumScrollEnd(e); checkPhotos(); }}
        onContentSizeChange={(w, h) => { onBarScroll.drag.onContentSizeChange(w, h); checkPhotos(); }}
      />
      </LazyPhotoArea>

      {/* FRONT LAYER: solid white header panel — title + location + centered
          filter pills. No image. */}
      <View
        style={styles.headerPanel}
        pointerEvents="box-none"
        // Keep the tallest (open) height: the list's top padding stays put
        // while the header shrinks over it, so the cards don't jump.
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          setHeaderHeight((prev) => (h > prev ? h : prev));
        }}
      >
       {/* Inner clip layer: rounded corners + overflow:hidden so the full-width
           scroll rows clip at the corners. Kept separate from the outer panel
           so the panel can still cast its drop shadow (a view can't clip and
           shadow at once on iOS). */}
       <View style={[styles.headerClip, { paddingTop: heroTop }]}>
        {/* Title row: back button on the left (overlaid), title centered.
            The title shrinks + subtitle hides on scroll, but the row stays. */}
        <View style={styles.headerTitleRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
            accessibilityLabel="Go back"
            activeOpacity={0.8}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
          </TouchableOpacity>

          {/* Create a trip here: always at the top right (also in the bottom
              bar). Hidden while picking places for an existing trip. */}
          {!pickForTrip && (
            <View style={styles.titleRight}>
              <TouchableOpacity
                style={styles.createTripButton}
                onPress={handleCreateTrip}
                accessibilityRole="button"
                accessibilityLabel={`Create a trip to ${name || details?.name || 'this place'}`}
                activeOpacity={0.85}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="add" size={24} color={COLORS.white} />
              </TouchableOpacity>
            </View>
          )}
          {/* Collapsed: Filters appears beside the "+" (or in its place while
              picking). */}
          <Animated.View
            style={[pickForTrip ? styles.titleRight : styles.titleRightSecond, { opacity: collapseAnim }]}
            pointerEvents={headerCollapsed ? 'auto' : 'none'}
            accessibilityElementsHidden={!headerCollapsed}
            importantForAccessibility={headerCollapsed ? 'auto' : 'no-hide-descendants'}
          >
            {renderFiltersButton(38)}
          </Animated.View>

          {/* Search icon: appears once the search bar folds away, beside the
              back button (two buttons each side keeps the title centred). */}
          <Animated.View
            style={[styles.searchIconWrap, { opacity: collapseAnim }]}
            pointerEvents={headerCollapsed ? 'auto' : 'none'}
          >
            <TouchableOpacity
              style={styles.searchIconButton}
              onPress={openSearch}
              accessibilityRole="button"
              accessibilityLabel={`Search anything in ${destinationName}`}
              accessibilityElementsHidden={!headerCollapsed}
              importantForAccessibility={headerCollapsed ? 'auto' : 'no-hide-descendants'}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
            >
              <Ionicons name="search" size={20} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </Animated.View>

          <View style={[styles.headerTitleCenter, styles.headerTitleCenterWide]}>
            <Animated.Text
              style={[
                styles.headerTitle,
                { fontSize: collapseAnim.interpolate({ inputRange: [0, 1], outputRange: [SIZES.xxl, SIZES.lg] }) },
              ]}
              numberOfLines={1}
            >
              {name || details?.name || 'Destination'}
            </Animated.Text>
            {!!(pickForTrip || secondary || details?.formattedAddress) && (
              <Animated.View style={fold(24)}>
                {pickStops.length > 1 ? (
                  // Multi-stop trip: which stop the picks go to, and a switch.
                  <TouchableOpacity
                    ref={stopSwitchRef}
                    style={styles.stopSwitch}
                    onPress={stopMenu ? undefined : openStopMenu}
                    activeOpacity={0.7}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Adding to ${name} in ${pickForTrip.tripName}. Change stop`}
                  >
                    <Text style={[styles.headerSubtitle, styles.stopSwitchText]} numberOfLines={1}>
                      Adding to {(name || '').split(',')[0]}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color={COLORS.accentText} />
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.headerSubtitle} numberOfLines={1}>
                    {pickForTrip ? `Adding to ${pickForTrip.tripName}` : (secondary || details?.formattedAddress)}
                  </Text>
                )}
              </Animated.View>
            )}
          </View>
        </View>

        {/* Search inside this destination — part of the fixed header, so it
            stays put while the results scroll. While adding to a trip, it
            searches spots to add to the same stop. */}
        <Animated.View style={fold(56)} pointerEvents={headerCollapsed ? 'none' : 'auto'}>
          <View style={styles.searchRow}>
            <TouchableOpacity
              style={styles.searchPill}
              onPress={openSearch}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Search anything in ${destinationName}`}
            >
              <Ionicons name="search" size={18} color={COLORS.textMuted} />
              <Text style={styles.searchPillText} numberOfLines={1}>Search anything in {destinationName}</Text>
            </TouchableOpacity>
            {renderFiltersButton(44)}
          </View>
        </Animated.View>

        {/* Category tabs — ALWAYS visible (primary navigation) */}
        <View style={[styles.filterRow, styles.filterRowAfterSearch]}>
          <FilterChips
            filters={CATEGORIES}
            activeKey={activeCategory}
            onChange={(key) => setActiveCategory(key)}
            variant="pills"
            // Tabs share the screen width, so they fit on narrow phones too.
            fullWidth
            tinted={false}
          />
        </View>

        {/* Sub-filter chips — pinned here so they stay sticky on scroll. */}
       </View>
      </View>

      {/* The persistent AppTabBar (rendered by the Tab.Navigator) shows the
          collapsing tab bar + Create-a-trip CTA — driven via BottomBarContext. */}
      <FilterSheet
        visible={filtersOpen}
        title={`${categoryMeta.label} filters`}
        subtitle={`in ${destinationName}`}
        options={(CATEGORY_FILTERS[activeCategory] || []).filter((f) => f !== 'All')
          .map((f) => ({ label: f, icon: FILTER_ICONS[f] || 'pricetag-outline' }))}
        selected={activeChip}
        onApply={(choice) => { if (choice !== activeChip) handleChipSelect(choice); }}
        onClose={() => setFiltersOpen(false)}
      />

      {/* Which stop to add to: a dropdown under "Adding to …". */}
      <StopMenu
        anchor={stopMenu}
        title="ADD PLACES TO"
        stops={pickStops.map((st) => ({
          ...st,
          // This stop: what's ticked now; the others: as saved when Explore opened.
          count: st.id === pickForTrip?.destinationId && pickedMap ? pickedMap.size : (st.saved || []).length,
        }))}
        currentId={pickForTrip?.destinationId}
        onPick={pickStop}
        onClose={closeStopMenu}
      />
    </SafeAreaView>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  photoArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm, // alpine frost (60%)
  },

  // Solid white header panel: carries the rounded corners + drop shadow.
  // Content lives in an inner clip layer so the shadow isn't clipped away
  // (a view can't both cast a shadow and clip children on iOS).
  headerPanel: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    backgroundColor: COLORS.surface,
    borderBottomLeftRadius: SIZES.radius_xl,
    borderBottomRightRadius: SIZES.radius_xl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 8,
  },
  // Inner clip layer: same rounded corners + overflow:hidden so the full-width
  // scroll rows clip at the corners. Holds the panel's padding.
  headerClip: {
    borderBottomLeftRadius: SIZES.radius_xl,
    borderBottomRightRadius: SIZES.radius_xl,
    overflow: 'hidden',
    paddingHorizontal: SIZES.spacing_lg,
    paddingBottom: SIZES.spacing_md,
  },
  // Title row — back button overlaid left, title block centered.
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 38,
  },
  // Back button absolutely positioned so the title stays truly centered.
  // Room for the "+" and the search icon on the right of the title.
  headerTitleCenterWide: {
    paddingHorizontal: 90,
  },
  searchIconWrap: {
    position: 'absolute',
    left: 38 + SIZES.spacing_sm,
    zIndex: 1,
  },
  searchIconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.cardBackground,
  },
  // Right end of the title row: "+" (always), Filters beside it when collapsed.
  titleRight: {
    position: 'absolute',
    right: 0,
    zIndex: 1,
  },
  titleRightSecond: {
    position: 'absolute',
    right: 38 + SIZES.spacing_sm,
    zIndex: 1,
  },
  createTripButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.accentDeep,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  backButton: {
    position: 'absolute',
    left: 0,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
    paddingRight: 2,
    zIndex: 1,
  },
  // Centered title block; horizontal padding keeps long titles clear of the
  // back button.
  headerTitleCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 44,
  },
  // Title — matches the Favorites/MyTrips heading (Poppins bold, primary text).
  headerTitle: {
    fontSize: SIZES.xxl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  stopSwitch: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    marginTop: 2,
  },
  stopSwitchText: {
    marginTop: 0,
    flexShrink: 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
  },
  headerSubtitle: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginTop: 2,
    textAlign: 'center',
    includeFontPadding: false,
  },
  // Filter pills row, with more gap above and below. The pills scroll
  // horizontally and center themselves when they fit.
  filterRow: {
    marginTop: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_sm,
    // Same side margins as the search bar above it.
  },

  // Results list (back layer, full screen). Top padding (applied inline) clears
  // the hero + pill overlays.
  logo: {
    alignSelf: 'center',
    marginTop: SIZES.spacing_base,
  },
  listContent: {
    paddingHorizontal: SIZES.spacing_base,
    // Clear the CTA button + the floating tab bar at the bottom.
    paddingBottom: 190,
  },
  listEmpty: {
    flexGrow: 1,
  },
  // Search bar + Filters button.
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_md,
  },
  searchPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    height: 44,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.cardBackground,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  searchPillText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  seeAll: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 48,
    marginTop: SIZES.spacing_xs,
    borderRadius: SIZES.radius_full,
    borderWidth: 1.5,
    borderColor: isDark ? '#4A2A1F' : '#F9D3C8',
    backgroundColor: isDark ? '#3A2119' : '#FEF6F4',
  },
  seeAllText: {
    flexShrink: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  column: {
    gap: SIZES.spacing_base,
  },
  // Full width (the list has side padding): the tour row scrolls edge to edge.
  activitiesOffers: {
    marginHorizontal: -SIZES.spacing_base,
    marginBottom: SIZES.spacing_lg,
  },
  ideaBanner: { marginBottom: SIZES.spacing_base },
  // The tours' row, in the grid: the full row's width (the spacer takes no room).
  offersInRow: { width: Dimensions.get('window').width - SIZES.spacing_base * 2 },
  offersSpacer: { width: 0 },


  // States
  stateContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SIZES.spacing_xl,
    minHeight: 260,
  },
  stateTitle: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    marginTop: SIZES.spacing_base,
    includeFontPadding: false,
  },
  stateSubtitle: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginTop: SIZES.spacing_xs,
    includeFontPadding: false,
  },
  retryButton: {
    marginTop: SIZES.spacing_lg,
    backgroundColor: COLORS.accent,
    paddingHorizontal: SIZES.spacing_xl,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
  },
  retryText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },

  filtersButton: {
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  filtersButtonOn: {
    borderColor: COLORS.accent,
    backgroundColor: isDark ? '#3A2119' : '#FEF6F4',
  },
  filtersDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.accent,
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  // With the search bar above, the pills sit a little closer.
  filterRowAfterSearch: {
    marginTop: SIZES.spacing_md,
  },
}));
