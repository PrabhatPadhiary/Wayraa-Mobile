import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  StatusBar,
  Dimensions,
  FlatList,
  ScrollView,
  TextInput,
  BackHandler,
  Modal,
  Animated,
  Easing,
  ActivityIndicator,
  AppState,
  Linking,
  Keyboard,
  RefreshControl,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
// expo-image: shares the disk/memory cache the startup preload fills.
import { Image } from 'expo-image';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import {
  PlaceTile,
  NextTripCarousel,
  NearbyPlaceCard,
  NextTripCardSkeleton,
  TileRowSkeleton,
  NearbyRowSkeleton,
} from '../components';
import {
  searchPlaces,
  getCurrentLocation,
  getLocationPermission,
  getJournalFeed,
  getNearbyPlaces,
  reverseGeocode,
  getMyTrips,
  getFavourites,
  getMyProfile,
  getMyAgency,
  getReadyMadeTrips,
} from '../services';
import GoogleMapsLogo, { GoogleMapsText } from '../components/GoogleMapsLogo';
import RankCelebration from '../components/RankCelebration';
import useRankUp from '../hooks/useRankUp';
import { NEARBY_CARD_HEIGHT, NEARBY_CARD_WIDTH } from '../components/NearbyPlaceCard';
import { peekPreloaded, takePreloaded } from '../services/homePreload';
import { API_URL } from '../config';
import useAuth from '../hooks/useAuth';
import useUnreadNotifications from '../hooks/useUnreadNotifications';
import LightBulbCord from '../components/LightBulbCord';
import { pickActiveTrips, daysUntil, dayCount, formatDateRange } from '../utils/tripDates';
import { distanceKm, stopForDay, todayDay } from '../utils/itinerary';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Reanimated, {
  useReducedMotion,
  useSharedValue,
  useAnimatedStyle,
  useAnimatedProps,
  withTiming,
  withDelay,
  interpolate,
  Easing as REasing,
} from 'react-native-reanimated';

// Search: the Home pill grows into the search field (and shrinks back).
const SEARCH_MORPH_MS = 380;
const SEARCH_MORPH_EASE = REasing.bezier(0.2, 0.8, 0.2, 1);
const SEARCH_FIELD_H = 54;
import { BlurView, BlurTargetView } from 'expo-blur';
import { ANDROID_BLUR, ANDROID_BLUR_METHOD, useReduceTransparency } from '../utils/glass';
// The header's blur, so its strength can fade in and out (fading a blur's
// opacity instead makes iOS draw it broken until it's back to full).
const AnimatedBlurView = Reanimated.createAnimatedComponent(BlurView);
const HEADER_BLUR = Platform.OS === 'ios' ? 80 : 50;
const GLASS_IN_MS = 220;
const GLASS_OUT_MS = 340;
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import { useTip } from '../components/Tips';
import UnfinishedTripCard from '../components/UnfinishedTripCard';
import CommunityHighlights from '../components/CommunityHighlights';
import TripIdeas from '../components/TripIdeas';
import BookableActivities from '../components/BookableActivities';
import RecentPlaceTicket from '../components/RecentPlaceTicket';
import { PLACE_TILE_WIDTH } from '../components/PlaceTile';
import LocationSheet from '../components/LocationSheet';
import { getExploreCity, setExploreCity } from '../services/exploreCity';
import {
  getRecentSearches,
  setRecentSearches as saveRecentSearches,
  addRecentSearch,
  clearRecentSearches as forgetRecentSearches,
} from '../services/recentSearches';
import RefreshSpinner from '../components/RefreshSpinner';
import { useOnReconnect } from '../hooks/useNetwork';
import { tripsForSide } from '../services/agencyMode';
import { useBottomBar } from '../context/BottomBarContext';
import { goodThisMonthFirst } from '../utils/tripSeason';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
// Home's background, top to bottom: a light slate tint, alpine frost, then
// near white.
const PAGE_GRADIENT = ['#E1E9F0', '#EEF2F4', '#FAFBFC'];
// Dark: night slate, a touch lighter at the top.
const PAGE_GRADIENT_DARK = ['#16202A', '#0E151B', '#0B1116'];

// Popular destinations: wide landscape cards, one per swipe; they slide on
// by themselves every few seconds, and wait a while after you swipe.
const POPULAR_AUTO_SLIDE_MS = 4500;
const POPULAR_PAUSE_MS = 9000;
// As wide as the side padding, so the previous card is fully off screen.
const CARD_GAP = SIZES.spacing_lg;
// Narrow enough that the next card clearly peeks in (~24px), hinting at the swipe.
const CARD_WIDTH = SCREEN_WIDTH - SIZES.spacing_lg * 2 - 36;
const CARD_HEIGHT = Math.round(CARD_WIDTH * 0.6);
// One card plus the gap: how far one swipe moves.
const POPULAR_STEP = CARD_WIDTH + CARD_GAP;

// Each trip and favourite on Home shows a Google photo (paid per load), so
// Home has the first few and "See all" has the rest.
const HOME_TRIPS = 3;
const HOME_FAVOURITES = 5;
const TILE_GAP = 12;
const FAVS_LOAD_AHEAD = 150; // px before the favourites come on screen
const NEARBY_LOAD_AHEAD = 150; // the same for Near you
const HOME_NEARBY = 5;


const CATEGORIES = [
  {
    id: '1',
    name: 'Beaches',
    theme: 'beaches',
    icon: '🏖️',
    image: 'https://images.pexels.com/photos/1032650/pexels-photo-1032650.jpeg?auto=compress&cs=tinysrgb&w=400',
  },
  {
    id: '2',
    name: 'Mountains',
    theme: 'mountains',
    icon: '🏔️',
    image: 'https://images.pexels.com/photos/417173/pexels-photo-417173.jpeg?auto=compress&cs=tinysrgb&w=400',
  },
  {
    id: '3',
    name: 'Cities',
    theme: 'cities',
    icon: '🌆',
    image: 'https://images.pexels.com/photos/466685/pexels-photo-466685.jpeg?auto=compress&cs=tinysrgb&w=400',
  },
  {
    id: '4',
    name: 'Historical',
    theme: 'historical',
    icon: '🏛️',
    image: 'https://images.pexels.com/photos/2225442/pexels-photo-2225442.jpeg?auto=compress&cs=tinysrgb&w=400',
  },
  {
    id: '5',
    name: 'Islands',
    theme: 'islands',
    icon: '🏝️',
    image: 'https://images.pexels.com/photos/1450353/pexels-photo-1450353.jpeg?auto=compress&cs=tinysrgb&w=400',
  },
  {
    id: '6',
    name: 'Wildlife',
    theme: 'wildlife',
    icon: '🦁',
    image: 'https://images.pexels.com/photos/247502/pexels-photo-247502.jpeg?auto=compress&cs=tinysrgb&w=400',
  },
];

// Mostly India (where Wayraa's travellers go), with a few favourite trips
// abroad. `query` is what a tap searches (Ladakh opens Leh, Kashmir
// Srinagar: where the trip ideas stop). Ordered with the ones that are good
// this month first.
const POPULAR_ALL = [
  { id: 'goa', name: 'Goa', country: 'India', query: 'Goa, India', bestTime: 'Nov – Feb', image: 'https://images.pexels.com/photos/978667/pexels-photo-978667.jpeg?auto=compress&cs=tinysrgb&w=1000' },
  { id: 'ladakh', name: 'Ladakh', country: 'India', query: 'Leh, Ladakh', bestTime: 'May – Sep', image: 'https://images.pexels.com/photos/27593915/pexels-photo-27593915.jpeg?auto=compress&cs=tinysrgb&w=1000' },
  { id: 'kashmir', name: 'Kashmir', country: 'India', query: 'Srinagar, Jammu and Kashmir', bestTime: 'Apr – Oct', image: 'https://images.pexels.com/photos/25786565/pexels-photo-25786565.jpeg?auto=compress&cs=tinysrgb&w=1000' },
  { id: 'kerala', name: 'Kerala', country: 'India', query: 'Kerala, India', bestTime: 'Sep – Mar', image: 'https://images.pexels.com/photos/17928231/pexels-photo-17928231.jpeg?auto=compress&cs=tinysrgb&w=1000' },
  { id: 'jaipur', name: 'Jaipur', country: 'India', query: 'Jaipur, Rajasthan', bestTime: 'Oct – Mar', image: 'https://images.pexels.com/photos/19446861/pexels-photo-19446861.jpeg?auto=compress&cs=tinysrgb&w=1000' },
  { id: 'andaman', name: 'Andaman', country: 'India', query: 'Andaman and Nicobar Islands', bestTime: 'Oct – May', image: 'https://images.pexels.com/photos/29175703/pexels-photo-29175703.jpeg?auto=compress&cs=tinysrgb&w=1000' },
  { id: 'rishikesh', name: 'Rishikesh', country: 'India', query: 'Rishikesh, Uttarakhand', bestTime: 'Sep – Jun', image: 'https://images.pexels.com/photos/17693658/pexels-photo-17693658.jpeg?auto=compress&cs=tinysrgb&w=1000' },
  { id: 'bali', name: 'Bali', country: 'Indonesia', query: 'Bali, Indonesia', bestTime: 'Apr – Oct', image: 'https://images.pexels.com/photos/35428411/pexels-photo-35428411.jpeg?auto=compress&cs=tinysrgb&w=1000' },
  { id: 'dubai', name: 'Dubai', country: 'UAE', query: 'Dubai, United Arab Emirates', bestTime: 'Nov – Mar', image: 'https://images.pexels.com/photos/30554306/pexels-photo-30554306.jpeg?auto=compress&cs=tinysrgb&w=1000' },
  { id: 'phuket', name: 'Phuket', country: 'Thailand', query: 'Phuket, Thailand', bestTime: 'Nov – Apr', image: 'https://images.pexels.com/photos/18328539/pexels-photo-18328539.jpeg?auto=compress&cs=tinysrgb&w=1000' },
];
const POPULAR_DESTINATIONS = goodThisMonthFirst(POPULAR_ALL);
// Three copies in a row, for the endless carousel (see recenterPopular).
const POPULAR_COUNT = POPULAR_DESTINATIONS.length;
const POPULAR_LOOP = [0, 1, 2].flatMap((copy) =>
  POPULAR_DESTINATIONS.map((d) => ({ ...d, loopKey: `${copy}-${d.id}` })));

/** Fixed photos on the home page, cached during the startup logo screen. */
export const HOME_STATIC_IMAGES = [
  ...POPULAR_DESTINATIONS.map((d) => d.image),
  ...CATEGORIES.map((c) => c.image),
].filter(Boolean);

/**
 * ExploreScreen - Main home screen with search, destinations, and journals.
 */
// Example searches the Home search pill cycles through (every ~3s).
const SEARCH_HINTS = ['Search destinations, stays & more', 'Try "Goa"', 'Try "Kyoto"', 'Try "Swiss Alps"'];

export default function ExploreScreen({ route, navigation }) {
  const styles = useStyles();
  const { colors: COLORS, isDark, statusBar } = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [recentSearches, setRecentSearches] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  // The query the current results are for (null while a search is running),
  // so "No results" only shows once a search has actually come back empty.
  const [searchedFor, setSearchedFor] = useState(null);
  const searchSeq = useRef(0);
  // Rows start filled when the startup preload already has them.
  const [nearbyPlaces, setNearbyPlaces] = useState(() => peekPreloaded('nearby')?.places || []);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  // Id of the popular-destination card currently resolving its placeId (tap feedback).
  const [resolvingCardId, setResolvingCardId] = useState(null);
  const [locationDenied, setLocationDenied] = useState(false);
  // Denied and the OS won't show the prompt again: only Settings can fix it.
  const [locationBlocked, setLocationBlocked] = useState(false);
  const [journals, setJournals] = useState(() => peekPreloaded('journals') || []);
  // True until the journals request has finished once, so the row shows a
  // skeleton instead of a misleading "No journals yet".
  const [journalsLoading, setJournalsLoading] = useState(() => !peekPreloaded('journals'));
  // "Trip ideas": Wayraa's full plans to follow. The row hides while there are none.
  const [readyMade, setReadyMade] = useState([]);
  const searchInputRef = useRef(null);
  const searchTimeoutRef = useRef(null);
  const insets = useSafeAreaInsets();
  // Android: the scrolling page, which the header's glass blurs.
  const homeBlurTarget = useRef(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const { user: firebaseUser, isAuthenticated, isAuthReady } = useAuth();
  // The bell's dot: unread notifications (friends' changes, announcements).
  const unreadNotifications = useUnreadNotifications(isAuthReady && isAuthenticated);
  const routeUser = route?.params?.user;
  const user = firebaseUser || routeUser;

  // One-time tips: search first (everyone), the bell on a later visit.
  const searchTipRef = useRef(null);
  const bellTipRef = useRef(null);
  useTip('explore_search', searchTipRef, {
    title: 'Start with a place',
    text: 'Search a city to see things to do, stays, food and stories from travellers who went.',
  });
  useTip('explore_bell', bellTipRef, {
    enabled: isAuthReady && isAuthenticated,
    after: 'explore_search',
    title: 'Your updates',
    text: 'When friends change a trip you share, or someone likes or comments on your story, it shows up here.',
  });

  // Profile avatar: prefer the Firebase photo, else initials of the display
  // name (or email).
  // Updates live when you change it on the Profile page.
  const profileName = firebaseUser?.displayName || routeUser?.name || firebaseUser?.email || '';


  const firstName = (profileName || '').trim().split(' ')[0];

  // Slim search pill: the hint rolls through a few example searches (the
  // old one slides up and out, the next rises in from below) and the
  // magnifier gives a small tilt as each arrives. Still when motion is
  // reduced. Pressing the pill sinks it a touch, with a light tick.
  const reduceMotion = useReducedMotion();
  // Every hint is drawn at once, stacked; `hintRoll` says which one shows
  // (hint i sits at i; it runs 0 → N and back to 0, where hint 0 is again).
  // Changing hints is then only an animation: nothing re-renders, so
  // nothing can flash in between.
  const hintRoll = useRef(new Animated.Value(0)).current;
  const hintStep = useRef(0);
  const searchTilt = useRef(new Animated.Value(0)).current;
  const searchPress = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) {
      hintStep.current = 0;
      hintRoll.setValue(0);
      return undefined;
    }
    const timer = setInterval(() => {
      const next = hintStep.current + 1;
      hintStep.current = next % SEARCH_HINTS.length;
      Animated.timing(hintRoll, {
        toValue: next,
        duration: 560,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        // Past the last hint: back to 0, which looks the same (hint 0).
        if (finished && next === SEARCH_HINTS.length) hintRoll.setValue(0);
      });
      // The magnifier tilts as the new hint lands: left, a little right, rest.
      Animated.sequence([
        Animated.delay(220),
        Animated.timing(searchTilt, { toValue: -1, duration: 140, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(searchTilt, { toValue: 0.5, duration: 160, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.spring(searchTilt, { toValue: 0, speed: 14, bounciness: 6, useNativeDriver: true }),
      ]).start();
    }, 3400);
    return () => clearInterval(timer);
  }, [hintRoll, searchTilt, reduceMotion]);
  // Where hint i is as the roll moves: rising in from below, shown, leaving
  // upwards. Hint 0 shows at both ends of the roll.
  const hintStyle = (i) => {
    const n = SEARCH_HINTS.length;
    const RISE = 14;
    if (i === 0) {
      return {
        opacity: hintRoll.interpolate({ inputRange: [0, 0.5, n - 0.5, n], outputRange: [1, 0, 0, 1], extrapolate: 'clamp' }),
        transform: [{ translateY: hintRoll.interpolate({ inputRange: [0, 1, n - 1, n], outputRange: [0, -RISE, RISE, 0], extrapolate: 'clamp' }) }],
      };
    }
    return {
      opacity: hintRoll.interpolate({ inputRange: [i - 0.5, i, i + 0.5], outputRange: [0, 1, 0], extrapolate: 'clamp' }),
      transform: [{ translateY: hintRoll.interpolate({ inputRange: [i - 1, i, i + 1], outputRange: [RISE, 0, -RISE], extrapolate: 'clamp' }) }],
    };
  };
  const pressSearch = (down) => {
    Animated.spring(searchPress, {
      toValue: down ? 0.97 : 1,
      speed: down ? 40 : 18,
      bounciness: down ? 0 : 8,
      useNativeDriver: true,
    }).start();
  };

  // Collapsing header: greeting + location chip shrink away on scroll down,
  // leaving a compact bar (search pill + small avatar); they expand back on
  // scroll up.
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const headerAnim = useRef(new Animated.Value(0)).current; // 0 = expanded, 1 = collapsed

  useEffect(() => {
    Animated.timing(headerAnim, {
      toValue: headerCollapsed ? 1 : 0,
      duration: 420,
      easing: Easing.out(Easing.cubic), // gentle, decelerating
      // Transforms and opacity only, so it runs on the native thread: no
      // layout work per frame, and it stays smooth while you scroll.
      useNativeDriver: true,
    }).start();
  }, [headerCollapsed, headerAnim]);

  // Tab bar: slides away while you scroll down, back when you scroll up a
  // little (same rules as every other page: useHideTabBarOnScroll).
  const onBarScroll = useHideTabBarOnScroll();
  // The bar's hidden state also takes the light bulb away (see LightBulbCord).
  const { hidden: bottomBarHidden } = useBottomBar();
  // Where Home is scrolled to (for loading sections as they come near).
  const scrollYNow = useRef(0);

  const [headerSolid, setHeaderSolid] = useState(false);
  // The header's glass blurs, unless the phone can't (old Android) or the
  // iPhone has "Reduce transparency" on (iOS greys blurs out): then a dense fill.
  const reduceTransparency = useReduceTransparency();
  const headerBlur = (Platform.OS === 'ios' && !reduceTransparency) || ANDROID_BLUR;
  // The glass fades in once the page scrolls and fades out back at the top
  // (it stays mounted until the fade-out has finished).
  const [glassMounted, setGlassMounted] = useState(false);
  const glass = useSharedValue(0);
  useEffect(() => {
    if (headerSolid) {
      setGlassMounted(true);
      glass.value = withTiming(1, { duration: GLASS_IN_MS, easing: REasing.out(REasing.cubic) });
      return undefined;
    }
    glass.value = withTiming(0, { duration: GLASS_OUT_MS, easing: REasing.out(REasing.cubic) });
    const t = setTimeout(() => setGlassMounted(false), GLASS_OUT_MS + 40);
    return () => clearTimeout(t);
  }, [headerSolid, glass]);
  const glassFadeStyle = useAnimatedStyle(() => ({ opacity: glass.value }));
  const glassBlurProps = useAnimatedProps(() => ({ intensity: glass.value * HEADER_BLUR }));
  // The question's full height (measured), for its fold-away animation.
  const [headlineHeight, setHeadlineHeight] = useState(80);
  // Collapsed: the search row and the glass behind the header slide up by the
  // question's height (plus its gap), in place of the question.
  const collapseShift = headerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -(headlineHeight + SIZES.spacing_xs)],
  });
  // Favourites load their photos once you've scrolled down to them.
  const favsTop = useRef(null);
  const [favsReached, setFavsReached] = useState(false);

  // So do your trips.
  const tripsTop = useRef(null);
  const tripsTimer = useRef(null);
  const [tripsReached, setTripsReached] = useState(false);
  useEffect(() => () => clearTimeout(tripsTimer.current), []);
  const onTripsLayout = (e) => {
    tripsTop.current = e.nativeEvent.layout.y;
    clearTimeout(tripsTimer.current);
    if (tripsReached) return;
    // In view without scrolling (a tall screen): checked once the page settles.
    tripsTimer.current = setTimeout(() => {
      if (tripsTop.current < scrollYNow.current + Dimensions.get('window').height) setTripsReached(true);
    }, 1000);
  };

  // So do the Near you places (each photo is a paid Google request).
  const nearbyTop = useRef(null);
  const nearbyTimer = useRef(null);
  const [nearbyReached, setNearbyReached] = useState(false);
  useEffect(() => () => clearTimeout(nearbyTimer.current), []);
  const onNearbyLayout = (e) => {
    nearbyTop.current = e.nativeEvent.layout.y;
    // On a tall screen the row can be in view without any scrolling. Checked
    // once the page has settled: the rows above it are still filling in.
    clearTimeout(nearbyTimer.current);
    if (nearbyReached) return;
    nearbyTimer.current = setTimeout(() => {
      if (nearbyTop.current < scrollYNow.current + Dimensions.get('window').height) setNearbyReached(true);
    }, 1000);
  };

  const handleContentScroll = (e) => {
    const { contentOffset, layoutMeasurement } = e.nativeEvent;
    const y = contentOffset.y;
    scrollYNow.current = y;
    if (!nearbyReached && nearbyTop.current != null
      && y + layoutMeasurement.height + NEARBY_LOAD_AHEAD > nearbyTop.current) setNearbyReached(true);
    if (!tripsReached && tripsTop.current != null
      && y + layoutMeasurement.height + FAVS_LOAD_AHEAD > tripsTop.current) setTripsReached(true);
    if (!favsReached && favsTop.current != null
      && y + layoutMeasurement.height + FAVS_LOAD_AHEAD > favsTop.current) setFavsReached(true);
    // Header turns solid the moment content can slide under it.
    if ((y > 2) !== headerSolid) setHeaderSolid(y > 2);
    // The content keeps room for the full header at its top, and collapsing
    // moves the header's bottom up by the question's height: collapse only
    // once that room has scrolled away, and open again a little before it
    // comes back, so there's never a gap under the header.
    const collapseDistance = headlineHeight + SIZES.spacing_xs;
    if (y > collapseDistance + 40 && !headerCollapsed) setHeaderCollapsed(true);
    else if (y < collapseDistance + 20 && headerCollapsed) setHeaderCollapsed(false);

    onBarScroll(e);
  };

  // Detected nearby location label (reverse-geocoded), shown as a chip.
  const [nearbyLabel, setNearbyLabel] = useState(() => peekPreloaded('nearby')?.label || null);
  // Where "Near you" was looked up (passed on to its See all list).
  const [nearbyCoords, setNearbyCoords] = useState(() => peekPreloaded('nearby')?.loc || null);

  // A city chosen in the location sheet ("Exploring · Goa"), or null for
  // where you really are; and the name of where you really are, for the sheet.
  const [exploring, setExploring] = useState(null);
  const [gpsLabel, setGpsLabel] = useState(() => peekPreloaded('nearby')?.label || null);
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);

  // Load "Near you" around a point: your location fix, or a chosen city
  // (`cityName` given: no need to look its name up).
  const applyLocation = useCallback(async (loc, cityName = null) => {
    setNearbyLoading(true);
    setLocationDenied(false);
    setLocationBlocked(false);
    const [places, label] = await Promise.all([
      getNearbyPlaces(loc.lat, loc.lng),
      cityName ? Promise.resolve(cityName) : reverseGeocode(loc.lat, loc.lng),
    ]);
    setNearbyPlaces(places);
    if (label) setNearbyLabel(label);
    if (label && !cityName) setGpsLabel(label);
    setNearbyCoords({ lat: loc.lat, lng: loc.lng });
    setNearbyLoading(false);
  }, []);

  // On launch: ask once if the phone has never been asked; if already allowed,
  // load nearby places straight away (no prompt, no tap needed).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Already loaded during the logo screen: use it as is.
      const preloaded = takePreloaded('nearby');
      const [pre, city] = await Promise.all([preloaded || null, getExploreCity()]);
      if (cancelled) return;
      // Exploring a city you picked before: Near you is around it.
      if (city) {
        if (pre?.label) setGpsLabel(pre.label);
        setExploring(city);
        applyLocation({ lat: city.lat, lng: city.lng }, city.name);
        return;
      }
      if (pre) {
        setNearbyPlaces(pre.places);
        if (pre.label) setNearbyLabel(pre.label);
        setNearbyCoords({ lat: pre.loc.lat, lng: pre.loc.lng });
        return;
      }
      const loc = await getCurrentLocation();
      if (cancelled) return;
      if (loc.granted) {
        applyLocation(loc);
      } else if (loc.status === 'denied') {
        setLocationDenied(true);
        setLocationBlocked(!loc.canAskAgain);
      }
    })();
    return () => { cancelled = true; };
  }, [applyLocation]);

  // Coming back from Settings with location now allowed: load without a tap.
  useEffect(() => {
    if (!locationDenied) return undefined;
    const sub = AppState.addEventListener('change', async (next) => {
      if (next !== 'active') return;
      const perm = await getLocationPermission();
      if (!perm.granted) return;
      const loc = await getCurrentLocation();
      if (loc.granted) applyLocation(loc);
    });
    return () => sub.remove();
  }, [locationDenied, applyLocation]);

  // Signed-in extras: the featured trip and the latest favourites. Refreshed
  // whenever the tab regains focus so new trips/favourites show up right away.
  // Any failure just hides the section, since both are optional extras.
  const [activeTrips, setActiveTrips] = useState(() => {
    const trips = peekPreloaded('trips');
    return trips ? pickActiveTrips(tripsForSide(trips)) : [];
  });

  // Your next trip, for the row after the unfinished trips: "3 days to
  // Rameshwaram", "Day 3 of 7 in Osaka", "Goa starts today". Uses the first
  // active trip that has dates and isn't already over.
  const lineFor = (trip) => {
    if (!trip?.startDate) return null;
    const place = trip.primaryDestination || trip.name;
    const until = daysUntil(trip.startDate);
    if (until === null) return null;
    if (until > 0) {
      return { text: `${place} in ${until} ${until === 1 ? 'day' : 'days'}`, bold: `${until} ${until === 1 ? 'day' : 'days'}`, rest: ` to ${place}` };
    }
    if (until === 0) return { text: `${place} starts today`, bold: place, rest: ' starts today' };
    const total = dayCount(trip.startDate, trip.endDate);
    const dayNo = 1 - until;
    if (!total || dayNo > total) return null; // over (or no end date to count from)
    return { text: `Day ${dayNo} in ${place}`, bold: `Day ${dayNo}`, rest: ` of ${total} in ${place}` };
  };
  let headlineTrip = null;
  let tripLine = null;
  for (const trip of activeTrips) {
    const line = lineFor(trip);
    if (line) { headlineTrip = trip; tripLine = line; break; }
  }
  // "Things to book": for your trip when one starts within a month (or is
  // on now), else around where you are (or the city you're exploring).
  // Hidden with neither, and never asks for location just for this.
  //
  // During a trip it follows the stop you're at:
  //  1. where you really are, when that's within 50 km of one of its stops;
  //  2. else the stop whose dates cover today (stopForDay: same rule as the
  //     itinerary, e.g. a day trip inside a longer stay wins);
  //  3. else the trip's main stop.
  // A trip with a start date but no end date counts as on for 14 days.
  const TOURS_TRIP_DAYS = 30;
  const TOURS_OPEN_ENDED_DAYS = 14;
  const TOURS_NEAR_STOP_KM = 50;
  const hasCoords = (p) => Number.isFinite(p?.latitude) && Number.isFinite(p?.longitude);
  const tripPhase = (trip) => {
    const until = trip.startDate ? daysUntil(trip.startDate) : null;
    if (until === null) return null;
    if (until > 0) return until <= TOURS_TRIP_DAYS ? 'upcoming' : null;
    if (until === 0) return 'ongoing';
    if (trip.endDate) return lineFor(trip) ? 'ongoing' : null; // null: over
    return -until < TOURS_OPEN_ENDED_DAYS ? 'ongoing' : null;
  };
  const tourTrip = activeTrips.find((trip) => {
    if (!tripPhase(trip)) return false;
    return hasCoords(trip.primaryStop) || (trip.stops || []).some(hasCoords);
  }) || null;
  const tourStop = (() => {
    if (!tourTrip) return null;
    const stops = (tourTrip.stops || []).filter(hasCoords);
    const main = hasCoords(tourTrip.primaryStop) ? tourTrip.primaryStop : stops[0];
    if (tripPhase(tourTrip) !== 'ongoing' || stops.length === 0) return main;
    if (!exploring && nearbyCoords) {
      const here = { latitude: nearbyCoords.lat, longitude: nearbyCoords.lng };
      const near = stops
        .map((st) => ({ st, km: distanceKm(here, st) }))
        .filter((x) => x.km != null && x.km <= TOURS_NEAR_STOP_KM)
        .sort((a, b) => a.km - b.km)[0];
      if (near) return near.st;
    }
    if (stops.some((st) => st.startDate)) return stopForDay(todayDay(), stops) || main;
    return main;
  })();
  const tourOngoing = !!tourTrip && tripPhase(tourTrip) === 'ongoing';
  const tourStopName = tourStop?.name || tourTrip?.primaryDestination || null;
  const toursSource = tourStop
    ? { kind: 'destination', name: tourStopName || '', lat: tourStop.latitude, lng: tourStop.longitude }
    : nearbyCoords
      ? { kind: 'destination', name: exploring ? exploring.name : (nearbyLabel || ''), lat: nearbyCoords.lat, lng: nearbyCoords.lng }
      : null;
  const toursTitle = (r) => {
    if (tourStop) {
      if (tourOngoing) return `Things to do today in ${tourStopName || r.areaName || 'your trip'}`;
      return `Things to book for your ${tourStopName || 'next'} trip`;
    }
    const area = r.areaName || (exploring ? exploring.name : nearbyLabel);
    return area ? `Things to do in ${area}` : 'Things to do near you';
  };
  // The row itself: placed under the trip card for a trip, else under "Near you".
  const toursRow = toursSource ? (
    <BookableActivities
      variant="plain"
      inset={SIZES.spacing_lg}
      style={styles.section}
      titleStyle={styles.toursTitle}
      source={toursSource}
      title={toursTitle}
    />
  ) : null;

  // Its second line: dates, who's going, what's saved.
  const tripDetails = headlineTrip ? [
    formatDateRange(headlineTrip.startDate, headlineTrip.endDate),
    (() => {
      const n = Math.max(headlineTrip.travelersCount || 0, headlineTrip.memberCount || 0);
      return n > 1 ? `${n} travellers` : null;
    })(),
    (() => {
      const n = Array.isArray(headlineTrip.placeIds) ? headlineTrip.placeIds.length : 0;
      return n > 0 ? `${n} ${n === 1 ? 'place' : 'places'} saved` : null;
    })(),
  ].filter(Boolean).join(' · ') : '';
  const openHeadlineTrip = () => {
    if (!headlineTrip) return;
    navigation.navigate('MyTrips', {
      screen: 'TripDetail',
      params: { tripId: headlineTrip.id, tripName: headlineTrip.name },
      initial: false,
    });
  };

  // Avatar used in the greeting row (48) and the collapsed bar (40): your
  // photo as a plain circle (no ring, so it doesn't read as a story), or
  // white initials on the brand navy gradient. No shadow: on iOS a shadow on an image/clipped view is drawn
  // around its square box, not the circle.


  const [favourites, setFavourites] = useState(() => (peekPreloaded('favourites') || []).slice(0, HOME_FAVOURITES));
  // True once each request has finished (success or failure) at least once,
  // so skeletons show only on the first load, not on every refocus refresh.
  const [tripsLoaded, setTripsLoaded] = useState(() => !!peekPreloaded('trips'));
  const [favsLoaded, setFavsLoaded] = useState(() => !!peekPreloaded('favourites'));

  useFocusEffect(
    useCallback(() => {
      if (!isAuthReady) return undefined;
      if (!isAuthenticated) {
        setActiveTrips([]);
        setFavourites([]);
        setTripsLoaded(false);
        setFavsLoaded(false);
        return undefined;
      }

      let cancelled = false;

      (async () => {
        try {
          // First load uses the startup preload when it worked.
          const trips = (await takePreloaded('trips')) || await getMyTrips();
          if (cancelled) return;
          setActiveTrips(pickActiveTrips(tripsForSide(trips)));
          setTripsLoaded(true);
        } catch (e) {
          if (!cancelled) setActiveTrips([]);
        } finally {
          if (!cancelled) setTripsLoaded(true);
        }
      })();

      (async () => {
        try {
          const favs = (await takePreloaded('favourites')) || await getFavourites();
          if (cancelled) return;
          const latest = favs.slice(0, HOME_FAVOURITES);
          setFavourites(latest);
          setFavsLoaded(true);
        } catch (e) {
          if (!cancelled) setFavourites([]);
        } finally {
          if (!cancelled) setFavsLoaded(true);
        }
      })();

      return () => { cancelled = true; };
    }, [isAuthReady, isAuthenticated])
  );

  const openTrip = (trip) => {
    // Trips live in the My Trips tab; keep its list underneath so back works.
    navigation.getParent()?.navigate('MyTrips', {
      screen: 'TripDetail',
      params: { tripId: trip.id, tripName: trip.name },
      initial: false,
    });
  };

  const openFavourite = (fav) => {
    navigation.navigate('PlaceDetail', {
      placeId: fav.placeId,
      name: fav.placeName,
      vicinity: fav.vicinity,
      photoUrl: placePhotoUrl(fav.placeId) || normalizePhotoUrl(fav.photoUrl),
      rating: fav.rating,
      category: fav.category,
    });
  };

  // A new traveller rank: celebrated once, a moment after Home opens (your
  // profile, with its rank, loads quietly behind the page).
  const [rankProfile, setRankProfile] = useState(null);
  useEffect(() => {
    if (!isAuthReady || !isAuthenticated) return undefined;
    const t = setTimeout(() => {
      getMyProfile().then(setRankProfile).catch(() => {});
      // Also your agency (if any), so Profile shows its card at once.
      getMyAgency().catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [isAuthReady, isAuthenticated, firebaseUser?.uid]);
  const [celebrateLevel, dismissCelebration] = useRankUp(rankProfile, firebaseUser?.uid);



  // Android back on Home: close search if it's open, otherwise stay here (so
  // back never returns to the Welcome / Login screens). Only while Home itself
  // is showing: this tab stays mounted underneath the screens opened from it
  // (destination, place, trip), and there back must work normally.
  useFocusEffect(
    useCallback(() => {
      const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
        if (isSearchActive) closeSearch();
        return true;
      });
      return () => backHandler.remove();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isSearchActive])
  );

  // Load recent searches and journals on mount
  useEffect(() => {
    loadRecentSearches();
    loadJournals();
    getReadyMadeTrips().then(setReadyMade).catch(() => {});
  }, []);

  // Backfill a placeId for older text-only recent searches (placeId === null)
  // by looking one up from the name. Photos are then built from the placeId.
  useEffect(() => {
    const needsId = recentSearches
      .map((s, index) => ({ s, index }))
      .filter(({ s }) => s && typeof s === 'object' && !s.placeId && s.name);
    if (needsId.length === 0) return;

    let cancelled = false;
    (async () => {
      const resolved = await Promise.all(
        needsId.map(async ({ s, index }) => ({ index, placeId: await resolvePlaceId(s.name) }))
      );
      if (cancelled) return;

      const idByIndex = {};
      resolved.forEach((r) => {
        if (r.placeId) idByIndex[r.index] = r.placeId;
      });
      if (Object.keys(idByIndex).length === 0) return;

      setRecentSearches((prev) => {
        let changed = false;
        const updated = prev.map((s, i) => {
          const placeId = idByIndex[i];
          if (!placeId || !s || typeof s !== 'object' || s.placeId) return s;
          changed = true;
          return { ...s, placeId };
        });
        if (!changed) return prev;
        saveRecentSearches(updated);
        return updated;
      });
    })();

    return () => { cancelled = true; };
  }, [recentSearches]);

  // Resolve a placeId from a free-text name using the search endpoint.
  const resolvePlaceId = async (name) => {
    if (!name) return null;
    try {
      const results = await searchPlaces(name.trim());
      return results?.[0]?.placeId || null;
    } catch (e) {
      console.log('resolvePlaceId error:', e);
      return null;
    }
  };

  const loadRecentSearches = async () => {
    try {
      const stored = await getRecentSearches();
      if (stored.length) setRecentSearches(stored);
    } catch {}
  };

  const loadJournals = async () => {
    try {
      const preloaded = await takePreloaded('journals');
      if (preloaded) {
        setJournals(preloaded);
        return;
      }
      const response = await fetch(`${API_URL}/Journals/feed`);
      if (response.ok) {
        const data = await response.json();
        setJournals(data.slice(0, 6));
      }
    } catch (e) {
      console.log('Failed to load journals:', e);
    } finally {
      setJournalsLoading(false);
    }
  };

  // "Enable Location" card: prompt if the OS still allows it, otherwise open
  // the app's page in Settings (iOS never shows the prompt a second time).
  const loadNearbyPlaces = async () => {
    if (locationBlocked) {
      Linking.openSettings();
      return;
    }
    setNearbyLoading(true);
    const location = await getCurrentLocation();
    if (!location.granted) {
      setLocationDenied(true);
      setLocationBlocked(!location.canAskAgain);
      setNearbyLoading(false);
      return;
    }
    await applyLocation(location);
  };

  // Location sheet: back to where you are, or explore a city.
  const useCurrentLocation = async () => {
    setLocationSheetOpen(false);
    setExploring(null);
    await setExploreCity(null);
    loadNearbyPlaces();
  };
  const exploreCity = async (city) => {
    setLocationSheetOpen(false);
    setExploring(city);
    await setExploreCity(city);
    applyLocation({ lat: city.lat, lng: city.lng }, city.name);
  };

  // ── Pull to refresh: your trips and favourites, stories, and Near you ──
  const [refreshing, setRefreshing] = useState(false);
  const refreshHome = async () => {
    setRefreshing(true);
    const jobs = [
      getJournalFeed().then((feed) => setJournals(feed.slice(0, 6))).catch(() => {}),
      getReadyMadeTrips().then(setReadyMade).catch(() => {}),
    ];
    if (isAuthenticated) {
      jobs.push(getMyTrips().then((trips) => setActiveTrips(pickActiveTrips(tripsForSide(trips)))).catch(() => {}));
      jobs.push(getFavourites().then((favs) => setFavourites(favs.slice(0, HOME_FAVOURITES))).catch(() => {}));
    }
    // Near you: around the city you're exploring, else where you are now.
    if (exploring) {
      jobs.push(applyLocation({ lat: exploring.lat, lng: exploring.lng }, exploring.name).catch(() => {}));
    } else if (!locationDenied && nearbyCoords) {
      jobs.push(getCurrentLocation()
        .then((loc) => (loc.granted ? applyLocation(loc) : null))
        .catch(() => {}));
    }
    await Promise.all(jobs);
    setRefreshing(false);
  };
  // Back online: reload what may have failed.
  useOnReconnect(refreshHome);

  const clearRecentSearches = async () => {
    setRecentSearches([]);
    await forgetRecentSearches();
  };

  // ── Search opens out of the pill ───────────────────────────────────────
  // On open the pill's spot on screen is measured; the search field starts
  // there and grows into place under "Where to?" while the page fades in
  // behind it, then the rest of the search fades up. Closing runs it back
  // into the pill. (Rects are in screen points; the search modal covers the
  // whole screen, so its own layout uses the same ones.)
  const searchFrom = useSharedValue(null); // the pill: { x, y, width, height }
  const searchTo = useSharedValue(null);   // the field's place in the search screen
  const searchMorph = useSharedValue(0);   // 0 pill … 1 field
  const searchShow = useSharedValue(0);    // the rest of the search screen
  const searchStarted = useRef(false);
  const searchCloseTimer = useRef(null);
  useEffect(() => () => clearTimeout(searchCloseTimer.current), []);

  const openSearch = () => {
    if (isSearchActive) return;
    clearTimeout(searchCloseTimer.current);
    searchMorph.value = 0;
    searchShow.value = 0;
    searchTo.value = null;
    searchStarted.current = false;
    const pill = searchTipRef.current;
    if (!pill?.measureInWindow || reduceMotion) {
      searchFrom.value = null;
      setIsSearchActive(true);
      return;
    }
    pill.measureInWindow((x, y, width, height) => {
      searchFrom.value = width > 0 ? { x, y, width, height } : null;
      setIsSearchActive(true);
    });
  };

  // The field's place is known (first layout of the search screen): go.
  const onSearchFieldLayout = (e) => {
    const { x, y, width, height } = e.nativeEvent.layout;
    searchTo.value = { x, y, width, height };
    if (searchStarted.current) return;
    searchStarted.current = true;
    if (searchFrom.value) {
      searchMorph.value = withTiming(1, { duration: SEARCH_MORPH_MS, easing: SEARCH_MORPH_EASE });
      searchShow.value = withDelay(160, withTiming(1, { duration: 280, easing: REasing.out(REasing.cubic) }));
      setTimeout(() => searchInputRef.current?.focus(), SEARCH_MORPH_MS - 40);
    } else {
      searchMorph.value = 1;
      searchShow.value = withTiming(1, { duration: reduceMotion ? 0 : 200 });
      searchInputRef.current?.focus();
    }
  };

  /**
   * Close search. Animated back into the pill, unless `instant` (a result
   * was tapped and another screen is opening anyway).
   */
  const closeSearch = (options) => {
    const instant = options?.instant === true;
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    searchSeq.current += 1; // ignore a search still on its way
    const finish = () => {
      setIsSearchActive(false);
      setSearchQuery('');
      setSearchResults([]);
      setSearchedFor(null);
    };
    clearTimeout(searchCloseTimer.current);
    if (instant || !searchFrom.value || reduceMotion) {
      finish();
      return;
    }
    Keyboard.dismiss();
    searchShow.value = withTiming(0, { duration: 140 });
    searchMorph.value = withDelay(60, withTiming(0, { duration: SEARCH_MORPH_MS - 40, easing: SEARCH_MORPH_EASE }));
    searchCloseTimer.current = setTimeout(finish, SEARCH_MORPH_MS + 40);
  };

  const searchBackdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(searchMorph.value, [0, 0.55], [0, 1], 'clamp'),
  }));
  const searchContentStyle = useAnimatedStyle(() => ({
    opacity: searchShow.value,
    transform: [{ translateY: (1 - searchShow.value) * 14 }],
  }));
  const searchFieldStyle = useAnimatedStyle(() => {
    const to = searchTo.value;
    if (!to) return { opacity: 0 };
    const from = searchFrom.value || to;
    const t = searchMorph.value;
    return {
      opacity: 1,
      left: from.x + (to.x - from.x) * t,
      top: from.y + (to.y - from.y) * t,
      width: from.width + (to.width - from.width) * t,
      height: from.height + (to.height - from.height) * t,
    };
  });
  // The pill's hint hands over to the field's own placeholder.
  const searchGhostStyle = useAnimatedStyle(() => ({
    opacity: interpolate(searchMorph.value, [0, 0.45], [1, 0], 'clamp'),
  }));
  const searchInputStyle = useAnimatedStyle(() => ({
    opacity: interpolate(searchMorph.value, [0.4, 1], [0, 1], 'clamp'),
  }));

  // Search now; only the latest search's results are kept.
  const runSearch = async (query) => {
    const seq = ++searchSeq.current;
    setSearchedFor(null);
    const results = await searchPlaces(query);
    if (seq !== searchSeq.current) return;
    setSearchResults(results);
    setSearchedFor(query);
  };

  const handleSearch = (text) => {
    setSearchQuery(text);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    if (text.trim().length > 1) {
      // Debounced real-time search via Google Places
      setSearchedFor(null);
      searchTimeoutRef.current = setTimeout(() => runSearch(text.trim()), 300);
    } else {
      searchSeq.current += 1;
      setSearchResults([]);
      setSearchedFor(null);
    }
  };

  // The keyboard's Search button: stay on the search screen. Search right
  // away (no waiting for the typing pause) and put the keyboard away, so the
  // results, or "No results", are in view.
  const handleSearchSubmit = () => {
    const query = searchQuery.trim();
    Keyboard.dismiss();
    if (query.length < 2) return;
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    if (searchedFor !== query) runSearch(query);
  };

  // Persist a tapped place into recent searches (fire-and-forget). Its photo
  // is built from the placeId when the row renders, so nothing to look up.
  const persistRecentSearch = async (item) => {
    const updated = await addRecentSearch(item);
    setRecentSearches(updated);
  };

  // Open the destination detail screen for a place with a known placeId.
  const openDestination = (item) => {
    navigation.navigate('DestinationDetail', {
      placeId: item.placeId,
      name: item.name,
      secondary: item.secondary || '',
    });
  };

  // "See all" on Near You: the full list of places around you.
  const openNearbyAll = () => {
    navigation.navigate('NearbyPlaces', {
      coords: nearbyCoords,
      label: nearbyLabel,
      places: nearbyPlaces,
    });
  };

  // "Nearby" in the search sheet: the full list if we already know where you
  // are, otherwise ask for location (the Near You section then fills in).
  const handleNearbyTap = () => {
    closeSearch({ instant: true });
    if (nearbyCoords && !exploring) openNearbyAll();
    else useCurrentLocation();
  };

  const handleResultTap = (item) => {
    if (!item?.placeId) return;
    closeSearch({ instant: true });
    openDestination(item);
    // Save to recent searches in the background (don't block navigation).
    persistRecentSearch(item).catch(() => {});
  };

  const handleRecentSearchTap = (item) => {
    // Newer recent entries carry a placeId → open the destination directly.
    if (item && typeof item === 'object' && item.placeId) {
      closeSearch({ instant: true });
      openDestination(item);
      return;
    }
    // Older text-only entries: fall back to re-running the search.
    const query = typeof item === 'string' ? item : item.name;
    setSearchQuery(query);
    handleSearch(query);
  };

  // Tapping a (hardcoded) popular destination resolves its placeId from the
  // name — the same lookup a typed search uses — then opens the destination
  // detail/results screen, exactly like tapping a search result.
  const handlePopularTap = async (card) => {
    if (resolvingCardId) return; // ignore taps while one is in flight
    setResolvingCardId(card.id);
    try {
      const query = card.query || `${card.name}${card.country ? `, ${card.country}` : ''}`;
      const results = await searchPlaces(query);
      const match = results?.[0];
      if (!match?.placeId) return;
      const place = {
        placeId: match.placeId,
        name: match.name || card.name,
        secondary: match.secondary || card.country || '',
      };
      openDestination(place);
      persistRecentSearch(place).catch(() => {});
    } catch (e) {
      console.log('handlePopularTap error:', e);
    } finally {
      setResolvingCardId(null);
    }
  };

  // Popular destinations go round in a loop: the list holds three copies and
  // starts on the middle one. Whenever it settles in the first or last copy,
  // it jumps (invisibly: same card) to that card in the middle copy, so you
  // can swipe either way forever, and the auto-slide always moves forward.
  // Auto-slide: on to the next destination every few seconds. Pauses for a
  // while after you swipe, and while Home isn't in view or search is open.
  const popularRef = useRef(null);
  const popularPage = useRef(POPULAR_COUNT); // index in POPULAR_LOOP
  const popularPausedUntil = useRef(0);
  const homeFocused = useIsFocused();
  const jumpPopular = (page, animated) => {
    popularPage.current = page;
    popularRef.current?.scrollToOffset({ offset: page * POPULAR_STEP, animated });
  };
  // Back into the middle copy (same card) if it's in the first or last.
  const recenterPopular = () => {
    const p = popularPage.current;
    if (p < POPULAR_COUNT || p >= POPULAR_COUNT * 2) {
      jumpPopular((p % POPULAR_COUNT) + POPULAR_COUNT, false);
    }
  };
  useEffect(() => {
    if (!homeFocused || isSearchActive) return undefined;
    const timer = setInterval(() => {
      if (Date.now() < popularPausedUntil.current) return;
      recenterPopular();
      jumpPopular(popularPage.current + 1, true);
    }, POPULAR_AUTO_SLIDE_MS);
    return () => clearInterval(timer);
  }, [homeFocused, isSearchActive]); // eslint-disable-line react-hooks/exhaustive-deps
  const renderPlaceCard = ({ item }) => {
    const isResolving = resolvingCardId === item.id;
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.9}
        onPress={() => handlePopularTap(item)}
        disabled={!!resolvingCardId}
        accessibilityRole="button"
        accessibilityLabel={`Explore ${item.name}, ${item.country}`}
      >
        <Image source={{ uri: item.image }} style={styles.cardImage} contentFit="cover" transition={200} />
        {/* A soft fade at the bottom for the name (no hard bar). */}
        <LinearGradient
          colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.15)', 'rgba(0,0,0,0.65)']}
          locations={[0, 0.5, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.cardOverlay}>
          <Text style={styles.cardName} numberOfLines={1}>{item.name}</Text>
          <View style={styles.cardPlaceRow}>
            <Ionicons name="location" size={13} color="rgba(255,255,255,0.9)" />
            <Text style={styles.cardCountry} numberOfLines={1}>{item.country}</Text>
          </View>
        </View>
        {isResolving && (
          <View style={styles.cardLoadingOverlay}>
            <ActivityIndicator size="small" color={COLORS.white} />
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle="dark-content" />

      {/* Full Screen Search Modal */}
      <Modal
        visible={isSearchActive}
        animationType="none"
        transparent={true}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => closeSearch()}
      >
        <View style={[styles.searchModal, { paddingTop: insets.top + SIZES.spacing_sm }]}>
          {/* The page, fading in behind the growing field. */}
          <Reanimated.View style={[styles.searchBackdrop, searchBackdropStyle]} pointerEvents="none" />

          {/* Top bar: close button (top-left, Airbnb style) */}
          <Reanimated.View style={[styles.searchTopBar, searchContentStyle]}>
            <TouchableOpacity style={styles.searchCloseButton} onPress={() => closeSearch()} accessibilityLabel="Close search">
              <Ionicons name="close" size={22} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </Reanimated.View>

          {/* Big title */}
          <Reanimated.Text style={[styles.searchCardTitle, searchContentStyle]}>Where to?</Reanimated.Text>

          {/* The field's place; the field itself is drawn over it (it grows
              here from the Home pill). */}
          <View style={styles.searchFieldSlot} onLayout={onSearchFieldLayout} />

          {/* Suggestions / Results fill the rest of the screen */}
          <Reanimated.View style={[styles.searchSuggestions, searchContentStyle]}>
          <ScrollView
            style={styles.searchSuggestions}
            contentContainerStyle={styles.searchSuggestionsContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
              {/* Recent Searches */}
              {searchQuery.length === 0 && recentSearches.length > 0 && (
                <>
                  <View style={styles.suggestionsHeader}>
                    <Text style={styles.suggestionsTitle}>Recent searches</Text>
                    <TouchableOpacity onPress={clearRecentSearches}>
                      <Text style={styles.clearText}>Clear all</Text>
                    </TouchableOpacity>
                  </View>
                  {recentSearches.map((item, index) => (
                    <TouchableOpacity
                      key={index}
                      style={styles.suggestionItem}
                      onPress={() => handleRecentSearchTap(item)}
                    >
                      <View style={styles.suggestionIcon}>
                        <Ionicons name="time-outline" size={20} color={COLORS.textSecondary} />
                      </View>
                      <View style={styles.suggestionInfo}>
                        <Text style={styles.suggestionName}>{typeof item === 'string' ? item : item.name}</Text>
                        <Text style={styles.suggestionSub}>{typeof item === 'string' ? 'Recent search' : item.secondary || 'Recent search'}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </>
              )}

              {/* Suggested destinations when empty */}
              {searchQuery.length === 0 && recentSearches.length === 0 && (
                <>
                  <Text style={styles.suggestionsTitle}>Suggested destinations</Text>
                  <TouchableOpacity style={styles.suggestionItem} onPress={handleNearbyTap}>
                    <View style={[styles.suggestionIcon, { backgroundColor: 'rgba(63, 90, 115, 0.12)' }]}>
                      <Ionicons name="navigate" size={20} color={COLORS.primaryLight} />
                    </View>
                    <View style={styles.suggestionInfo}>
                      <Text style={styles.suggestionName}>Nearby</Text>
                      <Text style={styles.suggestionSub}>Find what's around you</Text>
                    </View>
                  </TouchableOpacity>
                </>
              )}

              {/* Search Results */}
              {searchResults.length > 0 && (
                <>
                  <Text style={styles.suggestionsTitle}>Destinations</Text>
                  {searchResults.map((item) => (
                    <TouchableOpacity key={item.placeId} style={styles.suggestionItem} onPress={() => handleResultTap(item)}>
                      <View style={styles.suggestionIcon}>
                        <Ionicons name="location-outline" size={20} color={COLORS.accent} />
                      </View>
                      <View style={styles.suggestionInfo}>
                        <Text style={styles.suggestionName}>{item.name}</Text>
                        <Text style={styles.suggestionSub} numberOfLines={1}>{item.secondary}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                  <GoogleMapsText />
                </>
              )}

              {/* Searching… / No results (only after a search came back empty) */}
              {searchQuery.trim().length > 1 && searchResults.length === 0 && searchedFor === null && (
                <View style={styles.noResults}>
                  <ActivityIndicator size="small" color={COLORS.accent} />
                </View>
              )}
              {searchQuery.trim().length > 1 && searchResults.length === 0 && searchedFor === searchQuery.trim() && (
                <View style={styles.noResults}>
                  <Ionicons name="search-outline" size={36} color={COLORS.textMuted} />
                  <Text style={styles.noResultsTitle}>No results found</Text>
                  <Text style={styles.noResultsText}>
                    Nothing matches "{searchQuery.trim()}". Check the spelling or try a city, region or country.
                  </Text>
                </View>
              )}
            </ScrollView>
          </Reanimated.View>

          {/* The search field: grows out of the Home pill into its place. */}
          <Reanimated.View style={[styles.searchInputContainer, searchFieldStyle]}>
            <Ionicons name="search" size={20} color={COLORS.textPrimary} />
            <View style={styles.searchInputArea}>
              {/* The pill's hint, fading out as the field takes over. */}
              <Reanimated.Text style={[styles.searchGhostHint, searchGhostStyle]} numberOfLines={1} pointerEvents="none">
                {SEARCH_HINTS[hintStep.current] || SEARCH_HINTS[0]}
              </Reanimated.Text>
              <Reanimated.View style={[styles.searchInputFade, searchInputStyle]}>
                {/* Our own placeholder, laid out like the hint above: the
                    input's built-in one sits lower on iPhone, so the words
                    dropped as the field opened. */}
                {searchQuery.length === 0 && (
                  <Text style={styles.searchPlaceholder} numberOfLines={1} pointerEvents="none">
                    Search destinations
                  </Text>
                )}
                <TextInput
                  ref={searchInputRef}
                  style={styles.searchInput}
                  accessibilityLabel="Search destinations"
                  value={searchQuery}
                  onChangeText={handleSearch}
                  onSubmitEditing={handleSearchSubmit}
                  returnKeyType="search"
                />
              </Reanimated.View>
            </View>
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => { setSearchQuery(''); setSearchResults([]); }} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
              </TouchableOpacity>
            )}
          </Reanimated.View>
        </View>
      </Modal>

      {/* Main Content - starts below the floating header, scrolls up behind it.
          Android: wrapped as the blur target for the header's glass. */}
      <BlurTargetView ref={homeBlurTarget} style={styles.scrollView} collapsable={false}>
      {/* The page: a soft slate-to-white wash from top to bottom (stays put
          while the content scrolls over it). Inside the blur target so the
          Android header glass blurs it too: outside, the glass had nothing
          behind it at the top and flashed white in dark mode. */}
      <LinearGradient colors={isDark ? PAGE_GRADIENT_DARK : PAGE_GRADIENT} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={{ paddingTop: headerHeight || insets.top + 80 }}
        showsVerticalScrollIndicator={false}
        onScroll={handleContentScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refreshHome}
            tintColor={COLORS.accent}
            colors={[COLORS.accent]}
            progressViewOffset={headerHeight || insets.top + 80}
          />
        )}
      >
        {/* Popular Destinations */}
        <View style={[styles.section, styles.sectionFirst]}>
          <Text style={styles.sectionTitle}>Popular destinations</Text>
          <FlatList
            ref={popularRef}
            onScrollBeginDrag={() => { popularPausedUntil.current = Date.now() + POPULAR_PAUSE_MS; }}
            data={POPULAR_LOOP}
            renderItem={renderPlaceCard}
            keyExtractor={(item) => item.loopKey}
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={POPULAR_STEP}
            decelerationRate="fast"
            contentContainerStyle={styles.cardsContainer}
            // Start on the middle copy, with every card ready (there are few).
            contentOffset={{ x: POPULAR_COUNT * POPULAR_STEP, y: 0 }}
            initialNumToRender={POPULAR_LOOP.length}
            windowSize={POPULAR_LOOP.length}
            onLayout={() => {
              // In case contentOffset was ignored (some Android versions).
              if (popularPage.current === POPULAR_COUNT) jumpPopular(POPULAR_COUNT, false);
            }}
            scrollEventThrottle={32}
            onScroll={(e) => {
              popularPage.current = Math.round(e.nativeEvent.contentOffset.x / POPULAR_STEP);
            }}
            // After a swipe settles: back into the middle copy if needed.
            onMomentumScrollEnd={(e) => {
              popularPage.current = Math.round(e.nativeEvent.contentOffset.x / POPULAR_STEP);
              recenterPopular();
            }}
          />
        </View>

        {/* Things to do nearby (Viator), right under Popular destinations, when
            there's no trip coming up (with one, they sit under its card). */}
        {!tourStop && toursRow}

        {/* One row for your next trip and the unfinished ones (swipe between
            them). */}
        {isAuthenticated && (
          <UnfinishedTripCard
            navigation={navigation}
            style={styles.unfinishedTrip}
            upcoming={tripLine ? {
              bold: tripLine.bold,
              rest: tripLine.rest,
              details: tripDetails,
              label: `${tripLine.text}${tripDetails ? `, ${tripDetails}` : ''}. Open trip`,
              onPress: openHeadlineTrip,
            } : undefined}
          />
        )}


        {/* Tours and tickets for your upcoming / ongoing trip, right under its card. */}
        {!!tourStop && toursRow}

        {/* Trip ideas: Wayraa's plans, every day planned, to look at and follow. */}
        {!!readyMade.length && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={styles.communityHeading}>
                <Text style={styles.sectionHeaderTitle}>Trip ideas</Text>
                <Text style={styles.communitySub}>Day-by-day plans you can make your own</Text>
              </View>
            </View>
            {/* Eight, the ones good this month first; the rest in "See all". */}
            <TripIdeas
              trips={readyMade}
              navigation={navigation}
              limit={8}
              onSeeAll={() => navigation.navigate('TripIdeas', { trips: readyMade })}
            />
          </View>
        )}

        {/* From the community: real travellers' stories, early on the page. */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.communityHeading}>
              <Text style={styles.sectionHeaderTitle}>From the community</Text>
              <Text style={styles.communitySub}>Real trips from Wayraa travellers</Text>
            </View>
            <TouchableOpacity
              onPress={() => navigation.navigate('Community', { screen: 'CommunityHome' })}
              accessibilityRole="button"
              accessibilityLabel="See all community stories"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.seeAllText}>See all</Text>
            </TouchableOpacity>
          </View>
          <CommunityHighlights journals={journals} loading={journalsLoading} navigation={navigation} />
        </View>

        {/* Near You */}
        <View style={styles.section} onLayout={onNearbyLayout}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionHeaderTitle, styles.nearbyTitle]} numberOfLines={1}>
              {exploring ? `Around ${exploring.name}` : 'Near you'}
              {!exploring && nearbyLabel ? <Text style={styles.sectionTitleSub}>{`  ·  ${nearbyLabel}`}</Text> : null}
            </Text>
            {nearbyPlaces.length > 0 && (
              <TouchableOpacity
                onPress={openNearbyAll}
                accessibilityRole="button"
                accessibilityLabel="See all places near you"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.seeAllText}>See all</Text>
              </TouchableOpacity>
            )}
          </View>
          {nearbyPlaces.length > 0 && !nearbyReached ? (
            <NearbyRowSkeleton />
          ) : nearbyPlaces.length > 0 ? (
            <FlatList
              data={[...nearbyPlaces.slice(0, HOME_NEARBY), { id: 'show-all', isShowAll: true }]}
              keyExtractor={(item) => item.placeId || item.id}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.cardsContainer}
              // Only the cards on screen are drawn: the others' photos load as
              // you swipe to them.
              initialNumToRender={2}
              maxToRenderPerBatch={1}
              windowSize={1.2}
              getItemLayout={(_, index) => ({
                length: NEARBY_CARD_WIDTH,
                offset: SIZES.spacing_lg + index * (NEARBY_CARD_WIDTH + CARD_GAP),
                index,
              })}
              renderItem={({ item }) => {
                if (item.isShowAll) {
                  return (
                    <TouchableOpacity
                      style={styles.showAllCard}
                      onPress={openNearbyAll}
                      activeOpacity={0.9}
                      accessibilityRole="button"
                      accessibilityLabel="See all places near you"
                    >
                      <LinearGradient
                        colors={[COLORS.accentDeep, COLORS.primary]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={StyleSheet.absoluteFill}
                      />
                      <View style={styles.showAllBody}>
                        <View style={styles.showAllArrow}>
                          <Ionicons name="arrow-forward" size={20} color={COLORS.primary} />
                        </View>
                        <Text style={styles.showAllText}>See all</Text>
                        <Text style={styles.showAllSub} numberOfLines={2}>
                          {nearbyLabel ? `Places around ${nearbyLabel}` : 'More places near you'}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                }
                return (
                  <NearbyPlaceCard
                    place={item}
                    onPress={() => navigation.navigate('PlaceDetail', {
                      placeId: item.placeId,
                      name: item.name,
                      vicinity: item.vicinity,
                      photoUrl: item.photoUrl,
                      rating: item.rating,
                    })}
                  />
                );
              }}
            />
          ) : nearbyLoading ? (
            <NearbyRowSkeleton />
          ) : (
            <TouchableOpacity style={styles.locationCard} onPress={loadNearbyPlaces}>
              <Ionicons name="location-outline" size={24} color={COLORS.accent} />
              <View style={styles.locationCardContent}>
                <Text style={styles.locationCardTitle}>{locationDenied ? 'Location Denied' : 'Enable Location'}</Text>
                <Text style={styles.locationCardSubtitle}>
                  {locationBlocked
                    ? 'Tap to open Settings and allow location'
                    : locationDenied
                      ? 'Tap to allow location access'
                      : 'Find destinations near you'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}
          {nearbyPlaces.length > 0 && <GoogleMapsLogo style={styles.googleLogo} />}
        </View>

        {/* Explore by Category */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Explore by Category</Text>
          <View style={styles.categoryGrid}>
            {CATEGORIES.slice(0, 4).map((category) => (
              <TouchableOpacity
                key={category.id}
                style={styles.categoryCard}
                activeOpacity={0.85}
                onPress={() =>
                  navigation.navigate('CategoryResults', {
                    theme: category.theme,
                    title: category.name,
                    // Exploring a city: its "near you" row is around that city.
                    near: exploring ? { lat: exploring.lat, lng: exploring.lng, label: exploring.name } : undefined,
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={`Explore ${category.name}`}
              >
                <Image source={{ uri: category.image }} style={styles.categoryImage} />
                <View style={styles.categoryOverlay}>
                  <Text style={styles.categoryName}>{category.name}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Your trips (signed in). Placed lower on the page so it has finished
            loading by the time the user scrolls to it. */}
        {isAuthenticated && !tripsLoaded && activeTrips.length === 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Your trips</Text>
            <NextTripCardSkeleton />
          </View>
        )}
        {activeTrips.length > 0 && (
          <View style={styles.section} onLayout={onTripsLayout}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderTitle}>Your trips</Text>
              {activeTrips.length > HOME_TRIPS && (
                <TouchableOpacity
                  onPress={() => navigation.getParent()?.navigate('MyTrips', { screen: 'MyTripsHome' })}
                  accessibilityRole="button"
                  accessibilityLabel="See all your trips"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.seeAllText}>See all</Text>
                </TouchableOpacity>
              )}
            </View>
            <NextTripCarousel
              trips={activeTrips.slice(0, HOME_TRIPS)}
              getImageUri={(trip) =>
                placePhotoUrl(trip.primaryPlaceId)
                || normalizePhotoUrl(trip.coverPhotoUrl)
              }
              onPressTrip={openTrip}
              loadPhotos={tripsReached}
            />
          </View>
        )}

        {/* Recently Explored (only if there is history) */}
        {recentSearches.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderTitle}>Recently explored</Text>
              <TouchableOpacity
                onPress={clearRecentSearches}
                accessibilityRole="button"
                accessibilityLabel="Clear recently explored"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.seeAllText}>Clear</Text>
              </TouchableOpacity>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tileRow}
            >
              {recentSearches.slice(0, 8).map((item, index) => {
                const entry = typeof item === 'string' ? { name: item } : item;
                return (
                  <RecentPlaceTicket
                    index={index}
                    key={entry.placeId || `${entry.name}-${index}`}
                    title={entry.name}
                    subtitle={entry.secondary}
                    onPress={() => {
                      if (entry.placeId) {
                        openDestination(entry);
                      } else {
                        openSearch();
                        setTimeout(() => handleRecentSearchTap(item), 150);
                      }
                    }}
                  />
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* From your favourites (signed in, only if there are any) */}
        {isAuthenticated && !favsLoaded && favourites.length === 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderTitle}>From your favourites</Text>
            </View>
            <TileRowSkeleton label="Loading your favourites" />
          </View>
        )}
        {favourites.length > 0 && (
          <View style={styles.section} onLayout={(e) => { favsTop.current = e.nativeEvent.layout.y; }}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderTitle}>From your favourites</Text>
              <TouchableOpacity
                onPress={() => navigation.getParent()?.navigate('Favorites')}
                accessibilityRole="button"
                accessibilityLabel="See all favourites"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.seeAllText}>See all</Text>
              </TouchableOpacity>
            </View>
            {/* Only the tiles on screen are drawn, so the others' photos load
                as you swipe to them. */}
            {favsReached ? (
              <FlatList
                horizontal
                data={favourites}
                keyExtractor={(fav) => fav.placeId}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.tileRow}
                getItemLayout={(_, index) => ({
                  length: PLACE_TILE_WIDTH,
                  offset: SIZES.spacing_lg + index * (PLACE_TILE_WIDTH + TILE_GAP),
                  index,
                })}
                initialNumToRender={3}
                maxToRenderPerBatch={1}
                windowSize={1.2}
                renderItem={({ item: fav }) => (
                  <PlaceTile
                    title={fav.placeName}
                    subtitle={fav.vicinity}
                    imageUri={placePhotoUrl(fav.placeId) || normalizePhotoUrl(fav.photoUrl)}
                    rating={fav.rating}
                    onPress={() => openFavourite(fav)}
                  />
                )}
              />
            ) : (
              <TileRowSkeleton label="Loading your favourites" />
            )}
          </View>
        )}

        {/* Bottom spacing */}
        <View style={{ height: 100 }} />
      </ScrollView>
      </BlurTargetView>

      {/* Header: open, straight on the frost page (no panel or shadow). The
          greeting scrolls away; the search pill stays pinned at the top, with
          a hairline under it once the page has scrolled. Rendered after the
          ScrollView so it floats on top. */}
      <View
        style={styles.searchContainer}
        // The header keeps its full size while collapsed (its parts slide up
        // instead), so the empty space under the bar must let touches through.
        pointerEvents="box-none"
        onLayout={(e) => {
          // Only capture the EXPANDED height (ignore shrinking frames while
          // collapsing) so the content's top padding stays stable and doesn't
          // jump during the animation.
          if (!headerCollapsed) {
            const h = e.nativeEvent.layout.height;
            setHeaderHeight((prev) => (h > prev ? h : prev));
          }
        }}
      >
        {/* Frosted glass once the page scrolls: the content passing under is
            blurred, with a light white wash so the text stays readable.
            Rounded at the bottom whenever it shows, so there's never a
            square-cornered panel while the header is still collapsing. */}
        {glassMounted && (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.headerGlassRound,
              { overflow: 'hidden', transform: [{ translateY: collapseShift }] },
            ]}
          >
            {headerBlur && (
              <AnimatedBlurView
                // iPhone: a heavier blur so the cards passing under turn to
                // soft colour instead of staying readable.
                animatedProps={glassBlurProps}
                intensity={0}
                tint={isDark ? 'dark' : 'light'}
                style={StyleSheet.absoluteFill}
                blurTarget={Platform.OS === 'android' ? homeBlurTarget : undefined}
                blurMethod={Platform.OS === 'android' ? ANDROID_BLUR_METHOD : undefined}
              />
            )}
            {/* The wash and the edge fade with the blur. */}
            <Reanimated.View
              style={[
                StyleSheet.absoluteFill,
                styles.headerGlass,
                styles.headerGlassRound,
                styles.headerGlassFill,
                !headerBlur && styles.headerGlassFillDense,
                glassFadeStyle,
              ]}
            />
          </Animated.View>
        )}

        {/* The light bulb, hanging from the top edge beside the bell: pull it
            (or tap) for dark / light mode. Stays as the header collapses. */}
        <LightBulbCord
          cord={insets.top + 20}
          // Up out of sight while you scroll down, back when you scroll up
          // (with the tab bar).
          hidden={bottomBarHidden}
          style={{ right: isAuthenticated ? SIZES.spacing_lg + 36 + 4 : SIZES.spacing_lg - 6 }}
        />

        {/* Foreground content (greeting, next trip, search). */}
        <View style={[styles.headerForeground, { paddingTop: insets.top + SIZES.spacing_base }]} pointerEvents="box-none">
          {/* Top bar, always shown (also once scrolled): your location, your
              next trip and your profile. */}
          <View style={styles.greetingRow}>
            {/* Your location (your profile and Settings are in the Profile tab). */}
            <TouchableOpacity
              style={styles.locationWrap}
              onPress={() => setLocationSheetOpen(true)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={exploring
                ? `Exploring ${exploring.name}. Change location`
                : `Your location${nearbyLabel ? `, ${nearbyLabel}` : ''}. Change location`}
            >
              {/* One unit: the pin centred on both lines, the two lines starting
                  on the same edge, and the ▾ for the whole thing at the end. */}
              <Ionicons name={exploring ? 'compass' : 'location'} size={20} color={COLORS.primaryLight} />
              <View style={styles.locationText}>
                <Text style={styles.locationKicker}>{exploring ? 'Exploring' : 'Your location'}</Text>
                <Text style={styles.locationName} numberOfLines={1}>
                  {exploring ? exploring.name : (nearbyLabel || (locationDenied ? 'Turn on location' : 'Finding you…'))}
                </Text>
              </View>
              <Ionicons name="chevron-down" size={16} color={COLORS.textSecondary} style={styles.locationChevron} />
            </TouchableOpacity>
            <View style={styles.headerActions}>
              {/* Room for the light bulb that hangs here (below). */}
              <View style={styles.bulbRoom} />
              {/* Bell: your notifications, with the unread count (9+ past nine). */}
              {isAuthenticated && (
                <TouchableOpacity
                  ref={bellTipRef}
                  style={styles.bellButton}
                  onPress={() => navigation.navigate('Notifications')}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={unreadNotifications
                    ? `Notifications, ${unreadNotifications} unread`
                    : 'Notifications'}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Ionicons name="notifications-outline" size={23} color={COLORS.textSecondary} />
                  {unreadNotifications > 0 && (
                    <View style={styles.bellBadge}>
                      <Text style={styles.bellBadgeText} allowFontScaling={false}>
                        {unreadNotifications > 9 ? '9+' : unreadNotifications}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* The question, which slides away on scroll down (the rows above
              and below stay). */}
          {/* Its box keeps its size; the question fades and lifts away while the
              search row slides up over its place (collapseShift). The text is
              absolutely placed at full size, so it keeps its two lines. */}
          <Animated.View
            pointerEvents="none"
            style={{
              opacity: headerAnim.interpolate({ inputRange: [0, 0.6], outputRange: [1, 0], extrapolate: 'clamp' }),
              height: headlineHeight,
              marginBottom: SIZES.spacing_xs,
            }}
          >
            <Animated.View
              style={[
                styles.headlineBox,
                { transform: [{ translateY: headerAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) }] },
              ]}
              onLayout={(e) => {
                const h = Math.ceil(e.nativeEvent.layout.height);
                if (h > 0 && h !== headlineHeight) setHeadlineHeight(h);
              }}
            >
              {/* The question: "Hi Prabhat, where do you want to go today?" */}
              <Text style={styles.headline} accessibilityRole="header">
                Hi <Text style={styles.headlineName}>{(isAuthenticated && firstName) || 'traveller'}</Text>, where do you want to go today?
              </Text>
            </Animated.View>
          </Animated.View>

          {/* Search row: slim pill and New trip (pinned). */}
          <Animated.View style={[styles.searchRow, { transform: [{ translateY: collapseShift }] }]}>
            <Animated.View style={[styles.homeSearchWrap, { opacity: isSearchActive ? 0 : 1, transform: [{ scale: searchPress }] }]}>
              <TouchableOpacity
                ref={searchTipRef}
                style={styles.homeSearchBar}
                activeOpacity={1}
                onPressIn={() => pressSearch(true)}
                onPressOut={() => pressSearch(false)}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  openSearch();
                }}
                accessibilityRole="search"
                accessibilityLabel="Search destinations, stays and more"
              >
                <Animated.View
                  style={{
                    transform: [{
                      rotate: searchTilt.interpolate({ inputRange: [-1, 1], outputRange: ['-16deg', '16deg'] }),
                    }],
                  }}
                >
                  <Ionicons name="search" size={19} color={COLORS.primaryLight} />
                </Animated.View>
                {/* The hint rolls: clipped to the pill's middle line. */}
                <View style={styles.searchHintClip}>
                  {SEARCH_HINTS.map((hint, i) => (
                    // Each hint centred in its own full-height box; the box moves.
                    <Animated.View key={hint} style={[styles.searchHintSlot, hintStyle(i)]}>
                      <Text style={styles.searchHint} numberOfLines={1}>{hint}</Text>
                    </Animated.View>
                  ))}
                </View>
              </TouchableOpacity>
            </Animated.View>
            {/* Plan a new trip: always one tap away (pinned with the search).
                Create trip opens with a destination to search for. */}
            <TouchableOpacity
              style={styles.newTripButton}
              onPress={() => navigation.navigate('CreateTrip')}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Plan a new trip"
              hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            >
              <Ionicons name="add" size={18} color={COLORS.white} />
              <Text style={styles.newTripText}>New trip</Text>
            </TouchableOpacity>
          </Animated.View>

        </View>
      </View>

      <RankCelebration
        level={celebrateLevel}
        onClose={dismissCelebration}
        onSeeJourney={() => { dismissCelebration(); navigation.navigate('Profile', { screen: 'ProfileHome' }); }}
      />

      <LocationSheet
        visible={locationSheetOpen}
        currentLabel={gpsLabel}
        exploring={exploring}
        onUseCurrent={useCurrentLocation}
        onPickCity={exploreCity}
        onClose={() => setLocationSheetOpen(false)}
      />

      {/* iPhone: the refresh spinner, below the header (see RefreshSpinner). */}
      <RefreshSpinner refreshing={refreshing} top={headerHeight || insets.top + 80} />
    </SafeAreaView>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm, // alpine frost (60%), under the gradient
  },
  scrollView: {
    flex: 1,
  },
  // NOTE: the ScrollView's top padding is applied inline (insets.top + header
  // height) so content starts below the floating header but can still scroll
  // up behind the transparent pill/circle.

  // Header bar: a solid panel anchored to the top (covers the status-bar area
  // too) with rounded bottom corners, holding the search bar + profile icon so
  // they don't look like they're floating over the content.
  searchContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    // See-through while open, so the page's gradient runs behind it.
    backgroundColor: 'transparent',
  },
  // The frosted glass behind the header (once scrolled).
  headerGlass: {
    overflow: 'hidden',
    // A thin slate edge marks where the glass ends (no shadow: on a
    // see-through panel iOS would draw it around the text too).
    borderBottomWidth: 1,
    borderColor: isDark ? 'rgba(74, 94, 112, 0.5)' : 'rgba(63, 90, 115, 0.14)',
  },
  headerGlassRound: {
    borderBottomLeftRadius: 40,
    borderBottomRightRadius: 40,
  },
  headerGlassFill: {
    // Over a real blur (iPhone, Android 12+), a light wash keeps it bright:
    // Android's blur lets dark photos through more, so it gets a little more.
    backgroundColor: isDark
      ? (Platform.OS === 'ios' ? 'rgba(14, 21, 27, 0.55)' : 'rgba(14, 21, 27, 0.62)')
      : (Platform.OS === 'ios' ? 'rgba(238, 243, 247, 0.68)' : 'rgba(246, 248, 250, 0.7)'),
  },
  // Android 11 and older: no blur, so a denser frost keeps what's behind soft.
  headerGlassFillDense: {
    backgroundColor: isDark ? 'rgba(14, 21, 27, 0.94)' : 'rgba(246, 248, 250, 0.94)',
  },
  // Carries the header's padding.
  headerForeground: {
    paddingTop: 0,
    paddingHorizontal: SIZES.spacing_lg,
    // The same space under the search row as between the two rows.
    paddingBottom: SIZES.spacing_base,
  },
  // Greeting row: greeting text + profile avatar.
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    // Holds the height the avatar used to give it, so nothing below moves.
    minHeight: 44,
  },
  locationWrap: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  locationChevron: {
    marginLeft: -2,
  },
  // The bell, pushed to the right end of the top bar.
  headerActions: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  bulbRoom: {
    width: 40,
  },
  bellButton: {
    width: 36,
    height: 42,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Sits on the bell's top-right shoulder; a pill that widens for "9+".
  bellBadge: {
    position: 'absolute',
    top: 5,
    left: 18,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: COLORS.accent,
    borderWidth: 1.5,
    borderColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bellBadgeText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 10,
    lineHeight: 13,
    color: COLORS.white,
    includeFontPadding: false,
    textAlign: 'center',
  },
  locationText: {
    flexShrink: 1,
  },
  locationKicker: {
    fontSize: 12,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  // The header's lead now (your profile moved to its tab): a size up.
  locationName: {
    marginTop: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  // Absolutely placed in its folding box: always laid out at full size.
  headlineBox: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  headline: {
    marginTop: SIZES.spacing_base,
    fontSize: 24,
    lineHeight: 32,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  headlineName: {
    fontFamily: 'Poppins_700Bold',
    includeFontPadding: false,
  },
  // Search row: slim pill + New trip.
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // Always a gap under the top bar, also once the question has folded away.
    marginTop: SIZES.spacing_base,
  },
  // Slim one-line search pill.
  // Same search pill as the destination page: soft grey fill, no shadow.
  // White pill on the blue wash, with a light blue outline.
  homeSearchWrap: {
    flex: 1,
  },
  homeSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_full,
    // A soft lift off the frost page.
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
    paddingHorizontal: SIZES.spacing_base,
    gap: SIZES.spacing_sm,
  },
  // As tall as the pill, so each hint centres exactly where the plain text did.
  searchHintClip: {
    flex: 1,
    alignSelf: 'stretch',
    overflow: 'hidden',
  },
  searchHintSlot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    justifyContent: 'center',
  },
  searchHint: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  // Greeting subline about the next trip (tappable).
  // Next trip: a light orange pill.
  // Plan a new trip: round orange + beside the search pill.
  newTripButton: {
    flexDirection: 'row',
    gap: 2,
    height: 48,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 24,
    marginLeft: SIZES.spacing_sm,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.accent,
    shadowColor: COLORS.accent,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  newTripText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  // Nearby detected location chip (plain text).
  sectionTitleSub: {
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  // Profile circle.


  // Full Screen Search Modal
  // Full-screen search sheet (Airbnb style): opaque, fills the whole screen.
  searchModal: {
    ...StyleSheet.absoluteFill,
    flex: 1,
    paddingHorizontal: SIZES.spacing_lg,
  },
  searchBackdrop: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: COLORS.surface,
  },
  // Where the field lands (it's drawn over this, absolutely).
  searchFieldSlot: {
    height: SEARCH_FIELD_H,
    marginBottom: SIZES.spacing_lg,
  },
  searchInputArea: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    marginLeft: SIZES.spacing_md,
  },
  searchGhostHint: {
    position: 'absolute',
    left: 0,
    right: 0,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  searchInputFade: {
    flex: 1,
    justifyContent: 'center',
  },
  searchPlaceholder: {
    position: 'absolute',
    // A hair in from the input's edge, so the blinking cursor sits just
    // before the words instead of over the first letter.
    left: 3,
    right: 0,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  // Top bar holding the close button (top-left).
  searchTopBar: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    marginBottom: SIZES.spacing_lg,
  },
  searchCloseButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  // Big bold heading like "Where to?".
  searchCardTitle: {
    fontSize: 32,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    marginBottom: SIZES.spacing_lg,
    includeFontPadding: false,
  },
  // Rounded search field — same medium size as the home search bar so the two
  // match. (Slightly smaller than the previous large modal field.)
  searchInputContainer: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: SIZES.radius_full,
    paddingHorizontal: SIZES.spacing_base,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 4,
  },
  searchInput: {
    flex: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    paddingVertical: 0,
    paddingHorizontal: 0, // Android pads inputs by default; keep the cursor at the edge
    outlineStyle: 'none',
    includeFontPadding: false,
  },

  // Suggestions/results fill the remaining screen height.
  searchSuggestions: {
    flex: 1,
  },
  searchSuggestionsContent: {
    paddingBottom: SIZES.spacing_xl * 2,
  },
  suggestionsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SIZES.spacing_md,
  },
  suggestionsTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    marginBottom: SIZES.spacing_sm,
    includeFontPadding: false,
  },
  clearText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SIZES.spacing_md,
    gap: SIZES.spacing_md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  suggestionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.sand,
    justifyContent: 'center',
    alignItems: 'center',
  },
  suggestionInfo: {
    flex: 1,
  },
  suggestionName: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  suggestionSub: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  noResults: {
    paddingVertical: SIZES.spacing_xl,
    paddingHorizontal: SIZES.spacing_lg,
    alignItems: 'center',
    gap: SIZES.spacing_xs,
  },
  noResultsTitle: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  noResultsText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    textAlign: 'center',
    includeFontPadding: false,
  },

  unfinishedTrip: {
    marginHorizontal: SIZES.spacing_lg,
    marginTop: SIZES.spacing_md,
  },
  section: {
    marginTop: SIZES.spacing_lg,
  },
  // First section sits close under the header.
  sectionFirst: {
    marginTop: SIZES.spacing_md,
  },
  communityHeading: {
    flex: 1,
    minWidth: 0,
  },
  communitySub: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_base,
  },
  // Same look as sectionTitle (the row adds its own side padding).
  toursTitle: {
    fontSize: SIZES.lg + 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    marginBottom: SIZES.spacing_base,
    includeFontPadding: false,
  },
  sectionTitle: {
    fontSize: SIZES.lg + 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    paddingHorizontal: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_base,
    includeFontPadding: false,
  },
  // A long city name shortens, so "See all" always fits.
  nearbyTitle: {
    flex: 1,
    marginRight: SIZES.spacing_md,
  },
  seeAllText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  sectionHeaderTitle: {
    fontSize: SIZES.lg + 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },

  // Horizontal rows: recently explored, favourites
  googleLogo: {
    marginLeft: SIZES.spacing_lg,
  },
  tileRow: {
    paddingHorizontal: SIZES.spacing_lg,
    gap: TILE_GAP,
  },

  // Cards
  cardsContainer: {
    paddingLeft: SIZES.spacing_lg,
    // Room after the last card, so it can snap to the left edge like the others.
    paddingRight: SCREEN_WIDTH - SIZES.spacing_lg - CARD_WIDTH,
    gap: CARD_GAP,
  },
  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: COLORS.sand,
  },
  cardImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  cardOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: SIZES.spacing_base,
  },
  cardPlaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  cardLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardCountry: {
    flexShrink: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.9)',
    includeFontPadding: false,
  },
  cardName: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  cardRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_xs,
  },
  ratingIcon: {
    fontSize: 13,
  },
  ratingValue: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  reviewCount: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.7)',
    marginLeft: SIZES.spacing_xs,
    includeFontPadding: false,
  },

  // Categories
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: SIZES.spacing_lg,
    gap: 12,
  },
  categoryCard: {
    // Use flex-basis so two cards always sit side by side regardless of the
    // actual viewport width (fixes web/responsive-emulator stacking issue).
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '47%',
    minWidth: 0,
    maxWidth: '48%',
    height: 120,
    borderRadius: SIZES.radius_md,
    overflow: 'hidden',
  },
  categoryImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  categoryOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: SIZES.spacing_base,
  },
  categoryIcon: {
    fontSize: 28,
    marginBottom: SIZES.spacing_xs,
  },
  categoryName: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },

  // Location Card
  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: SIZES.spacing_lg,
    padding: SIZES.spacing_base,
    backgroundColor: COLORS.sand,
    borderRadius: SIZES.radius_md,
    gap: SIZES.spacing_md,
  },
  locationCardContent: {
    flex: 1,
  },
  locationCardTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  locationCardSubtitle: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  // "See all" card at the end of Near You: same height and corners as the
  // place cards, a photo mosaic under a navy wash.
  showAllCard: {
    width: 150,
    height: NEARBY_CARD_HEIGHT,
    borderRadius: SIZES.radius_lg,
    overflow: 'hidden',
    backgroundColor: COLORS.primaryFill,
  },
  showAllBody: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SIZES.spacing_md,
  },
  showAllArrow: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    marginBottom: SIZES.spacing_sm,
  },
  showAllText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  showAllSub: {
    marginTop: 2,
    textAlign: 'center',
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.85)',
    includeFontPadding: false,
  },

  // Journals

  // Bottom Nav
}));
