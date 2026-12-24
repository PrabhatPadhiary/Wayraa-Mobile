import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  ScrollView,
  RefreshControl,
  Animated,
  Easing,
  Dimensions,
  ActivityIndicator,
  BackHandler,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useReducedMotion } from 'react-native-reanimated';
import { ArrivalGlow } from '../components/Motion';
import GoogleMapsLogo from '../components/GoogleMapsLogo';
import RatingRow from '../components/RatingRow';
import { SIZES, TRIP_HERO_HEIGHT } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { SignInPrompt, TripDetailSkeleton, TripMap, DestinationSheet, ChecklistTab, BudgetTab, ItineraryTab, ScreenHeader, EditTripSheet, TravellersSheet, TripDatesSheet } from '../components';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import TripHero from '../components/TripHero';
import AnnouncementsCard from '../components/AnnouncementsCard';
import PollsCard from '../components/PollsCard';
import AgencyTripCard from '../components/AgencyTripCard';
import PackageCard from '../components/PackageCard';
import PackageSheet from '../components/PackageSheet';
import AgencyTripHeader from '../components/AgencyTripHeader';
import BeforeYouGoCard from '../components/BeforeYouGoCard';
import StopMenu from '../components/StopMenu';
import { isStay, stayNights } from '../utils/stays';
import { confirmDeleteTrip, confirmLeaveTrip } from '../utils/tripActions';
import { useBottomBar } from '../context/BottomBarContext';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import useAuth from '../hooks/useAuth';
import {
  getTripById,
  getExpenses,
  getItinerary,
  getTripWeather,
  peekTripWeather,
  peekExpenses,
  peekItinerary,
  getStoredUser,
  getShareLinks,
  peekShareLinks,
  deleteTripInBackground,
  leaveTrip,
  getBalances,
  peekBalances,
  forgetTrip,
  emitTripsChanged,
  peekMyTrips,
  addTripDestination,
  removeTripPlace,
  setTripPlaceCategory,
  removeTripDestination,
  updateDestinationDates,
  setPrimaryDestination,
  AuthRequiredError,
  peekTrip,
  getMyAgency,
  setAgencyTrip,
  homeTabName,
} from '../services';
import { setCache, CacheKeys } from '../services/cache';
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import { formatDateRange, dayCount, daysUntil, formatDay } from '../utils/tripDates';
import { areaFromAddress, formatCentreDistance, cityCentre } from '../utils/address';
import { summarizePlan, nightsLabel } from '../utils/planSummary';
import { tripDays, ITINERARY_CATEGORY, isoToDay as itinDay, todayDay as itinToday, dayLabel as itinDayLabel, compareByTime, distanceKm } from '../utils/itinerary';
import { showAlert } from '../components/AppDialog';
import { registerPassTarget, onPassLanded } from '../components/PassFlipOverlay';
import { flyTicketHome } from '../components/TicketHomeOverlay';
import { LazyPhoto, LazyPhotoArea } from '../components/LazyPhotos';
import TripBoardingPass from '../components/TripBoardingPass';
import InviteQrSheet from '../components/InviteQrSheet';
import FloatingAddButton from '../components/FloatingAddButton';
import { useMorphMenu } from '../components/MorphMenu';
import StaySheet from '../components/StaySheet';
import { shareInvite } from '../components/TravellersSheet';
import { onTripPicksSaving } from '../hooks/useTripPicks';
import LiveToast, { describeTripChange, ViewerFaces } from '../components/LiveToast';
import useTripLive from '../hooks/useTripLive';
import { cloudinarySized, IMAGE_WIDTH } from '../utils/cloudinary';
import RefreshSpinner from '../components/RefreshSpinner';
import { useTip } from '../components/Tips';
import { useOnReconnect, loadFailureKind } from '../hooks/useNetwork';
import { formatMoney } from '../utils/money';
import { showSignIn } from '../components/SignInHost';

const HERO_HEIGHT = TRIP_HERO_HEIGHT;
// Scroll offset where the compact top bar is fully in (same as the place page).
const HEADER_SHOW_AT = 60;
// The compact bar's height under the status bar (its 40pt buttons + padding).
const STAFF_BAR_H = 52;
/** Trip sections, shown in the bottom bar beside the Home circle. */
// Filled Ionicons, the same set and size as the main tabs (Home, My trips…),
// so the bar looks the same in a trip as everywhere else.
const TRIP_TABS = [
  { key: 'overview', label: 'Overview', icon: 'earth' },
  { key: 'itinerary', label: 'Itinerary', icon: 'calendar' },
  { key: 'budget', label: 'Budget', icon: 'wallet' },
  { key: 'checklist', label: 'Checklist', icon: 'clipboard' },
];
// An agency trip (made by a travel agency for its customers): no Budget (the
// package price is fixed), and the checklist is "Essentials": what customers
// need to bring (documents, packing, anything else).
const AGENCY_TRIP_TABS = [
  { key: 'overview', label: 'Overview', icon: 'earth' },
  { key: 'itinerary', label: 'Itinerary', icon: 'calendar' },
  { key: 'checklist', label: 'Essentials', title: 'Trip essentials', icon: 'bag-check' },
];
// Progressive hero blur: one blur layer, masked by a vertical gradient so it
// goes smoothly from sharp (top) to fully blurred (bottom, at the sheet edge).
// A single masked layer avoids the visible steps that stacked bands produce.

/** Sections for saved places, in display order. */
/** Place type filters on the overview. `noun` is used in empty-state copy. */
const PLACE_FILTERS = [
  { key: 'all', label: 'All', icon: 'bookmark-outline', noun: 'places' },
  { key: 'stays', label: 'Stays', icon: 'bed-outline', noun: 'stays' },
  { key: 'food', label: 'Food', icon: 'restaurant-outline', noun: 'restaurants' },
  { key: 'activities', label: 'Activities', icon: 'walk-outline', noun: 'activities' },
];
// Saved spots in the list layout: past this many, the list scrolls inside
// its card, tall enough for about this many rows (62 px photo rows + gaps).
const SPOTS_LIST_PREVIEW = 5;
const SPOTS_LIST_MAX_HEIGHT = SPOTS_LIST_PREVIEW * 76 + (SPOTS_LIST_PREVIEW - 1) * SIZES.spacing_sm + 20;

/** Map the many category spellings the app/backend use onto a section key. */
function sectionKeyFor(category) {
  const c = (category || '').toLowerCase();
  if (c === 'stay' || c === 'stays') return 'stays';
  if (c === 'food' || c === 'restaurant' || c === 'restaurants') return 'food';
  // Anything that isn't a stay or a restaurant is treated as an activity.
  return 'activities';
}

/** Fades and slides a card up on mount, staggered by its position in the list. */
function FadeInCard({ index, children, style, instant = false }) {
  // `instant`: shown as is (the list around it fades in as one instead).
  const progress = useRef(new Animated.Value(instant ? 1 : 0)).current;

  useEffect(() => {
    if (instant) return;
    Animated.timing(progress, {
      toValue: 1,
      duration: 320,
      delay: Math.min(index, 8) * 70,
      useNativeDriver: true,
    }).start();
  }, [progress, index]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Section heading with a tinted icon bubble, used at the top of each card. */
function SectionTitle({ icon, tint, color, title }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionTitleRow}>
      <View style={[styles.sectionIcon, { backgroundColor: tint }]}>
        <Ionicons name={icon} size={16} color={color} />
      </View>
      <Text style={styles.sectionTitle} numberOfLines={1}>{title}</Text>
    </View>
  );
}

function formatBudget(amount, currency) {
  if (amount == null) return null;
  return formatMoney(amount, currency);
}

/**
 * TripDetailScreen - overview of one trip: hero, summary and saved places.
 *
 * Route params: { tripId, tripName, initialTab?, initialDay?, initialSlot?, openAt? }
 * initialDay (yyyy-MM-dd) / initialSlot: a notification's itinerary day and
 * part of it; openAt: set on each notification tap. initialTab: overview |
 * itinerary | budget | checklist (My Trips' quick buttons open a tab directly).
 */
// "Trip at a glance": a colour per stay on the nights bar.
const STAY_COLORS = ['#67C194', '#6089B0', '#E96036', '#AEC3D7', '#2B6A4B'];

export default function TripDetailScreen({ navigation, route }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const { tripId } = route.params || {};
  const insets = useSafeAreaInsets();
  const { isAuthenticated, isAuthReady } = useAuth();

  // The trip as last loaded, at once (going back to it is instant); the
  // fresh copy loads behind it. A failed refresh keeps showing this one.
  const [trip, setTrip] = useState(() => peekTrip(tripId) || null);
  // What you see is what the next visit starts from (your own edits too).
  useEffect(() => {
    if (trip && trip.id === tripId) setCache(CacheKeys.trip(tripId), trip);
  }, [trip, tripId]);
  // Vertical scroll offset, drives the frosted header bar's fade-in.
  const scrollY = useRef(new Animated.Value(0)).current;
  // Saved spots' photos load as their rows come on screen.
  const spotsArea = useRef(null);
  // Dark status bar text once the frosted (light) header covers the photo.
  const [darkStatusBar, setDarkStatusBar] = useState(false);
  const darkStatusBarRef = useRef(false);

  // ── Section tabs in the bottom bar ─────────────────────────────────────
  const [activeTab, setActiveTab] = useState(() => (
    TRIP_TABS.some((t) => t.key === route.params?.initialTab) ? route.params.initialTab : 'overview'
  ));
  // The trip's tab bar hides while you scroll down and returns on scroll up; a new section starts with it showing.
  // The trip's bar holds its sections (Overview, Itinerary, Budget, Checklist):
  // how you get around the trip, so it stays up while you scroll.
  const onBarScroll = useHideTabBarOnScroll(activeTab, { enabled: false });
  // Tabs opened once stay built (hidden) so going back to them is instant.
  const [visitedTabs, setVisitedTabs] = useState(() => [activeTab]);
  // Itinerary drag and drop: a layer above the page (drag card, drop bar,
  // undo toast) and the page frozen while dragging.
  const [tabOverlay, setTabOverlay] = useState(null);
  const [tabScrollLocked, setTabScrollLocked] = useState(false);
  // The tab page's scroll, so a drag near the screen edge can move the page
  // (programmatic scrolling still works while the user's scrolling is locked).
  const tabScrollRef = useRef(null);
  const tabScrollPos = useRef({ y: 0, max: 0, viewH: 0 });
  const scrollTabPageBy = useCallback((dy) => {
    const p = tabScrollPos.current;
    const next = Math.max(0, Math.min(p.max, p.y + dy));
    if (next === p.y) return false;
    p.y = next;
    tabScrollRef.current?.scrollTo({ y: next, animated: false });
    return true;
  }, []);
  const isFocused = useIsFocused();
  const { setTabs, clearTabs } = useBottomBar();
  const tabsOwner = useRef(`trip-${tripId}-${Math.random().toString(36).slice(2)}`).current;

  // Overview and the other tabs use different layouts (cover photo vs plain
  // header). The other tabs start at the top; coming back to Overview returns
  // to where you were on it (e.g. after opening a day from "Trip at a glance"),
  // with the header bar and status bar to match.
  // A day tapped in "Trip at a glance" (or a notification's day): the
  // Itinerary tab opens on it.
  const [itinStartDay, setItinStartDay] = useState(() => (
    route.params?.initialTab === 'itinerary' && route.params?.initialDay ? itinDay(route.params.initialDay) : null
  ));
  // A notification's part of that day: the Itinerary scrolls to it and it
  // glows ({ slot, key }: a new key each time, so the same one plays again).
  const [itinFocusSlot, setItinFocusSlot] = useState(() => (
    route.params?.initialTab === 'itinerary' && route.params?.initialSlot
      ? { slot: route.params.initialSlot, key: route.params.openAt || 1 }
      : null
  ));
  // A poll asked for from the Itinerary ("being voted on"): Overview shows it.
  const [focusPollId, setFocusPollId] = useState(null);
  // A stay made by hand (an Airbnb) tapped on Overview: it has no place page.
  const [openStay, setOpenStay] = useState(null);
  const overviewScrollRef = useRef(null);
  const overviewYRef = useRef(0);        // last scroll position on Overview
  const restoreOverviewYRef = useRef(null); // scroll back here once its content is laid out

  const selectTab = useCallback((key) => {
    if (key !== 'itinerary') setItinStartDay(null);
    setActiveTab(key);
    setVisitedTabs((prev) => (prev.includes(key) ? prev : [...prev, key]));
    const y = key === 'overview' ? overviewYRef.current : 0;
    // Overview stays built while hidden, so it's still where you left it.
    restoreOverviewYRef.current = null;
    scrollY.setValue(y);
    const dark = key === 'overview' && y > HEADER_SHOW_AT - 20;
    darkStatusBarRef.current = dark;
    setDarkStatusBar(dark);
  }, [scrollY]);

  // A notification tapped while this trip is already open (or open below):
  // go to the tab, day and part of the day it's about.
  const openAt = route.params?.openAt;
  const seenOpenAt = useRef(openAt);
  useEffect(() => {
    if (!openAt || openAt === seenOpenAt.current) return;
    seenOpenAt.current = openAt;
    const { initialTab, initialDay, initialSlot } = route.params || {};
    if (!TRIP_TABS.some((t) => t.key === initialTab)) return;
    selectTab(initialTab);
    if (initialTab === 'itinerary') {
      if (initialDay) setItinStartDay(itinDay(initialDay));
      setItinFocusSlot(initialSlot ? { slot: initialSlot, key: openAt } : null);
    }
  }, [openAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // A notification's spot (see tripOpenParams): an expense in Budget, or on
  // Overview the Saved spots of a stop, the Announcements card, a poll or the
  // Travellers sheet. `pendingFocus` waits until the trip has loaded.
  const [pendingFocus, setPendingFocus] = useState(() => (
    route.params?.focus ? { focus: route.params.focus, id: route.params.focusId, key: route.params.openAt || 1 } : null
  ));
  const seenFocusAt = useRef(route.params?.focus ? route.params.openAt : null);
  useEffect(() => {
    const p = route.params || {};
    if (!p.focus || !p.openAt || p.openAt === seenFocusAt.current) return;
    seenFocusAt.current = p.openAt;
    setPendingFocus({ focus: p.focus, id: p.focusId, key: p.openAt });
  }, [route.params?.openAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const [focusExpense, setFocusExpense] = useState(null);
  const [flashCard, setFlashCard] = useState(null); // 'announcements' | 'spots'
  const announcementsRef = useRef(null);
  const savedSpotsRef = useRef(null);

  // Budget / Itinerary / Checklist are sections of this screen, not screens of
  // their own, so "back" from one returns to Overview instead of leaving the
  // trip. Android: the hardware back button / gesture.
  useFocusEffect(
    useCallback(() => {
      if (activeTab === 'overview') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        selectTab('overview');
        return true; // handled: don't leave the trip
      });
      return () => sub.remove();
    }, [activeTab, selectTab])
  );
  // iOS: the edge-swipe would leave the trip, so it's off while in a section
  // (the header back button returns to Overview instead).
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: activeTab === 'overview' });
  }, [navigation, activeTab]);
  // Bumped by pull-to-refresh on the work tabs so they reload their data.
  const [tabRefreshKeys, setTabRefreshKeys] = useState({});
  const [tabHeaderHeight, setTabHeaderHeight] = useState(120);
  // Which destination "Add place" targets (matters only for multi-stop trips).
  // Selected stop: its places are listed and "Add place" adds to it.
  const [addDestId, setAddDestId] = useState('');
  // Active tab of the saved-places switcher.
  // Saved spots shows every kind, grouped (no type filters).
  const placeTab = 'all';
  // Destination sheet: null (closed) | { mode: 'add' } | { mode: 'edit', dest }
  const [destSheet, setDestSheet] = useState(null);
  // Destination id currently being removed (shows a spinner on its row).
  // Saved-place id currently being removed (shows a spinner on its row).
  // Saved-place ids whose thumbnail failed to load (shows the placeholder).
  const [brokenPlaceImages, setBrokenPlaceImages] = useState({});
  const [loading, setLoading] = useState(() => !peekTrip(tripId));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null); // null | 'load' | 'offline' | 'notFound'

  // Places being saved in the background ("Add N places"): kept on top of
  // whatever the server sends until they're saved, so a reload that lands
  // first doesn't make them flicker away.
  const pendingPicks = useRef({ adds: new Map(), removes: new Set() }); // destId -> [dto]
  const withPending = useCallback((data) => {
    const { adds, removes } = pendingPicks.current;
    if (!data || (!adds.size && !removes.size)) return data;
    return {
      ...data,
      destinations: (data.destinations || []).map((d) => {
        const extra = (adds.get(d.id) || []).filter((dto) => !(d.places || []).some((p) => p.placeId === dto.placeId));
        return {
          ...d,
          places: [
            ...(d.places || []).filter((p) => !removes.has(p.id)),
            ...extra.map((dto) => ({ ...dto, id: `pending-${dto.placeId}`, createdAt: new Date().toISOString() })),
          ],
        };
      }),
    };
  }, []);

  const loadTrip = useCallback(async () => {
    setError(null);
    try {
      const data = await getTripById(tripId);
      // Older backends don't send `myRole`; work it out from the member list
      // (each member has a userId and role) using the signed-in user's id.
      if (data && !data.myRole) {
        const me = await getStoredUser().catch(() => null);
        const mine = (data.members || []).find((m) => me?.id && m.userId === me.id);
        if (mine?.role) data.myRole = mine.role;
      }
      setTrip(withPending(data));
      setBrokenPlaceImages({});
    } catch (e) {
      if (e instanceof AuthRequiredError) {
        // Handled by the signed-out gate below once auth state updates.
      } else if (e?.status === 404) {
        setTrip(null); // deleted, or you're no longer on it: drop the saved copy
        setError('notFound');
      } else {
        // No saved copy of this trip: say why plainly (no internet, or
        // our server is down).
        setError(loadFailureKind(e) || 'load');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tripId, withPending]);
  // Back online: reload what may have failed.
  useOnReconnect(loadTrip);

  // Places chosen with "Add N places" show here at once (saving runs in the
  // background, with a small spinner on each until it's saved); once saved,
  // the trip reloads with the real entries, and any that failed are noted.
  useEffect(() => onTripPicksSaving((event) => {
    if (String(event.tripId) !== String(tripId)) return;
    const pending = pendingPicks.current;
    if (event.type === 'started') {
      pending.adds.set(event.destId, [...(pending.adds.get(event.destId) || []), ...event.adds]);
      event.removes.forEach((id) => pending.removes.add(id));
      setTrip((prev) => withPending(prev));
      return;
    }
    // Saved (or not): back to what the server says.
    pending.adds.delete(event.destId);
    pending.removes.clear();
    loadTrip();
    if (event.failed) {
      showAlert(
        `Couldn't save ${event.failed} ${event.failed === 1 ? 'place' : 'places'}`,
        event.error || 'Please try adding them again.',
      );
    }
  }), [tripId, loadTrip, withPending]);

  // Reload on focus so places added elsewhere show up when returning here.
  useFocusEffect(
    useCallback(() => {
      if (!isAuthReady) return;
      if (!isAuthenticated) {
        setLoading(false);
        return;
      }
      loadTrip();
    }, [loadTrip, isAuthReady, isAuthenticated])
  );

  // ── Live updates: friends' changes show up without refreshing ──────────
  // Someone else changed the trip: reload the overview (debounced, so a burst
  // of changes is one reload), bump liveKey so the open tab reloads its own
  // data, and say who did what at the top of the screen.
  const [liveKey, setLiveKey] = useState(0);
  const [liveToast, setLiveToast] = useState(null);
  const liveTimers = useRef({});
  const onLiveChange = useCallback((change) => {
    clearTimeout(liveTimers.current.reload);
    liveTimers.current.reload = setTimeout(() => {
      loadTrip();
      setLiveKey((k) => k + 1);
    }, 300);
    if (change.missed) return;
    // Someone joined while you're showing the QR: say so on it.
    if (change.section === 'travellers' && change.action === 'joined' && qrOpenRef.current) {
      setQrJoined((cur) => [...cur, (change.actorName || 'Someone').split(' ')[0]]);
    }
    if (change.section === 'polls' && (change.action === 'unvoted' || change.action === 'linked')) return;
    // You were removed: the trip is no longer yours to see.
    if (change.section === 'travellers' && change.action === 'removed' && change.targetIsMe) {
      showAlert('Removed from trip', `${describeTripChange(change)}.`, [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
      return;
    }
    if (change.section === 'trip' && change.action === 'deleted') {
      showAlert('Trip deleted', `${describeTripChange(change)}.`, [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
      return;
    }
    setLiveToast({ key: Date.now(), text: describeTripChange(change), initials: initialsFor(change.actorName || '') });
    clearTimeout(liveTimers.current.toast);
    liveTimers.current.toast = setTimeout(() => setLiveToast(null), 3500);
  }, [loadTrip, navigation]);
  useEffect(() => () => {
    clearTimeout(liveTimers.current.reload);
    clearTimeout(liveTimers.current.toast);
  }, []);
  // Everyone else with this trip open right now ("Satish is here too").
  const [viewers, setViewers] = useState([]);
  useTripLive(tripId, isFocused && isAuthReady && isAuthenticated, onLiveChange, setViewers);

  const tripLoaded = !!trip;

  // ── A trip you just made: a small welcome, once ──────────────────────────
  // A success buzz, the cover settling in from slightly close, and a note.
  // Only straight after Create trip (the param is cleared at once).
  const reduceMotion = useReducedMotion();
  const heroSettle = useRef(new Animated.Value(1)).current;
  const justCreated = !!route.params?.justCreated;
  // Opened under the ticket flip (PassFlipOverlay): the pass flies
  // onto the summary card and becomes it. The card stays hidden until then,
  // and the welcome waits for it (the flip has its own buzz and motion).
  const printLanding = useRef(!!route.params?.printLanding).current;
  const summaryRef = useRef(null);
  const summaryReveal = useRef(new Animated.Value(printLanding ? 0 : 1)).current;
  const targetSent = useRef(false);
  const [landed, setLanded] = useState(!printLanding);
  useEffect(() => {
    if (!printLanding) return undefined;
    const reveal = () => {
      Animated.timing(summaryReveal, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      setLanded(true);
    };
    const off = onPassLanded(reveal);
    // Never left hidden, whatever happens to the flip.
    const safety = setTimeout(reveal, 8000);
    return () => { off(); clearTimeout(safety); };
  }, [printLanding, summaryReveal]);
  // Lets the pass find the ticket (once it's laid out). It measures when it
  // flies, after this page has finished sliding in, so it lands exactly.
  const sendPassTarget = () => {
    if (!printLanding || targetSent.current) return;
    targetSent.current = true;
    registerPassTarget((cb) => {
      const view = ticketPassRef.current || summaryRef.current;
      if (!view?.measureInWindow) { cb(null); return; }
      view.measureInWindow((x, y, width, height) => cb({ x, y, width, height }));
    });
  };
  const welcomeShown = useRef(false);
  useEffect(() => {
    if (!tripLoaded || !(justCreated || printLanding) || !landed || welcomeShown.current) return undefined;
    welcomeShown.current = true;
    navigation.setParams({ justCreated: undefined, printLanding: undefined });
    if (!printLanding) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (!reduceMotion) {
        heroSettle.setValue(1.04);
        Animated.timing(heroSettle, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      }
    }
    return undefined;
  }, [tripLoaded, justCreated, landed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Total spent, for the Overview budget card. Refreshed whenever Overview is
  // shown, so expenses added on the Budget tab are reflected.
  const [spentTotal, setSpentTotal] = useState(null);
  const [openBudgetSheet, setOpenBudgetSheet] = useState(false);
  // The Budget header's "Add expense": BudgetTab opens its sheet.
  const [openExpenseSheet, setOpenExpenseSheet] = useState(false);
  // The Budget tab's opening motion (total counting up, bars filling): once
  // per visit to the trip, not every time you switch back to the tab.
  const budgetIntroPlayed = useRef(false);
  // The same for the Checklist tab (bars filling, the count climbing).
  const checklistIntroPlayed = useRef(false);
  // The Checklist's floating +: ChecklistTab opens its quick-add card, out of
  // the button (its position on screen, or true when unknown).
  const [openChecklistAdd, setOpenChecklistAdd] = useState(null);
  const checklistAddOpened = useCallback(() => setOpenChecklistAdd(null), []);
  const expenseSheetOpened = useCallback(() => setOpenExpenseSheet(false), []);
  // Owner trip actions (⋯ menu): edit sheet + delete.
  const [editOpen, setEditOpen] = useState(false);
  const [datesSheet, setDatesSheet] = useState(null); // { stopId } while Trip dates is open
  // Travellers sheet: who's on the trip, and inviting friends.
  const [travellersOpen, setTravellersOpen] = useState(false);

  // Carry out a notification's spot once the trip is on screen. Timers live
  // in a ref: clearing pendingFocus re-runs this effect, which mustn't cancel them.
  const focusTimers = useRef([]);
  useEffect(() => () => focusTimers.current.forEach(clearTimeout), []);
  useEffect(() => {
    if (!pendingFocus || !trip) return undefined;
    const { focus, id, key } = pendingFocus;
    setPendingFocus(null);
    if (focus === 'expense') {
      if (id) setFocusExpense({ id, key });
      return undefined;
    }
    if (focus === 'travellers') {
      setTravellersOpen(true);
      return undefined;
    }
    if (focus === 'poll' && id) {
      setFocusPollId(id); // PollsCard opens it and scrolls to it
      return undefined;
    }
    if (focus === 'spots' && id && (trip.destinations || []).some((d) => d.id === id)) setAddDestId(id);
    const ref = focus === 'announcements' ? announcementsRef : focus === 'spots' ? savedSpotsRef : null;
    if (!ref) return undefined;
    const timers = focusTimers.current;
    const go = (tries) => {
      if (!ref.current?.measureInWindow) {
        if (tries > 0) timers.push(setTimeout(() => go(tries - 1), 300));
        return;
      }
      ref.current.measureInWindow((x, y) => {
        // Its top a little under the header bar, like a poll.
        overviewScrollRef.current?.scrollTo({ y: Math.max(0, overviewYRef.current + y - insets.top - 90), animated: true });
        setFlashCard(focus);
        timers.push(setTimeout(() => setFlashCard(null), 1600));
      });
    };
    timers.push(setTimeout(() => go(10), 400));
    return undefined;
  }, [pendingFocus, !!trip]); // eslint-disable-line react-hooks/exhaustive-deps
  // The ticket's invite QR, for people who can invite; tapping it shows it big.
  // Saved from last time, so the QR is there straight away.
  const [shareLinks, setShareLinks] = useState(() => peekShareLinks(tripId) || null);
  // The ticket's own QR is always the Editor link.
  const inviteLink = shareLinks?.member?.link || null;
  const [qrOpen, setQrOpen] = useState(false);
  // Who joined while the QR was up (shown on it, live).
  const [qrJoined, setQrJoined] = useState([]);
  const qrOpenRef = useRef(false);
  qrOpenRef.current = qrOpen;
  // Invite: straight to the share sheet with the trip's editor link.
  const inviteNow = async () => {
    try {
      const link = inviteLink || (await getShareLinks(trip.id))?.member?.link;
      if (!link) throw new Error('Could not load the invite link. Please try again.');
      await shareInvite(trip.name, { role: 'member', link });
    } catch (e) {
      showAlert('Could not share the invite', e?.message || 'Please try again.');
    }
  };
  const canShareQr = ['owner', 'member'].includes((trip?.myRole || '').toLowerCase());
  useEffect(() => {
    if (!trip?.id || !canShareQr) { setShareLinks(null); return undefined; }
    let alive = true;
    const saved = peekShareLinks(trip.id);
    if (saved) setShareLinks(saved);
    getShareLinks(trip.id)
      .then((links) => { if (alive) setShareLinks(links || null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [trip?.id, canShareQr]);
  const [deletingTrip, setDeletingTrip] = useState(false);
  const [leavingTrip, setLeavingTrip] = useState(false);
  // Itinerary items, for the Overview "Next up" card.
  const [planItems, setPlanItems] = useState(null);
  useEffect(() => {
    if (!tripLoaded || activeTab !== 'overview' || !isFocused) return undefined;
    let cancelled = false;
    const total = (list) => list.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    // What's saved on the phone straight away (the Budget and Itinerary tabs
    // keep it up to date), then a quiet refresh that only redraws on a change.
    const savedExpenses = peekExpenses(tripId);
    if (savedExpenses) setSpentTotal(total(savedExpenses));
    const savedPlan = peekItinerary(tripId);
    if (savedPlan) setPlanItems((prev) => (prev === savedPlan ? prev : savedPlan));
    getExpenses(tripId)
      .then((list) => { if (!cancelled) setSpentTotal(total(list)); })
      .catch(() => { if (!cancelled && !savedExpenses) setSpentTotal(null); });
    getItinerary(tripId)
      .then((list) => {
        if (cancelled) return;
        setPlanItems((prev) => (prev && JSON.stringify(prev) === JSON.stringify(list) ? prev : list));
      })
      .catch(() => { if (!cancelled && !savedPlan) setPlanItems(null); });
    return () => { cancelled = true; };
  }, [tripLoaded, activeTab, isFocused, tripId]);
  // Day 1's sky for Before you go (the saved copy at once).
  const [weather, setWeather] = useState(() => peekTripWeather(tripId));
  // The day card's weather, asked for as the trip opens: by the time the
  // Itinerary tab is tapped it's usually there (it's saved, and shared).
  useEffect(() => {
    if (!tripLoaded) return undefined;
    let cancelled = false;
    getTripWeather(tripId).then((w) => { if (!cancelled && w) setWeather(w); });
    return () => { cancelled = true; };
  }, [tripLoaded, tripId]);
  const isAgencyTrip = !!trip?.isAgencyTrip;
  // Does the owner run an agency? (Offers "Make it an agency trip" in the menu.)
  const [hasAgency, setHasAgency] = useState(false);
  const ownsTrip = (trip?.myRole || '').toLowerCase() === 'owner';
  useEffect(() => {
    if (!ownsTrip) return undefined;
    let cancelled = false;
    getMyAgency().then((a) => { if (!cancelled) setHasAgency(!!a); }).catch(() => {});
    return () => { cancelled = true; };
  }, [ownsTrip]);
  const tripTabs = isAgencyTrip ? AGENCY_TRIP_TABS : TRIP_TABS;
  // Opened on Budget (a link, a notification) but it's an agency trip: Overview.
  useEffect(() => {
    if (isAgencyTrip && activeTab === 'budget') selectTab('overview');
  }, [isAgencyTrip, activeTab, selectTab]);
  useEffect(() => {
    if (!isFocused || !tripLoaded) return;
    setTabs({ owner: tabsOwner, items: tripTabs, activeKey: activeTab, onChange: selectTab });
  }, [isFocused, tripLoaded, activeTab, selectTab, setTabs, tabsOwner, tripTabs]);
  useEffect(() => {
    if (!isFocused) clearTabs(tabsOwner);
  }, [isFocused, clearTabs, tabsOwner]);
  useEffect(() => () => clearTabs(tabsOwner), [clearTabs, tabsOwner]);

  const onRefresh = () => {
    setRefreshing(true);
    loadTrip();
  };

  // Memoised: tabs (e.g. the itinerary) depend on this list staying the same
  // object between renders.
  const sortedDestinations = useMemo(
    () => [...(trip?.destinations || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [trip?.destinations]
  );
  const destinations = trip?.destinations || [];
  // The primary destination (name on cards, cover photo) is chosen separately
  // from the route order; older trips without one use the first stop.
  const primaryDestination = sortedDestinations.find((d) => d.id === trip?.primaryDestinationId)
    || sortedDestinations[0];
  // Viewers can look but not change anything. If the server didn't say (older
  // backend), assume editable: the server rejects viewers' edits anyway.
  const canEdit = (trip?.myRole || '').toLowerCase() !== 'viewer';
  const isOwner = (trip?.myRole || '').toLowerCase() === 'owner';
  // Owners and editors can invite people (same rule as the backend).
  const canInvite = ['owner', 'member'].includes((trip?.myRole || '').toLowerCase());
  // Invite / QR beside the travellers share the editor link: right for a group
  // of friends, wrong for an agency's customers. An agency trip sends through
  // the agency card's "Send to customers" (customer link first) instead.
  const quickInvite = canInvite && !isAgencyTrip;
  // Agency trip, for its own people (owner and editors): a work page. A slim
  // photo, and AgencyTripHeader (where it stands, who's in, Send) in place of
  // the ticket, the travellers card and the agency card.
  const agencyStaff = isAgencyTrip && canInvite;
  const [packageOpen, setPackageOpen] = useState(false);
  // Agency staff: once the card's "Send to customers" scrolls up under the
  // top bar, a small Send joins the bar (by back and ⋯). Where that happens:
  // the button's bottom in the card, plus the sheet's top padding.
  const [sendBottom, setSendBottom] = useState(null);
  const [stickySend, setStickySend] = useState(false);
  const stickySendRef = useRef(false);

  // One-time tip: planning together.
  const inviteTipRef = useRef(null);
  useTip('trip_invite', inviteTipRef, {
    enabled: quickInvite,
    title: 'Plan it together',
    text: 'Invite friends to this trip. Everyone can add places, plans and expenses, and you see changes live.',
  });

  // Deleting is instant: leave straight away and let the server catch up in
  // the background (if it fails, the trip comes back in My Trips with a note).
  const ticketPassRef = useRef(null);
  const ticketCopy = useRef(null);
  // Hidden while its copy flies back to My Trips. An animated value, not
  // state: re-rendering this big page on the way out held up the back slide.
  const ticketFade = useRef(new Animated.Value(1)).current;
  // Back to My Trips: the ticket shrinks onto this trip's pass there (only
  // when My Trips' list is the page underneath, and the ticket's in view).
  const goBack = () => {
    const routes = navigation.getState()?.routes || [];
    const below = routes[routes.length - 2];
    const view = ticketPassRef.current;
    if (below?.name !== 'MyTripsHome' || !trip?.id || !ticketCopy.current || !view?.measureInWindow) {
      navigation.goBack();
      return;
    }
    // Leave at once (no waiting on the measurement): the copy takes off as
    // soon as the ticket's position comes back, while the page slides away.
    const copy = ticketCopy.current;
    view.measureInWindow((x, y, width, height) => {
      if (width && y < Dimensions.get('window').height && y + height > 0) {
        // Just the ticket hides (the rest stays), and only once its copy is
        // on screen in its place, so it never blinks out.
        flyTicketHome({
          tripId: trip.id,
          rect: { x, y, width, height },
          content: copy,
          onShown: () => ticketFade.setValue(0),
        });
      }
    });
    navigation.goBack();
  };
  const removeTrip = () => {
    const { id, name } = trip;
    setDeletingTrip(true);
    deleteTripInBackground(id).catch((e) => {
      showAlert(`Could not delete "${name}"`, e?.message || 'It\'s back in your trips. Please try again.');
    });
    // Back to the My Trips list (it's already gone from there). That was
    // the only one: Home (My Trips shows its empty state next time).
    const left = (peekMyTrips() || []).length;
    navigation.popToTop();
    if (left === 0) navigation.getParent()?.navigate(homeTabName());
  };

  // Leaving: wait for the server (it refuses while you owe or are owed
  // money), then the trip is gone from your trips and you're back at My Trips.
  const leaveThisTrip = async () => {
    const { id, name } = trip;
    setLeavingTrip(true);
    try {
      await leaveTrip(id);
    } catch (e) {
      setLeavingTrip(false);
      if (e?.code === 'unsettled') {
        showAlert('Settle up first', e.message, [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open budget', onPress: () => selectTab('budget') },
        ]);
      } else {
        showAlert(`Could not leave "${name}"`, e?.message || 'Please try again.');
      }
      return;
    }
    forgetTrip(id);
    emitTripsChanged();
    const left = (peekMyTrips() || []).length;
    navigation.popToTop();
    if (left === 0) navigation.getParent()?.navigate(homeTabName());
  };
  // The latest balances, fetched as soon as "Leave trip" comes into view
  // (the ⋯ menu or the Travellers sheet opens), so they're in by the time
  // it's tapped and the answer shows at once.
  const leaveCheck = useRef(null); // { at, promise }
  const prefetchLeaveCheck = useCallback(() => {
    if (!trip?.id || isOwner) return;
    const last = leaveCheck.current;
    if (last && Date.now() - last.at < 30000) return;
    leaveCheck.current = { at: Date.now(), promise: getBalances(trip.id).catch(() => null) };
  }, [trip?.id, isOwner]);
  useEffect(() => { if (travellersOpen) prefetchLeaveCheck(); }, [travellersOpen, prefetchLeaveCheck]);

  // Money first: while you owe or are owed anything, say so (and offer the
  // budget) instead of asking to leave. The server checks again when you do.
  const askToLeave = async () => {
    const { id, name, currency } = trip;
    const me = await getStoredUser().catch(() => null);
    const netIn = (balances) => Number(balances?.people?.find((p) => p.userId === me?.id)?.net) || 0;
    // The saved copy answers at once when it says you're settled. Otherwise
    // use the latest (normally already fetched when the menu opened), so an
    // old copy never blocks you.
    let net = netIn(peekBalances(id));
    if (!peekBalances(id) || Math.abs(net) >= 0.01) {
      prefetchLeaveCheck();
      const fresh = await (leaveCheck.current?.promise || getBalances(id).catch(() => null));
      if (fresh) net = netIn(fresh);
    }
    if (Math.abs(net) >= 0.01) {
      const amount = formatMoney(Math.abs(net), currency);
      showAlert(
        'Settle up first',
        net < 0
          ? `You still owe ${amount} on this trip. Settle up before you leave.`
          : `You're still owed ${amount} on this trip. Settle up before you leave.`,
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open budget', onPress: () => selectTab('budget') },
        ],
      );
      return;
    }
    confirmLeaveTrip(name, leaveThisTrip);
  };

  // Trip options: the ⋯ grows into its menu (components/MorphMenu). `which`:
  // 'hero' (on the photo) or 'sticky' (the bar that shows on scroll).
  const tripMenu = useMorphMenu();
  const heroMenuRef = useRef(null);
  const stickyMenuRef = useRef(null);
  const openTripMenu = (which = 'hero') => {
    if (!trip) return;
    const hero = which === 'hero';
    const look = hero
      ? { bg: 'rgba(0,0,0,0.35)', icon: 'ellipsis-horizontal', iconColor: COLORS.white }
      : { bg: COLORS.cardBackground, icon: 'ellipsis-horizontal', iconColor: COLORS.textPrimary };
    let items;
    if (!isOwner) {
      prefetchLeaveCheck();
      items = [{ key: 'leave', label: 'Leave trip', sub: 'Remove it from your trips', icon: 'exit-outline', tone: 'destructive', onPress: askToLeave }];
    } else {
      items = [
        { key: 'edit', label: 'Edit trip', sub: 'Name, dates and travellers', icon: 'create-outline', onPress: () => setEditOpen(true) },
        // Agencies only: an agency trip (customers' link, no budget) or a personal one.
        ...((hasAgency || isAgencyTrip) ? [{
          key: 'agency',
          label: isAgencyTrip ? 'Make it a personal trip' : 'Make it an agency trip',
          sub: isAgencyTrip ? 'Budget and polls come back' : 'Send customers a link',
          icon: 'briefcase-outline',
          onPress: () => toggleAgencyTrip(!isAgencyTrip),
        }] : []),
        { key: 'delete', label: 'Delete trip', sub: 'For everyone on it', icon: 'trash-outline', tone: 'destructive', onPress: () => confirmDeleteTrip(trip.name, removeTrip) },
      ];
    }
    tripMenu.open(hero ? heroMenuRef : stickyMenuRef, { key: which, look, title: 'TRIP OPTIONS', items });
  };
  // Agency trip on/off (owner). On: customers get the link, budget and polls hide.
  const toggleAgencyTrip = async (on) => {
    try {
      await setAgencyTrip(trip.id, on);
      await loadTrip();
    } catch (e) {
      showAlert('Couldn\'t change the trip', e?.message || 'Please try again.');
    }
  };
  const addTarget = sortedDestinations.find((d) => d.id === addDestId) || primaryDestination;
  // Saved spots, another stop picked: the list fades in as one (no rows
  // sliding in one by one again, which felt like a new page).
  const spotsFade = useRef(new Animated.Value(1)).current;
  const spotsSwitched = useRef(false);
  const spotsFirst = useRef(true);
  useEffect(() => {
    if (spotsFirst.current) { spotsFirst.current = false; return; }
    spotsSwitched.current = true;
    Animated.timing(spotsFade, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    // The same list, new spots: load the photos now in view.
    const t = setTimeout(() => spotsArea.current?.check(), 60);
    return () => clearTimeout(t);
  }, [addDestId, spotsFade]); // eslint-disable-line react-hooks/exhaustive-deps
  // From the dropdown: marked first (the new rows skip their slide-in).
  const switchSpotsStop = (id) => {
    if (id === (addTarget?.id || addDestId)) return;
    spotsSwitched.current = true;
    // The current spots fade out, the new ones are swapped in while hidden,
    // and the effect above fades them in: the card stays, its contents change.
    Animated.timing(spotsFade, { toValue: 0, duration: 120, easing: Easing.out(Easing.quad), useNativeDriver: true })
      .start(() => setAddDestId(id));
  };
  const allPlaces = destinations.flatMap((d) => d.places || []);
  // Multi-stop trips show one stop's places at a time (the selected stop).
  const multiStop = sortedDestinations.length > 1;
  const shownPlaces = multiStop ? (addTarget?.places || []) : allPlaces;
  const members = trip?.members || [];
  // The trip's traveller count can exceed the joined members (people who
  // haven't signed up), so draw one circle per traveller, not per member.
  const travellerCount = Math.max(members.length, trip?.travelersCount || 1);
  // Planned seats nobody has taken yet ("1 yet to join").
  const openSeats = travellerCount - members.length;
  // Travellers with the trip open right now (live): green dot + "Satish is viewing now".
  const viewingIds = new Set(viewers.map((v) => v.userId));
  const hereNames = viewers.map((v) => (v.name || 'Someone').split(' ')[0]);
  const hereNow = !hereNames.length ? null
    : hereNames.length === 1 ? `${hereNames[0]} is viewing now`
      : hereNames.length === 2 ? `${hereNames[0]} and ${hereNames[1]} are viewing now`
        : `${hereNames[0]} and ${hereNames.length - 1} others are viewing now`;
  // Hero photos: one per stop, the primary destination first, then the rest in
  // route order. Each comes straight from the stop's place id (the backend keeps
  // it fresh), falling back to its stored photo (and the trip cover for the
  // primary). TripHero shows a gradient for any stop whose photo is missing.
  const heroStops = primaryDestination
    ? [primaryDestination, ...sortedDestinations.filter((d) => d.id !== primaryDestination.id)]
    : sortedDestinations;
  const heroPhotos = heroStops.length
    ? heroStops.map((d, i) => ({
      key: String(d.id),
      name: d.name,
      uri: placePhotoUrl(d.googlePlaceId)
        || normalizePhotoUrl(i === 0 ? (trip?.coverPhotoUrl || d.photoUrl) : d.photoUrl),
    }))
    : [{
      key: 'cover',
      name: trip?.primaryDestination || trip?.name || '',
      uri: normalizePhotoUrl(trip?.coverPhotoUrl),
    }];
  const placeThumbFor = (place) => (brokenPlaceImages[place.id]
    ? null
    : placePhotoUrl(place.placeId) || normalizePhotoUrl(place.photoUrl));

  // Every saved place (all tabs, respecting the destination filter) for the map.
  const mapPlaces = shownPlaces.map((p) => ({
    id: p.id,
    placeId: p.placeId,
    name: p.placeName,
    latitude: p.latitude,
    longitude: p.longitude,
    rating: p.rating,
    kind: sectionKeyFor(p.category),
    raw: p,
  }));
  // Each saved place's stop, for "N km from center".
  const destByPlaceId = {};
  destinations.forEach((d) => (d.places || []).forEach((p) => { destByPlaceId[p.id] = d; }));

  const tabPlaces = placeTab === 'all'
    ? shownPlaces
    : shownPlaces.filter((p) => sectionKeyFor(p.category) === placeTab);
  const activeSection = PLACE_FILTERS.find((s) => s.key === placeTab) || PLACE_FILTERS[0];

  // ── Destinations: add / edit dates / remove ────────────────────────────
  // The backend recalculates the trip's dates from destinations that have
  // dates. Trips created on mobile store dates on the trip only, so when no
  // stop has dates yet, the first stop is given the trip's dates in the same
  // request; otherwise the trip would shrink to just the edited stop.
  const backfillPrimary = (excludeId) => {
    if (!trip?.startDate && !trip?.endDate) return [];
    const anyDated = sortedDestinations.some(
      (d) => d.id !== excludeId && (d.startDate || d.endDate)
    );
    if (anyDated || !primaryDestination || primaryDestination.id === excludeId) return [];
    return [{
      destinationId: primaryDestination.id,
      startDate: trip.startDate || null,
      endDate: trip.endDate || null,
    }];
  };

  // Stops are kept in date order by the backend (the primary destination
  // never changes when they move), so a reload shows the new order.
  //
  // The stop shows at once (marked "Adding…") and the sheet closes; it's
  // saved in the background. `details` is the place lookup the sheet started
  // (for coordinates and a photo). If saving fails, the stop is taken out
  // again and the error shown.
  const handleAddDestination = ({ destination, details, startDate, endDate }) => {
    const nextOrder = sortedDestinations.reduce((max, d) => Math.max(max, d.order ?? 0), -1) + 1;
    const tempId = `adding-${Date.now()}`;
    const backfill = backfillPrimary(null);
    setTrip((prev) => (prev ? {
      ...prev,
      destinations: [...(prev.destinations || []), {
        id: tempId,
        saving: true,
        name: destination.name,
        googlePlaceId: destination.googlePlaceId,
        order: nextOrder,
        startDate,
        endDate,
        places: [],
      }],
    } : prev));
    // The sheet shows "✓ Added" and closes itself.

    (async () => {
      try {
        const found = details ? await details.catch(() => null) : null;
        const geo = found?.geometry;
        const created = await addTripDestination(trip.id, {
          ...destination,
          name: destination.name || found?.name,
          latitude: geo?.latitude ?? geo?.location?.lat ?? null,
          longitude: geo?.longitude ?? geo?.location?.lng ?? null,
          photoUrl: found?.photoUrl || null,
          order: nextOrder,
          startDate,
          endDate,
        });
        if (created?.id && (startDate || endDate)) {
          await updateDestinationDates(trip.id, [
            ...backfill,
            { destinationId: created.id, startDate, endDate },
          ]);
        }
        if (created?.id) setAddDestId(created.id);
        await loadTrip();
      } catch (e) {
        setTrip((prev) => (prev ? {
          ...prev,
          destinations: (prev.destinations || []).filter((d) => d.id !== tempId),
        } : prev));
        showAlert('Could not add the stop', e?.message || 'Please try again.');
      }
    })();
  };

  // Trip dates: one sheet for every stop (TripDatesSheet), opened from the
  // ticket's DATES, a stop's menu, and the Itinerary tab, on the stop it came
  // from. No stops yet: the trip's own sheet, to add one.
  const openTripDates = (stopId) => {
    if (!canEdit) return;
    if (!sortedDestinations.length) {
      setEditOpen(true);
      return;
    }
    setDatesSheet({ stopId: typeof stopId === 'string' ? stopId : primaryDestination?.id || null });
  };

  // Only the stops that changed. An older trip whose dates live on the trip
  // (no stop dated) has them put on its primary stop too, so they're kept.
  const handleSaveDates = async (updates) => {
    const ids = updates.map((u) => u.destinationId);
    const backfill = primaryDestination && !ids.includes(primaryDestination.id) ? backfillPrimary(ids[0]) : [];
    await updateDestinationDates(trip.id, [...backfill, ...updates]);
    await loadTrip();
  };

  const confirmRemoveDestination = (dest) => {
    const count = (dest.places || []).length;
    showAlert(
      `Remove ${dest.name}?`,
      count > 0
        ? `Its ${count} saved ${count === 1 ? 'place' : 'places'} will be removed too.`
        : 'This stop will be removed from the trip.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          // Gone from the list at once; removed on the server in the
          // background. If that fails, the stop comes back and we say why.
          onPress: async () => {
            if (addDestId === dest.id) setAddDestId('');
            setTrip((prev) => (prev ? {
              ...prev,
              destinations: (prev.destinations || []).filter((d) => d.id !== dest.id),
            } : prev));
            try {
              await removeTripDestination(trip.id, dest.id);
              await loadTrip();
            } catch (e) {
              setTrip((prev) => (prev && !(prev.destinations || []).some((d) => d.id === dest.id) ? {
                ...prev,
                destinations: [...(prev.destinations || []), dest],
              } : prev));
              showAlert('Could not remove', e?.message || 'Please try again.');
            }
          },
        },
      ]
    );
  };

  // Remove a saved place: DELETE /api/trip-places/{id}, then drop it locally.
  const confirmRemovePlace = (place) => {
    showAlert(
      'Remove place?',
      `${place.placeName} will be removed from this trip.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          // Instant: it goes from the list now and the server catches up;
          // if that fails it comes back where it was, with a note.
          onPress: async () => {
            if (String(place.id).startsWith('pending-')) return; // still being added
            const destId = (trip?.destinations || []).find((d) => (d.places || []).some((p) => p.id === place.id))?.id;
            setTrip((prev) => prev && ({
              ...prev,
              destinations: (prev.destinations || []).map((d) => ({
                ...d,
                places: (d.places || []).filter((p) => p.id !== place.id),
              })),
            }));
            try {
              await removeTripPlace(place.id);
            } catch (e) {
              setTrip((prev) => prev && ({
                ...prev,
                destinations: (prev.destinations || []).map((d) => (d.id === destId && !(d.places || []).some((p) => p.id === place.id)
                  ? { ...d, places: [...(d.places || []), place] }
                  : d)),
              }));
              const message = e instanceof AuthRequiredError
                ? 'Sign in to edit this trip.'
                : (e?.message || 'Please try again.');
              showAlert('Could not remove place', message);
            }
          },
        },
      ]
    );
  };

  // A saved spot's options: move it to another list (a friend's flat
  // guessed as an activity), or take it off the trip.
  const MOVE_TARGETS = [
    { category: 'stay', section: 'stays', label: 'Stays' },
    { category: 'food', section: 'food', label: 'Food' },
    { category: 'activity', section: 'activities', label: 'Activities' },
  ];
  const movePlace = async (place, category) => {
    const setCategory = (value) => setTrip((prev) => prev && ({
      ...prev,
      destinations: (prev.destinations || []).map((d) => ({
        ...d,
        places: (d.places || []).map((p) => (p.id === place.id ? { ...p, category: value } : p)),
      })),
    }));
    // Instant; back where it was if the server says no.
    setCategory(category);
    try {
      await setTripPlaceCategory(place.id, category);
    } catch (e) {
      setCategory(place.category);
      const message = e instanceof AuthRequiredError ? 'Sign in to edit this trip.' : (e?.message || 'Please try again.');
      showAlert('Could not move it', message);
    }
  };
  const openSpotOptions = (place) => {
    const current = sectionKeyFor(place.category);
    showAlert(place.placeName, null, [
      ...MOVE_TARGETS
        .filter((t) => t.section !== current)
        .map((t) => ({ text: `Move to ${t.label}`, onPress: () => movePlace(place, t.category) })),
      { text: 'Remove from trip', style: 'destructive', onPress: () => confirmRemovePlace(place) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const makePrimary = async (dest) => {
    try {
      await setPrimaryDestination(trip.id, dest.id);
      await loadTrip();
    } catch (e) {
      showAlert('Could not change it', e?.message || 'Please try again.');
    }
  };

  const openDestinationMenu = (dest, isPrimary) => {
    const buttons = [];
    if (!isPrimary) {
      buttons.push({ text: 'Make primary destination', onPress: () => makePrimary(dest) });
    }
    buttons.push({ text: 'Edit dates', onPress: () => openTripDates(dest.id) });
    // The primary destination stays; make another stop primary to remove it.
    if (!isPrimary) {
      buttons.push({ text: 'Remove', style: 'destructive', onPress: () => confirmRemoveDestination(dest) });
    }
    buttons.push({ text: 'Cancel', style: 'cancel' });
    showAlert(dest.name, isPrimary ? 'Primary destination' : undefined, buttons);
  };

  const openPlace = (place) => {
    const dest = destByPlaceId[place.id];
    if (place.isCustom) {
      setOpenStay({ ...place, destId: dest?.id, destName: dest?.name });
      return;
    }
    navigation.navigate('PlaceDetail', {
      placeId: place.placeId,
      name: place.placeName,
      vicinity: place.vicinity,
      photoUrl: placePhotoUrl(place.placeId) || normalizePhotoUrl(place.photoUrl),
      rating: place.rating,
      category: place.category,
      city: cityCentre(dest?.name, dest?.latitude, dest?.longitude),
    });
  };

  // Open the chosen destination in picking mode: its cards get an add/remove
  // toggle for this trip, and back returns here (the trip reloads on focus).
  // Which tab adding opens on: the one you're looking at, or from All, the
  // first type this stop has nothing saved in yet (stays, then food, then
  // activities).
  const addCategory = placeTab !== 'all'
    ? placeTab
    : (['stays', 'food', 'activities'].find((k) => !shownPlaces.some((p) => sectionKeyFor(p.category) === k)) || 'stays');
  const addSection = PLACE_FILTERS.find((s) => s.key === addCategory) || PLACE_FILTERS[1];

  // Saved spots' stop dropdown (multi-stop trips), under "in Bengaluru ▾".
  const spotsStopRef = useRef(null);
  const [spotsStopMenu, setSpotsStopMenu] = useState(null); // null | the switch's { x, y, w, h }
  const openSpotsStopMenu = () => {
    spotsStopRef.current?.measureInWindow((x, y, w, h) => setSpotsStopMenu({ x, y, w, h }));
  };

  const openAddPlaces = () => {
    if (!trip || !addTarget?.googlePlaceId) return;
    navigation.navigate('DestinationDetail', {
      placeId: addTarget.googlePlaceId,
      name: addTarget.name,
      secondary: '',
      startCategory: addCategory,
      pickForTrip: {
        tripId: trip.id,
        destinationId: addTarget.id,
        tripName: trip.name,
        // Already-saved places, so the picker can show its ticks immediately.
        saved: (addTarget.places || []).map((p) => [p.placeId, p.id]),
        // Multi-stop trips: every stop, so Explore can switch which one it adds to.
        stops: sortedDestinations.length > 1
          ? sortedDestinations
            .filter((d) => d.googlePlaceId && !d.saving)
            .map((d) => ({
              id: d.id,
              name: d.name,
              googlePlaceId: d.googlePlaceId,
              saved: (d.places || []).map((p) => [p.placeId, p.id]),
            }))
          : undefined,
      },
    });
  };

  const backButton = (
    <TouchableOpacity
      style={[styles.backButton, { top: insets.top + SIZES.spacing_sm }]}
      onPress={() => navigation.goBack()}
      accessibilityLabel="Go back"
      activeOpacity={0.8}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <Ionicons name="chevron-back" size={22} color={COLORS.white} />
    </TouchableOpacity>
  );

  // Round button on the overview photo (same look as the place page).
  const heroRoundButton = (icon, onPress, label, busy = false, ref = undefined, hidden = false) => (
    <TouchableOpacity
      ref={ref}
      style={[styles.roundButton, hidden && { opacity: 0 }]}
      onPress={onPress}
      disabled={busy}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      {busy
        ? <ActivityIndicator size="small" color={COLORS.white} />
        : <Ionicons name={icon} size={20} color={COLORS.white} />}
    </TouchableOpacity>
  );

  const editSheet = (
    <EditTripSheet
      visible={editOpen}
      trip={trip}
      onClose={() => setEditOpen(false)}
      onSaved={() => { setEditOpen(false); loadTrip(); }}
    />
  );

  // Simple full-screen states (signed out, loading, error) with a back button.
  const renderState = (content) => (
    <View style={styles.container}>
      <StatusBar barStyle={statusBar} />
      {backButton}
      <View style={styles.stateContainer}>{content}</View>
    </View>
  );

  if (isAuthReady && !isAuthenticated) {
    return renderState(
      <SignInPrompt
        icon="map-outline"
        title="Sign in to view this trip"
        subtitle="Your trips are saved to your account."
        onSignIn={() => showSignIn()}
      />
    );
  }

  if (loading && !trip) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle={statusBar} />
        <TripDetailSkeleton />
        {backButton}
      </View>
    );
  }

  if (error && !trip) {
    return renderState(
      <>
        <Ionicons
          name={error === 'notFound' ? 'map-outline' : 'cloud-offline-outline'}
          size={44}
          color={COLORS.textMuted}
        />
        <Text style={styles.stateTitle}>
          {error === 'notFound' ? 'Trip not found' : error === 'offline' ? "You're offline" : error === 'server' ? "Wayraa isn't responding" : "Couldn't load this trip"}
        </Text>
        {error === 'offline' && (
          <Text style={styles.stateSubtitle}>
            This trip isn't saved on this phone yet. Open it once while you're online and it'll be here next time.
          </Text>
        )}
        {error === 'server' && (
          <Text style={styles.stateSubtitle}>
            Our server is having trouble right now. Try again in a moment.
          </Text>
        )}
        {error === 'notFound' ? (
          <Text style={styles.stateSubtitle}>It may have been deleted.</Text>
        ) : (
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => { setLoading(true); loadTrip(); }}
          >
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        )}
      </>
    );
  }

  if (!trip) return renderState(null);

  // Compact bar (same as the place page): takes over as soon as the photo
  // starts moving up, about when the round hero buttons reach the status bar.
  const headerOpacity = scrollY.interpolate({
    inputRange: [HEADER_SHOW_AT - 40, HEADER_SHOW_AT],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const sendAt = (sendBottom ?? 9999) + SIZES.spacing_sm;
  const stickySendOpacity = scrollY.interpolate({
    inputRange: [sendAt - 12, sendAt + 12],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const staffTitleOpacity = scrollY.interpolate({
    inputRange: [30, 70],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  // Flip the status bar to dark text once the light header is mostly in.
  const onOverviewScroll = (e) => {
    onBarScroll(e);   // (the bar stays up; a scroll still closes its opened menu)
    overviewYRef.current = e.nativeEvent.contentOffset.y;
    if (agencyStaff && sendBottom != null) {
      const past = e.nativeEvent.contentOffset.y > sendBottom + SIZES.spacing_sm;
      if (past !== stickySendRef.current) { stickySendRef.current = past; setStickySend(past); }
    }
    const dark = e.nativeEvent.contentOffset.y > HEADER_SHOW_AT - 20;
    if (dark !== darkStatusBarRef.current) {
      darkStatusBarRef.current = dark;
      setDarkStatusBar(dark);
    }
  };

  // The summary ticket: the trip as a boarding pass (its stops for the place
  // name, everyone for the crew), with the same cover photo as the printed
  // one so the hand-off from the flip matches.
  const ticketProps = {
    trip,
    places: sortedDestinations.length ? sortedDestinations.map((d) => d.name) : [trip.primaryDestination],
    stops: sortedDestinations.length || 1,
    spots: allPlaces.length,
    members,
    memberCount: Math.max(members.length, trip.travelersCount || 1),
  };
  // The ticket is the trip's My Trips pass itself (same data, same look: the
  // list's copy of the trip for its to-dos and crew, and how it looked
  // there), so going back and forth it never changes.
  const listTrip = (peekMyTrips() || []).find((t) => t.id === trip.id);
  const passLook = route.params?.passLook || {};
  const passProps = {
    trip: {
      ...(listTrip || {}),
      ...trip,
      summary: listTrip?.summary ?? trip.summary,
      members: listTrip?.members ?? members,
      memberCount: listTrip?.memberCount ?? ticketProps.memberCount,
    },
    isOwner: passLook.isOwner ?? isOwner,
    // The page's Travellers card shows who's going: the ticket says your role.
    role: trip.myRole || null,
    hostName: passLook.host ?? null,
    showYear: passLook.showYear ?? false,
  };
  // A copy for the rip when the trip is deleted (see removeTrip), and for the
  // flight back to My Trips.
  ticketCopy.current = <TripBoardingPass {...passProps} />;
  // The last days before the trip (3 days out to the day it starts): the
  // page leads with what's left (Before you go, announcements, polls).
  const untilStart = daysUntil(trip.startDate);
  const almostThere = (trip.status || '').toLowerCase() !== 'completed'
    && untilStart != null && untilStart >= 0 && untilStart <= 3;
  const createdOn = trip.createdAt ? formatDay(new Date(trip.createdAt), true) : null;

  // Shared by the Saved spots card and list layouts.
  const spotInfo = (place) => {
    const dest = destByPlaceId[place.id];
    const area = areaFromAddress(place.vicinity, dest?.name);
    const distance = formatCentreDistance(distanceKm(place, dest));
    return {
      // Distance first: if the line runs out of room, the area gets the "…".
      locationLine: [distance, area].filter(Boolean).join(' · '),
      section: PLACE_FILTERS.find((f) => f.key === sectionKeyFor(place.category)),
      thumb: placeThumbFor(place),
    };
  };
  const spotLabel = (place, locationLine) => [
    place.placeName,
    locationLine,
    place.rating > 0 ? `rated ${place.rating}` : null,
  ].filter(Boolean).join(', ');
  const renderRemoveSpot = (place, style, iconSize) => {
    if (!canEdit) return null;
    // Still being added (saved in the background): a small spinner instead.
    if (String(place.id).startsWith('pending-')) {
      return (
        <View style={style}>
          <ActivityIndicator size="small" color={COLORS.textMuted} />
        </View>
      );
    }
    return (
      <TouchableOpacity
        style={style}
        onPress={() => openSpotOptions(place)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`Options for ${place.placeName}: move to another list or remove`}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="ellipsis-horizontal" size={iconSize} color={COLORS.textSecondary} />
      </TouchableOpacity>
    );
  };

  // Stays in Saved spots: each one's colour, the same as its piece in Trip at
  // a glance's "Where you'll stay" bar (by the order you sleep there).
  // (Worked out here, not in a hook: this is past the screen's early returns.)
  const stayColorById = (() => {
    const out = {};
    const days = tripDays(trip, sortedDestinations);
    if (!days.length || !planItems) return out;
    summarizePlan(planItems, days).stays.forEach((st, i) => {
      if (st.key && out[st.key] == null) out[st.key] = STAY_COLORS[i % STAY_COLORS.length];
    });
    return out;
  })();
  const tripStartDay = itinDay(trip?.startDate);

  /**
   * A stay's extra lines: its nights ("3 nights · Sat 13 Dec → Tue 16 Dec")
   * and N1–3 against the trip's nights; where it's booked ("via Airbnb"),
   * and the check-in / out times.
   */
  const stayInfo = (place) => {
    const n = stayNights(place);
    const count = n ? n.to - n.from : 0;
    const first = n && tripStartDay != null ? n.from - tripStartDay + 1 : null;
    const nightsTag = first != null && first > 0 ? (count > 1 ? `N${first}–${first + count - 1}` : `N${first}`) : null;
    const url = (place.bookingUrl || '').trim();
    let via = null;
    if (/^https?:\/\//i.test(url)) {
      const host = url.replace(/^https?:\/\//i, '').split('/')[0].replace(/^www\./i, '').toLowerCase();
      via = /airbnb\./.test(host) ? 'Airbnb'
        : /booking\.com/.test(host) ? 'Booking.com'
          : /agoda\./.test(host) ? 'Agoda'
            : /makemytrip\./.test(host) ? 'MakeMyTrip'
              : /goibibo\./.test(host) ? 'Goibibo'
                : /expedia\./.test(host) ? 'Expedia'
                  : /hotels\.com/.test(host) ? 'Hotels.com'
                    : host;
    }
    const times = [place.checkInTime && `in ${place.checkInTime}`, place.checkOutTime && `out ${place.checkOutTime}`].filter(Boolean);
    return {
      nightsLine: n ? `${count} ${count === 1 ? 'night' : 'nights'} · ${itinDayLabel(n.from)} → ${itinDayLabel(n.to)}` : null,
      nightsTag,
      bookingLine: [via && `via ${via}`, ...times].filter(Boolean).join(' · '),
      url: via ? url : null,
      color: stayColorById[place.id] || STAY_COLORS[0],
    };
  };
  const openBooking = (url) => {
    Linking.openURL(url).catch(() => showAlert("Couldn't open the booking", 'Check the link in the stay.'));
  };

  // One saved stay's row: its nights and booking, so it isn't just a name.
  const renderStayRow = (place, index) => {
    const { thumb, locationLine } = spotInfo(place);
    const st = stayInfo(place);
    // Hand-made stays (no photo): the line under the nights says where it's
    // booked, or else where it is.
    const second = st.bookingLine || (place.isCustom ? locationLine : null);
    return (
      <FadeInCard key={place.id} index={index} instant={spotsSwitched.current}>
        <TouchableOpacity
          style={styles.placeRow}
          onPress={() => openPlace(place)}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel={[place.placeName, st.nightsLine || 'no nights set', st.bookingLine].filter(Boolean).join(', ')}
        >
          {thumb ? (
            <View>
              <LazyPhoto
                uri={thumb}
                style={[styles.placeThumb, styles.placeThumbWaiting]}
                onError={() => setBrokenPlaceImages((prev) => ({ ...prev, [place.id]: true }))}
              />
              {!!st.nightsTag && (
                <View style={[styles.stayTagOnPhoto, { backgroundColor: st.color }]}>
                  <Text style={styles.stayTagText}>{st.nightsTag}</Text>
                </View>
              )}
            </View>
          ) : (
            <View style={[styles.placeThumb, styles.stayTile, { backgroundColor: st.color }]}>
              <Ionicons name="bed" size={22} color={COLORS.white} />
              {!!st.nightsTag && <Text style={styles.stayTileTag}>{st.nightsTag}</Text>}
            </View>
          )}
          <View style={styles.placeRowBody}>
            <Text style={styles.placeRowName} numberOfLines={1}>{place.placeName}</Text>
            <Text style={[styles.placeRowArea, !st.nightsLine && styles.stayNoNights]} numberOfLines={1}>
              {st.nightsLine || 'No nights set'}
            </Text>
            {second ? (
              <Text style={styles.placeRowArea} numberOfLines={1}>{second}</Text>
            ) : place.rating > 0 ? (
              <RatingRow rating={place.rating} reviews={place.userRatingsTotal} style={styles.placeRowRating} />
            ) : null}
          </View>
          {!!st.url && (
            <TouchableOpacity
              style={styles.removePlaceButton}
              onPress={() => openBooking(st.url)}
              hitSlop={6}
              accessibilityRole="link"
              accessibilityLabel={`Open the booking for ${place.placeName}`}
            >
              <Ionicons name="open-outline" size={18} color={COLORS.accentText} />
            </TouchableOpacity>
          )}
          {renderRemoveSpot(place, styles.removePlaceButton, 17)}
        </TouchableOpacity>
      </FadeInCard>
    );
  };

  // One saved spot's row (Saved spots list).
  const renderSpotRow = (place, index) => {
    if (isStay(place)) return renderStayRow(place, index);
    const { locationLine, section, thumb } = spotInfo(place);
    return (
      <FadeInCard key={place.id} index={index} instant={spotsSwitched.current}>
        <TouchableOpacity
          style={styles.placeRow}
          onPress={() => openPlace(place)}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel={spotLabel(place, locationLine)}
        >
          {thumb ? (
            <LazyPhoto
              uri={thumb}
              style={[styles.placeThumb, styles.placeThumbWaiting]}
              onError={() => setBrokenPlaceImages((prev) => ({ ...prev, [place.id]: true }))}
            />
          ) : (
            <View style={[styles.placeThumb, styles.placeImagePlaceholder]}>
              <Ionicons name={section?.icon || 'bookmark-outline'} size={20} color={COLORS.textMuted} />
            </View>
          )}
          <View style={styles.placeRowBody}>
            <Text style={styles.placeRowName} numberOfLines={1}>{place.placeName}</Text>
            {!!locationLine && (
              <Text style={styles.placeRowArea} numberOfLines={1}>{locationLine}</Text>
            )}
            {place.rating > 0 && (
              <RatingRow rating={place.rating} reviews={place.userRatingsTotal} style={styles.placeRowRating} />
            )}
          </View>
          {renderRemoveSpot(place, styles.removePlaceButton, 17)}
        </TouchableOpacity>
      </FadeInCard>
    );
  };
  // The All tab groups its rows under Stays, Food and Activities.
  const spotGroups = PLACE_FILTERS
    .filter((f) => f.key !== 'all')
    .map((f) => ({ ...f, places: shownPlaces.filter((p) => sectionKeyFor(p.category) === f.key) }))
    .filter((g) => g.places.length > 0);

  // The live toast sits under the header on Budget/Checklist (and under the
  // Itinerary's header with its dates), under the hero buttons elsewhere.
  const liveToastTop = activeTab === 'budget' || activeTab === 'checklist'
    ? tabHeaderHeight + SIZES.spacing_sm
    : activeTab === 'itinerary' ? insets.top + 186 : insets.top + 64;

  // ── Itinerary: the plan full screen, the days pinned on top; the map is a
  // button (the day full screen). ──
  const renderItinerary = () => (
      <View style={[styles.container, { backgroundColor: COLORS.backgroundWarm }]}>
        <ItineraryTab
          key={`itinerary-${tabRefreshKeys.itinerary || 0}`}
          trip={trip}
          liveKey={liveKey}
          sortedDests={sortedDestinations}
          canEdit={canEdit}
          onEditTripDates={() => openTripDates()}
          initialDay={itinStartDay}
          active={activeTab === 'itinerary'}
          focusSlot={itinFocusSlot}
          renderOverlay={setTabOverlay}
          onListScroll={onBarScroll}
          onBack={() => selectTab('overview')}
          headerRight={<ViewerFaces viewers={viewers} />}
          onOpenPoll={(id) => { setFocusPollId(id); selectTab('overview'); }}
          onTripChanged={loadTrip}
        />
      </View>
  );

  // ── Budget / Checklist: plain header like My Trips, no photo ──
  const renderWorkTab = (tabKey) => {
    const tabMeta = tripTabs.find((t) => t.key === tabKey);
    // Trip options (⋯) are on Overview only, so the right of the title row
    // holds the live viewers' faces; adding is the floating + (bottom right).
    return (
      <View style={[styles.container, { backgroundColor: COLORS.backgroundWarm }]}>
        <ScrollView
          ref={tabKey === 'budget' ? tabScrollRef : undefined}
          showsVerticalScrollIndicator={false}
          scrollEnabled={!tabScrollLocked}
          scrollEventThrottle={16}
          onScroll={(e) => { tabScrollPos.current.y = e.nativeEvent.contentOffset.y; onBarScroll(e); }}
          onLayout={(e) => {
            const p = tabScrollPos.current;
            p.viewH = e.nativeEvent.layout.height;
          }}
          onContentSizeChange={(_, h) => {
            const p = tabScrollPos.current;
            p.max = Math.max(0, h - p.viewH);
          }}
          contentContainerStyle={[styles.tabScroll, { paddingTop: tabHeaderHeight + SIZES.spacing_md }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setTabRefreshKeys((prev) => ({ ...prev, [tabKey]: (prev[tabKey] || 0) + 1 }));
                onRefresh();
              }}
              progressViewOffset={tabHeaderHeight}
              tintColor={COLORS.accent}
              colors={[COLORS.accent]}
            />
          }
        >
          <View key={`${tabKey}-${tabRefreshKeys[tabKey] || 0}`}>
              {tabKey === 'checklist' && (
                <ChecklistTab
                  tripId={trip.id}
                  canEdit={canEdit}
                  liveKey={liveKey}
                  members={trip.members}
                  tripStartDate={trip.startDate}
                  tripEndDate={trip.endDate}
                  tripPlace={primaryDestination?.name || trip.primaryDestination || ''}
                  playIntro={!checklistIntroPlayed.current}
                  onIntroPlayed={() => { checklistIntroPlayed.current = true; }}
                  openAddSheet={openChecklistAdd}
                  onAddSheetOpened={checklistAddOpened}
                />
              )}

              {tabKey === 'budget' && (
                <BudgetTab
                  trip={trip}
                  canEdit={canEdit}
                  liveKey={liveKey}
                  playIntro={!budgetIntroPlayed.current}
                  onIntroPlayed={() => { budgetIntroPlayed.current = true; }}
                  openBudgetSheet={openBudgetSheet}
                  onBudgetSheetOpened={() => setOpenBudgetSheet(false)}
                  openExpenseSheet={openExpenseSheet}
                  onExpenseSheetOpened={expenseSheetOpened}
                  focusExpense={focusExpense}
                  // A notification's expense: its window y to just under the header.
                  onRevealWindowY={(wy) => tabScrollRef.current?.scrollTo({
                    y: Math.max(0, tabScrollPos.current.y + wy - tabHeaderHeight - SIZES.spacing_md),
                    animated: true,
                  })}
                  // Content starts below the floating header (paddingTop), so
                  // y + spacing_md is where it sits; leave a small gap under the header.
                  onRevealY={(y) => tabScrollRef.current?.scrollTo({ y: Math.max(0, y + SIZES.spacing_md - SIZES.spacing_sm), animated: true })}
                  onBudgetSaved={({ totalBudget, currency }) =>
                    setTrip((prev) => prev && ({ ...prev, totalBudget, currency }))}
                />
              )}

          </View>
        </ScrollView>

        <ScreenHeader
          title={tabMeta?.title || tabMeta?.label || ''}
          subtitle={trip.name}
          // Keep a long trip name clear of the buttons on either side.
          titleInset={38 + SIZES.spacing_sm}
          onLayout={(e) => setTabHeaderHeight(e.nativeEvent.layout.height)}
        />
        {/* iPhone: the refresh spinner, below the header (see RefreshSpinner). */}
        <RefreshSpinner refreshing={refreshing} top={tabHeaderHeight} />

        {/* Back button sits on the white header, beside the title. */}
        <TouchableOpacity
          style={[styles.backButton, styles.backButtonOnHeader, { top: insets.top + SIZES.spacing_base }]}
          onPress={() => selectTab('overview')}
          accessibilityLabel="Back to overview"
          activeOpacity={0.8}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-back" size={22} color={COLORS.white} />
        </TouchableOpacity>
        {/* Checklist and Budget: a floating + (bottom right, above the tab
            bar); what it opens pours out of it. */}
        {tabKey === 'checklist' && canEdit && (
          <FloatingAddButton onPress={(at) => setOpenChecklistAdd(at || true)} accessibilityLabel="Add checklist item" />
        )}
        {tabKey === 'budget' && canEdit && (
          <FloatingAddButton onPress={(at) => setOpenExpenseSheet(at || true)} accessibilityLabel="Add expense" />
        )}
        {/* Who else is looking at the trip right now. */}
        <ViewerFaces
          viewers={viewers}
          style={[styles.tabHeaderFaces, { top: insets.top + SIZES.spacing_base + 4, right: SIZES.spacing_lg }]}
        />
      </View>
    );
  };

  // Overview sections that move with the trip's phase (see almostThere).
  // Who's going: the avatars, then the count and names (or who's here now).
  // In the travellers card, or in the agency card on an agency trip.
  const renderTravellerSummary = () => (
    <>
      <View style={styles.avatarStack}>
        {Array.from({ length: Math.min(travellerCount, 4) }, (_, i) => {
          const m = members[i];
          return (
            <View
              key={m?.userId || `t${i}`}
              style={[
                styles.avatar,
                styles.avatarSmall,
                i > 0 && styles.avatarOverlap,
                { zIndex: 10 - i, backgroundColor: m ? avatarColorFor(m.name) : COLORS.borderLight },
              ]}
            >
              {m?.photoUrl ? (
                <Image source={{ uri: cloudinarySized(m.photoUrl, IMAGE_WIDTH.AVATAR) }} style={[StyleSheet.absoluteFill, { borderRadius: 999 }]} contentFit="cover" />
              ) : m ? (
                <Text style={styles.avatarTextSmall}>{initialsFor(m.name)}</Text>
              ) : (
                <Ionicons name="person" size={13} color={COLORS.textMuted} />
              )}
              {!!m && viewingIds.has(m.userId) && <View style={styles.hereDot} />}
            </View>
          );
        })}
        {travellerCount > 4 && (
          // Grows into a pill for two digits (+46), so the count fits.
          <View style={[styles.avatarMore, styles.avatarOverlap]}>
            <Text style={[styles.avatarMoreText, travellerCount - 4 >= 10 && styles.avatarMoreTextSmall]} numberOfLines={1}>
              +{travellerCount - 4}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.travellersText}>
        <Text style={styles.travellersTitle} numberOfLines={1}>
          {travellerCount} {travellerCount === 1 ? 'traveller' : 'travellers'}
        </Text>
        {hereNow ? (
          <View style={styles.hereRow}>
            <View style={styles.hereRowDot} />
            <Text style={styles.hereText} numberOfLines={1}>{hereNow}</Text>
          </View>
        ) : (members.length > 0 || openSeats > 0) && (
          <Text style={styles.travellersNames} numberOfLines={1}>
            {[
              members.map((m) => (m.name || '').split(' ')[0]).filter(Boolean).join(', '),
              openSeats > 0 ? `${openSeats} yet to join` : null,
            ].filter(Boolean).join(' · ')}
          </Text>
        )}
      </View>
    </>
  );

  // The trip's description, if it has one: its own card, titled. Under the
  // ticket, or (`inList`) among the cards further down, spaced like them.
  const renderDescription = (inList = false) => (
    !!trip.description && (
      <View style={[styles.ticketBottom, styles.descriptionCard, inList && styles.descriptionInList]}>
        <View style={styles.descriptionHead}>
          <Ionicons name="document-text-outline" size={15} color={COLORS.primaryLight} />
          <Text style={styles.descriptionTitle}>About this trip</Text>
        </View>
        <Text style={styles.description}>{trip.description}</Text>
      </View>
    )
  );
  const renderDestinationsCard = () => (
    <>
          {/* Destinations card: the trip's stops, to read (each stop's ⋯ has
              its options). Saved spots has its own stop chips. */}
          <View style={styles.card}>
          <View style={styles.sectionHeaderRow}>
            <SectionTitle icon="navigate" tint="#ECF1F5" color={COLORS.primaryLight} title="Destinations" />
            {canEdit && (
              <TouchableOpacity
                style={styles.addStopButton}
                onPress={() => setDestSheet({ mode: 'add' })}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Add a destination"
              >
                <Ionicons name="add" size={18} color={COLORS.accentText} />
                <Text style={styles.addStopText}>Add stop</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={styles.timeline}>
            {sortedDestinations.map((d, i) => {
              const multi = sortedDestinations.length > 1;
              // A single stop saved without its own dates (trips created
              // before stops were dated) shows the trip's dates.
              const undated = !d.startDate && !d.endDate;
              const range = !multi && undated
                ? formatDateRange(trip.startDate, trip.endDate)
                : formatDateRange(d.startDate, d.endDate);
              const count = (d.places || []).length;
              const isPrimary = d.id === primaryDestination?.id;
              return (
                <View
                  key={d.id}
                  style={styles.timelineRow}
                >
                  <View style={styles.timelineRail}>
                    <View style={[styles.timelineDot, styles.timelineDotActive]}>
                      <Text style={styles.timelineDotText}>{i + 1}</Text>
                    </View>
                    {i < sortedDestinations.length - 1 && <View style={styles.timelineLine} />}
                  </View>
                  <View style={styles.timelineBody}>
                    <View style={styles.timelineText}>
                      <View style={styles.timelineNameRow}>
                        <Text style={styles.timelineName} numberOfLines={1}>{d.name}</Text>
                        {isPrimary && multi && (
                          <View style={styles.primaryBadge}>
                            <Text style={styles.primaryBadgeText}>Primary</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.timelineMeta} numberOfLines={1}>
                        {range || 'Dates not set'} · {d.saving ? 'Adding…' : `${count} ${count === 1 ? 'place' : 'places'}`}
                      </Text>
                    </View>
                    {!d.saving && canEdit && (
                      <TouchableOpacity
                        style={styles.timelineMore}
                        onPress={() => openDestinationMenu(d, isPrimary)}
                        accessibilityRole="button"
                        accessibilityLabel={`Options for ${d.name}`}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="ellipsis-horizontal" size={18} color={COLORS.textSecondary} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </View>

          </View>
    </>
  );
  const renderGlanceCard = () => (
    <>
          {/* Trip at a glance: where you sleep, then what each day holds, kept
              short (what a traveller, or an agency's customer, wants to see). */}
          {(() => {
            const days = tripDays(trip, sortedDestinations);
            if (!days.length || planItems == null) return null;
            const { stays, days: planned } = summarizePlan(planItems, days);
            if (!stays.length && !planned.length && !canEdit) return null;
            const multiStop = sortedDestinations.length > 1;
            const openDay = (day) => { setItinStartDay(day); selectTab('itinerary'); };
            return (
              <View style={styles.card}>
                <View style={styles.sectionHeaderRow}>
                  <SectionTitle icon="list" tint="#FDEFEA" color={COLORS.accent} title="Trip at a glance" />
                  {(stays.length > 0 || planned.length > 0) && (
                    <TouchableOpacity
                      onPress={() => selectTab('itinerary')}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel="Open the full itinerary"
                    >
                      <Text style={styles.glanceLink}>Full plan</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {!stays.length && !planned.length ? (
                  <TouchableOpacity style={styles.glanceEmpty} onPress={() => selectTab('itinerary')} activeOpacity={0.85}>
                    <Text style={styles.glanceEmptyText}>
                      Nothing planned yet. Add stays and places to your days and they'll show up here.
                    </Text>
                    <Text style={styles.glanceLink}>Plan your days</Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    {/* Where you sleep: one bar across the nights, a piece per stay. */}
                    {stays.length > 0 && (
                      <>
                        <Text style={styles.glanceLabel}>Where you'll stay</Text>
                        <View style={styles.stayBar} accessible accessibilityLabel={stays.map((st) => `${st.title}, ${nightsLabel(st.fromNight, st.toNight)}`).join('; ')}>
                          {stays.map((st, i) => (
                            <View key={`${st.key}-${st.fromNight}`} style={[styles.stayPiece, { flex: st.toNight - st.fromNight + 1 }]}>
                              <View style={[styles.stayPieceBar, { backgroundColor: STAY_COLORS[i % STAY_COLORS.length] }]} />
                              <Text style={styles.stayPieceName} numberOfLines={2}>{st.title}</Text>
                              <Text style={styles.stayPieceNights} numberOfLines={1}>
                                {st.fromNight === st.toNight ? `N${st.fromNight}` : `N${st.fromNight}–${st.toNight}`}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </>
                    )}

                    {/* Day by day: a tile a day, swiped sideways. */}
                    {planned.length > 0 && (
                      <>
                        <Text style={[styles.glanceLabel, stays.length > 0 && styles.glanceLabelGap]}>Day by day</Text>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          style={styles.dayTiles}
                          contentContainerStyle={styles.dayTilesContent}
                        >
                          {planned.map((d, i) => {
                            const MAX = 4;
                            const icons = d.items.slice(0, MAX);
                            const extra = d.items.length - icons.length;
                            // The stop, where it changes (or first), on multi-stop trips.
                            const showStop = multiStop && d.stopName && (i === 0 || planned[i - 1].stopName !== d.stopName);
                            return (
                              <TouchableOpacity
                                key={d.day}
                                style={styles.dayTile}
                                onPress={() => openDay(d.day)}
                                activeOpacity={0.8}
                                accessibilityRole="button"
                                accessibilityLabel={`Day ${d.index + 1}, ${itinDayLabel(d.day)}: ${d.items.map((it) => it.title).join(', ')}. Open this day`}
                              >
                                <Text style={styles.dayTileNum}>Day {d.index + 1}</Text>
                                <Text style={styles.dayTileDate} numberOfLines={1}>{itinDayLabel(d.day)}</Text>
                                <Text style={styles.dayTileStop} numberOfLines={1}>{showStop ? d.stopName : ' '}</Text>
                                <View style={styles.dayTileIcons}>
                                  {icons.map((it, j) => {
                                    const cat = ITINERARY_CATEGORY[it.category] || ITINERARY_CATEGORY.custom;
                                    return (
                                      <View key={it.id ?? j} style={[styles.dayTileIcon, { backgroundColor: cat.tint }]}>
                                        <Ionicons name={cat.icon} size={12} color={cat.color} />
                                      </View>
                                    );
                                  })}
                                  {extra > 0 && <Text style={styles.dayTileExtra}>+{extra}</Text>}
                                </View>
                                <Text style={styles.dayTileCount}>
                                  {d.items.length === 1 ? '1 stop' : `${d.items.length} stops`}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </>
                    )}
                  </>
                )}
              </View>
            );
          })()}
    </>
  );

  const renderOverview = () => (
    <View style={styles.container}>

      <Animated.ScrollView
        ref={overviewScrollRef}
        showsVerticalScrollIndicator={false}
        // Sheets opened from Overview's cards (announcements, polls) sit
        // inside this in the tree: with the keyboard up, their buttons take
        // the first tap (not just closing the keyboard).
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
          listener: (e) => { onOverviewScroll(e); spotsArea.current?.check(); },
        })}
        // Back on Overview: return to where you were once the page is tall enough.
        onMomentumScrollEnd={() => spotsArea.current?.check()}
        onContentSizeChange={(w, h) => {
          spotsArea.current?.check();
          const y = restoreOverviewYRef.current;
          if (y == null || h < y) return;
          restoreOverviewYRef.current = null;
          overviewScrollRef.current?.scrollTo({ y, animated: false });
        }}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.accent} colors={[COLORS.accent]} progressViewOffset={insets.top} />
        }
      >
        {/* Agency trip, for its own people: no photo (a work page). The
            compact bar is up from the start, so this just clears it. */}
        {agencyStaff && <View style={{ height: insets.top + STAFF_BAR_H }} />}
        {/* Hero: stop photos (swipe); scrolls with the page. */}
        {!agencyStaff && (
        <Animated.View style={{ transform: [{ scale: heroSettle }] }}>
        <TripHero
          title={null}
          countdown={null}
          photos={heroPhotos}
          height={HERO_HEIGHT}
          bottomInset={SIZES.spacing_lg}
        >
          {/* Round buttons on the photo, like the place page. */}
          <View style={[styles.heroControls, { top: insets.top + SIZES.spacing_sm }]} pointerEvents="box-none">
            {heroRoundButton('chevron-back', goBack, 'Go back')}
            <View style={styles.headerRight}>
                <ViewerFaces viewers={viewers} />
                {heroRoundButton('ellipsis-horizontal', () => openTripMenu('hero'), 'Trip options', deletingTrip || leavingTrip, heroMenuRef, tripMenu.isHidden('hero'))}
              </View>
          </View>
        </TripHero>
        </Animated.View>
        )}

        {/* Sheet overlapping the hero */}
        <View style={[styles.sheet, agencyStaff && styles.sheetFlat]}>

          {(
          <>
          {/* Summary: status + dates, three key numbers, and who's going
              (opens the Travellers sheet to see everyone and invite friends). */}
          <Animated.View
            ref={summaryRef}
            style={[styles.ticket, { opacity: summaryReveal }]}
            onLayout={sendPassTarget}
          >
            {/* The trip's ticket (the same one that prints when it's
                created): its route, dates, stops, spots and crew, and a stub
                with the countdown and the invite QR. Tap the dates to change them. */}
            {agencyStaff ? (
              // Agency trip, for its own people: where it stands and Send,
              // in place of the traveller's ticket.
              <AgencyTripHeader
                trip={trip}
                customersJoined={members.filter((m) => (m.role || '').toLowerCase() === 'viewer').length}
                onPressDates={canEdit ? () => openTripDates() : undefined}
                travellers={renderTravellerSummary()}
                travellersLabel={`${travellerCount} ${travellerCount === 1 ? 'traveller' : 'travellers'}${openSeats > 0 ? `, ${openSeats} yet to join` : ''}`}
                onTravellers={() => setTravellersOpen(true)}
                onSend={() => setTravellersOpen(true)}
                onSendLayout={setSendBottom}
                refreshKey={travellersOpen ? 'open' : 'closed'}
              />
            ) : (
              <Animated.View ref={ticketPassRef} collapsable={false} style={{ opacity: ticketFade }}>
                {/* Only the DATES field changes the dates, not the whole ticket. */}
                <TripBoardingPass
                  {...passProps}
                  onPressDates={canEdit ? openTripDates : undefined}
                />
              </Animated.View>
            )}
            {!almostThere && renderDescription()}
            {/* Under the ticket, its own card: who's going and Invite. */}
            {!agencyStaff && (
            <View style={styles.ticketBottom}>

            <TouchableOpacity
              ref={inviteTipRef}
              style={styles.travellersRow}
              onPress={() => setTravellersOpen(true)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`${travellerCount} ${travellerCount === 1 ? 'traveller' : 'travellers'}${openSeats > 0 ? `, ${openSeats} yet to join` : ''}${quickInvite ? ', invite friends' : ''}`}
            >
              {renderTravellerSummary()}
              {quickInvite ? (
                <TouchableOpacity
                  style={styles.inviteButton}
                  onPress={inviteNow}
                  activeOpacity={0.85}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Invite friends"
                >
                  <Ionicons name="person-add" size={14} color={COLORS.white} />
                  <Text style={styles.inviteButtonText}>Invite</Text>
                </TouchableOpacity>
              ) : null}
              {/* The invite QR (it used to be on the ticket): a friend scans it to join. */}
              {quickInvite && !!inviteLink && (
                <TouchableOpacity
                  style={styles.qrButton}
                  onPress={() => setQrOpen(true)}
                  activeOpacity={0.85}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Show the invite QR code"
                >
                  <Ionicons name="qr-code-outline" size={17} color={COLORS.textPrimary} />
                </TouchableOpacity>
              )}
              {!quickInvite && (
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
              )}
            </TouchableOpacity>
            </View>
            )}
          </Animated.View>

          {/* Announcements from the owner (flight details, meeting points...).
              Owner: post / edit / delete. Others: shown once there's one. */}
          {/* The last days before the trip: what's left, first. */}
          {almostThere && (
            <BeforeYouGoCard
              trip={passProps.trip}
              until={untilStart}
              days={tripDays(trip, sortedDestinations)}
              planItems={planItems}
              weather={weather}
              onOpenDay={(day) => { setItinStartDay(day); selectTab('itinerary'); }}
              onOpenChecklist={() => selectTab('checklist')}
            />
          )}

          {/* The agency that made this trip: who to call (customers only). */}
          {!!trip.agency && !agencyStaff && (
            <AgencyTripCard
              agency={trip.agency}
              tripName={trip.name}
              isOwner={isOwner}
              onSend={canInvite ? () => setTravellersOpen(true) : undefined}
              reportFrom={{ tripId: trip.id }}
            />
          )}

          {/* Agency trips: price, what's included, pickup, who to call. The
              agency edits it (and is asked to fill it in); customers see it. */}
          {isAgencyTrip && (
            <PackageCard
              pkg={trip.package}
              onEdit={canInvite ? () => setPackageOpen(true) : undefined}
            />
          )}

          <View ref={announcementsRef} collapsable={false}>
            <AnnouncementsCard
              tripId={trip.id}
              isOwner={isOwner}
              liveKey={liveKey}
              highlight={almostThere}
              flash={flashCard === 'announcements'}
            />
          </View>

          {/* Polls: "Dinner on Day 2: where?". Owner and members start and vote;
              viewers see them once there are any. */}
          {!isAgencyTrip && <PollsCard
            trip={trip}
            sortedDests={sortedDestinations}
            canEdit={canEdit}
            liveKey={liveKey}
            onItineraryChanged={(item) => setPlanItems((prev) => (prev ? [...prev, item] : prev))}
            focusPollId={focusPollId}
            // Its top a little under the header bar.
            onReveal={(y) => overviewScrollRef.current?.scrollTo({
              y: Math.max(0, overviewYRef.current + y - insets.top - 90),
              animated: true,
            })}
            onFocused={() => setFocusPollId(null)}
          />}

          {renderDestinationsCard()}

          {/* Saved spots: the stop in the header ("in Bengaluru ▾", a
              dropdown on multi-stop trips), one Add, and the list grouped
              under Stays / Food / Activities. */}
          <View style={styles.card} ref={savedSpotsRef} collapsable={false}>
            <ArrivalGlow active={flashCard === 'spots'} radius={SIZES.radius_xl} />
            <View style={styles.sectionHeaderRow}>
              <View style={styles.flexShrink}>
                <View style={styles.placesTitleRow}>
                  <SectionTitle icon="bookmark" tint="#FDEFEA" color={COLORS.accent} title="Saved spots" />
                  <Text style={styles.sectionCount}>{shownPlaces.length}</Text>
                </View>
                {!!addTarget && (multiStop ? (
                  <TouchableOpacity
                    ref={spotsStopRef}
                    style={styles.spotsWhereRow}
                    onPress={spotsStopMenu ? undefined : openSpotsStopMenu}
                    activeOpacity={0.7}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Showing ${addTarget.name}. Change stop`}
                  >
                    <Text style={[styles.spotsWhere, styles.spotsWhereSwitch]} numberOfLines={1}>
                      in {addTarget.name.split(',')[0]}
                    </Text>
                    <Ionicons name="chevron-down" size={15} color={COLORS.accentText} />
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.spotsWhere} numberOfLines={1}>in {addTarget.name.split(',')[0]}</Text>
                ))}
              </View>
              {canEdit && !!addTarget?.googlePlaceId && (
                <TouchableOpacity
                  style={styles.addStopButton}
                  onPress={openAddPlaces}
                  activeOpacity={0.7}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${addSection.noun} in ${addTarget.name}`}
                >
                  <Ionicons name="add" size={18} color={COLORS.accentText} />
                  <Text style={styles.addStopText}>Add</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Not re-made per stop: the same list, its contents swapped while faded out. */}
            <Animated.View style={[styles.placeList, { opacity: spotsFade }]}>
              {tabPlaces.length === 0 ? (
                <View style={styles.emptyPlaces}>
                  <Ionicons name={activeSection.icon} size={36} color={COLORS.textMuted} />
                  <Text style={styles.emptyTitle}>No {activeSection.noun} yet</Text>
                  <Text style={styles.emptySubtitle}>
                    {canEdit
                      ? `Find ${addSection.noun} in ${addTarget?.name || 'this stop'} and add them to the trip.`
                      : 'Nothing has been saved here yet.'}
                  </Text>
                  {/* Short on purpose: the stop is already picked above, and a
                      long stop name in the button wrapped onto two lines. */}
                  {canEdit && !!addTarget?.googlePlaceId && (
                    <TouchableOpacity
                      style={styles.emptyButton}
                      onPress={openAddPlaces}
                      activeOpacity={0.9}
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${addSection.noun} in ${addTarget.name}`}
                    >
                      <Ionicons name="add" size={18} color={COLORS.white} />
                      <Text style={styles.emptyButtonText} numberOfLines={1}>Add {addSection.noun}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                // Past 5 spots the list scrolls inside the card (about 5 rows show).
                <LazyPhotoArea ref={spotsArea} clip>
                <ScrollView
                  onScroll={() => spotsArea.current?.check()}
                  onMomentumScrollEnd={() => spotsArea.current?.check()}
                  scrollEventThrottle={32}
                  style={tabPlaces.length > SPOTS_LIST_PREVIEW ? { maxHeight: SPOTS_LIST_MAX_HEIGHT } : null}
                  contentContainerStyle={styles.placeRows}
                  nestedScrollEnabled
                  scrollEnabled={tabPlaces.length > SPOTS_LIST_PREVIEW}
                  showsVerticalScrollIndicator={tabPlaces.length > SPOTS_LIST_PREVIEW}
                >
                  {placeTab === 'all'
                    ? (() => {
                      let index = 0;
                      return spotGroups.map((g, gi) => (
                        <View key={g.key} style={styles.spotGroup}>
                          <View style={[styles.spotGroupHeading, gi === 0 && { marginTop: 0 }]} accessibilityRole="header">
                            <Ionicons name={g.icon} size={14} color={COLORS.textMuted} />
                            <Text style={styles.spotGroupTitle}>{g.label}</Text>
                            <Text style={styles.spotGroupCount}>{g.places.length}</Text>
                          </View>
                          {g.places.map((place) => renderSpotRow(place, index++))}
                        </View>
                      ));
                    })()
                    : tabPlaces.map((place, index) => renderSpotRow(place, index))}
                </ScrollView>
                </LazyPhotoArea>
              )}
            </Animated.View>
            {tabPlaces.length > 0 && <GoogleMapsLogo style={styles.googleLogo} />}
          </View>

          {/* The plan, then (in the last days before the trip) About this trip. */}
          {renderGlanceCard()}
          {almostThere && renderDescription(true)}

          {/* Budget + Itinerary: compact side-by-side tiles; tap to open the tab. */}
          {(() => {
            // No budget on an agency trip (its Budget tab is hidden too).
            const showBudget = !isAgencyTrip && (trip.totalBudget > 0 || canEdit || spentTotal > 0);
            const planDays = tripDays(trip, sortedDestinations);
            const showPlan = planDays.length > 0;
            if (!showBudget && !showPlan) return null;

            let budgetTile = null;
            if (showBudget) {
              const total = trip.totalBudget || 0;
              const spent = spentTotal || 0;
              const ratio = total > 0 ? spent / total : 0;
              const barColor = ratio >= 1 ? COLORS.error : ratio >= 0.8 ? '#C94016' : '#327956';
              const setUp = !total && canEdit;
              budgetTile = (
                <TouchableOpacity
                  style={[styles.card, styles.tile]}
                  onPress={() => {
                    if (setUp) setOpenBudgetSheet(true);
                    selectTab('budget');
                  }}
                  activeOpacity={0.9}
                  accessibilityRole="button"
                  accessibilityLabel={setUp ? 'Set a budget for this trip' : 'Open budget'}
                >
                  <View style={styles.tileHeader}>
                    <SectionTitle icon="wallet" tint="#FCE9E3" color="#B7421F" title="Budget" />
                  </View>
                  {setUp ? (
                    <>
                      <Text style={styles.tileValueMuted}>Not set</Text>
                      <Text style={styles.tileLink}>+ Set budget</Text>
                    </>
                  ) : (
                    <>
                      <Text style={styles.tileValue} numberOfLines={1}>
                        {formatBudget(spent, trip.currency) || '0'}
                      </Text>
                      <Text style={styles.tileSub} numberOfLines={1}>
                        {total ? `of ${formatBudget(total, trip.currency)}` : 'spent'}
                      </Text>
                      {total > 0 && (
                        <View style={styles.progressTrack}>
                          <View
                            style={[
                              styles.progressFill,
                              { width: `${Math.min(100, Math.round(ratio * 100))}%`, backgroundColor: barColor },
                            ]}
                          />
                        </View>
                      )}
                    </>
                  )}
                </TouchableOpacity>
              );
            }

            let planTile = null;
            if (showPlan) {
              const list = planItems || [];
              const firstDay = planDays[0].day;
              const lastDay = planDays[planDays.length - 1].day;
              const inTrip = list.filter((it) => {
                const d = itinDay(it.scheduledDate);
                return d >= firstDay && d <= lastDay;
              });
              const fromDay = Math.max(itinToday(), firstDay);
              const next = inTrip
                .filter((it) => itinDay(it.scheduledDate) >= fromDay)
                .sort((a, b) => itinDay(a.scheduledDate) - itinDay(b.scheduledDate) || compareByTime(a, b))[0];
              const plannedDays = new Set(inTrip.map((it) => itinDay(it.scheduledDate))).size;
              planTile = (
                <TouchableOpacity
                  style={[styles.card, styles.tile]}
                  onPress={() => selectTab('itinerary')}
                  activeOpacity={0.9}
                  accessibilityRole="button"
                  accessibilityLabel={`Open itinerary, ${plannedDays} of ${planDays.length} days planned`}
                >
                  <View style={styles.tileHeader}>
                    <SectionTitle icon="calendar" tint="#ECF1F5" color={COLORS.primaryLight} title="Itinerary" />
                  </View>
                  <Text style={styles.tileValue} numberOfLines={1}>
                    {plannedDays}<Text style={styles.tileValueOf}>{` / ${planDays.length}`}</Text>
                  </Text>
                  <Text style={styles.tileSub} numberOfLines={1}>
                    {next ? `Next: ${next.title}` : inTrip.length ? 'All done' : 'days planned'}
                  </Text>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.round((plannedDays / planDays.length) * 100)}%`,
                          backgroundColor: COLORS.primaryLight,
                        },
                      ]}
                    />
                  </View>
                </TouchableOpacity>
              );
            }

            return (
              <View style={styles.tilesRow}>
                {budgetTile}
                {planTile}
              </View>
            );
          })()}

          {/* Map card */}
          {mapPlaces.some((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude)) && (
            <View style={styles.card}>
              <View style={styles.sectionHeaderRow}>
                <SectionTitle icon="map" tint="#E8F5EE" color="#327956" title="On the map" />
              </View>
              <TripMap places={mapPlaces} onPressPlace={(p) => openPlace(p.raw)} />
            </View>
          )}

          {!!createdOn && <Text style={styles.createdText}>Created {createdOn}</Text>}
          </>
          )}
        </View>
      </Animated.ScrollView>

      {/* Compact bar that fades in once the photo scrolls away (same as the place page). */}
      <Animated.View
        style={[
          styles.stickyHeader,
          agencyStaff && styles.stickyHeaderStaff,
          { opacity: agencyStaff ? 1 : headerOpacity, paddingTop: insets.top },
        ]}
        pointerEvents={agencyStaff || darkStatusBar ? 'auto' : 'none'}
      >
        <TouchableOpacity style={styles.stickyButton} onPress={goBack} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        {/* Agency staff: the name joins the bar once the card's name has scrolled under it. */}
        <Animated.Text style={[styles.stickyTitle, agencyStaff && { opacity: staffTitleOpacity }]} numberOfLines={1}>{trip.name}</Animated.Text>
        {/* Faces sit left of ⋯ (owner: edit or delete; others: leave). */}
        <ViewerFaces viewers={viewers} style={styles.stickyFaces} />
        {/* Agency staff, scrolled past the card's Send: a small one here. */}
        {agencyStaff && (
          <Animated.View style={{ opacity: stickySendOpacity }} pointerEvents={stickySend ? 'auto' : 'none'}>
            <TouchableOpacity
              style={styles.stickySend}
              onPress={() => setTravellersOpen(true)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Send to customers"
              accessibilityElementsHidden={!stickySend}
              importantForAccessibility={stickySend ? 'auto' : 'no-hide-descendants'}
            >
              <Ionicons name="paper-plane" size={14} color={COLORS.white} />
              <Text style={styles.stickySendText}>Send</Text>
            </TouchableOpacity>
          </Animated.View>
        )}
        <TouchableOpacity
          ref={stickyMenuRef}
          style={[styles.stickyButton, tripMenu.isHidden('sticky') && { opacity: 0 }]}
          onPress={() => openTripMenu('sticky')}
          disabled={deletingTrip || leavingTrip}
          accessibilityLabel="Trip options"
          accessibilityHint={isOwner ? 'Edit or delete this trip' : 'Leave this trip'}
        >
          {/* Deleting or leaving: the ⋯ spins (no full-screen loader). */}
          {deletingTrip || leavingTrip
            ? <ActivityIndicator size="small" color={COLORS.textPrimary} />
            : <Ionicons name="ellipsis-horizontal" size={20} color={COLORS.textPrimary} />}
        </TouchableOpacity>
      </Animated.View>

      <DestinationSheet
        visible={!!destSheet}
        existingPlaceIds={sortedDestinations.map((d) => d.googlePlaceId)}
        suggestedStart={sortedDestinations[sortedDestinations.length - 1]?.endDate || null}
        otherStops={sortedDestinations
          .filter((d) => d.id !== destSheet?.dest?.id)
          // A lone undated stop (older trips) covers the trip's own dates.
          .map((d) => (sortedDestinations.length === 1 && !d.startDate && !d.endDate
            ? { ...d, startDate: trip?.startDate || null, endDate: trip?.endDate || null }
            : d))}
        onClose={() => setDestSheet(null)}
        onSubmit={handleAddDestination}
      />

      <TripDatesSheet
        visible={!!datesSheet}
        stops={sortedDestinations}
        initialStopId={datesSheet?.stopId}
        tripDates={trip ? { startDate: trip.startDate, endDate: trip.endDate } : null}
        plans={planItems || peekItinerary(tripId)}
        onClose={() => setDatesSheet(null)}
        onSave={handleSaveDates}
      />

      {/* iPhone: the refresh spinner, below the status bar (see RefreshSpinner). */}
      <RefreshSpinner refreshing={refreshing} top={insets.top} />
      <InviteQrSheet
        visible={qrOpen}
        tripName={trip?.name || ''}
        links={shareLinks}
        joined={qrJoined}
        onShare={(role, link) => {
          setQrOpen(false);
          shareInvite(trip.name, { role, link })
            .catch((e) => showAlert('Could not share the invite', e?.message || 'Please try again.'));
        }}
        onClose={() => { setQrOpen(false); setQrJoined([]); }}
      />
      <TravellersSheet
        visible={travellersOpen}
        trip={trip}
        onClose={() => setTravellersOpen(false)}
        onChanged={loadTrip}
        onLeave={() => { setTravellersOpen(false); askToLeave(); }}
        onRegisterAgency={() => { setTravellersOpen(false); navigation.navigate('AgencyProfile', { from: 'trip' }); }}
      />
      {/* Waiting: the animated logo over the page (which can't be touched meanwhile). */}
    </View>
  );

  const renderTab = (key) => {
    if (key === 'overview') return renderOverview();
    if (key === 'itinerary') return renderItinerary();
    return renderWorkTab(key);
  };

  return (
    <View style={styles.container}>
      <StatusBar
        barStyle={activeTab === 'overview' && !darkStatusBar && !agencyStaff ? 'light-content' : statusBar}
        animated
      />
      {tripTabs.filter((t) => visitedTabs.includes(t.key)).map((t) => (
        <TabLayer key={t.key} active={activeTab === t.key} render={() => renderTab(t.key)} />
      ))}
      {activeTab === 'itinerary' && tabOverlay}
      {/* A hand-made stay opened from Overview's places. */}
      {!!trip && (
        <StaySheet
          visible={!!openStay}
          trip={trip}
          sortedDests={sortedDestinations}
          stay={openStay}
          canEdit={canEdit}
          onSaved={() => loadTrip()}
          onClose={() => setOpenStay(null)}
        />
      )}
      <LiveToast toast={liveToast} top={liveToastTop} />
      {editSheet}
      {isAgencyTrip && canInvite && (
        <PackageSheet
          visible={packageOpen}
          trip={trip}
          onClose={() => setPackageOpen(false)}
          onSaved={(pkg) => { setPackageOpen(false); setTrip((prev) => (prev ? { ...prev, package: pkg } : prev)); }}
        />
      )}
      {/* Saved spots' stop dropdown. */}
      <StopMenu
        anchor={activeTab === 'overview' ? spotsStopMenu : null}
        title="SAVED SPOTS IN"
        stops={sortedDestinations.filter((d) => !d.saving).map((d) => ({ id: d.id, name: d.name, count: (d.places || []).length }))}
        currentId={addTarget?.id}
        onPick={(d) => switchSpotsStop(d.id)}
        onClose={() => setSpotsStopMenu(null)}
      />
      {/* Trip options, grown out of the ⋯. */}
      {tripMenu.element}
    </View>
  );
}

/**
 * One trip tab, kept built after its first visit. A hidden tab is moved off
 * screen (so its scroll position, map and data stay as they were) and isn't
 * re-rendered until it's shown again.
 */
const TabLayer = React.memo(
  function TabLayer({ active, render }) {
    const styles = useStyles();
    return (
      <View
        style={[StyleSheet.absoluteFill, !active && styles.hiddenLayer]}
        pointerEvents={active ? 'auto' : 'none'}
        accessibilityElementsHidden={!active}
        importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      >
        {render()}
      </View>
    );
  },
  (prev, next) => !prev.active && !next.active,
);

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  avatarMoreText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  // "+46": its own pill (not the avatar circle, whose fixed width cut it off),
  // as tall as the small avatars, wider for more digits.
  avatarMore: {
    height: 26,
    minWidth: 26,
    paddingHorizontal: 6,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: COLORS.white,
    backgroundColor: COLORS.borderLight,
  },
  avatarMoreTextSmall: { fontSize: SIZES.xs + 1 },
  avatarDefault: {
    backgroundColor: COLORS.borderLight,
  },
  avatarOverlap: {
    marginLeft: -10,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.primaryFill,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  // Members
  avatarStack: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarTextSmall: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  avatarSmall: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  hereText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: '#2B6A4B',
    includeFontPadding: false,
  },
  hereRowDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#43A474',
  },
  hereRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  // Green "here now" dot on a traveller's avatar.
  hereDot: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: COLORS.white,
    backgroundColor: '#43A474',
  },
  hiddenLayer: {
    opacity: 0,
    transform: [{ translateX: 100000 }],
  },
  // Rating under a saved spot's name.
  placeRowRating: {
    marginTop: 3,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm, // alpine frost (60%)
  },
  scrollContent: {
    flexGrow: 1,
  },

  backButton: {
    position: 'absolute',
    left: SIZES.spacing_lg,
    zIndex: 10,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(43, 63, 81, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
    justifyContent: 'center',
    alignItems: 'center',
    paddingRight: 2,
  },

  // Compact bar (same as the place page)
  // Agency staff: the small Send in the top bar (same colours as the card's).
  stickySend: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: isDark ? COLORS.accentDeep : COLORS.inkFill,
  },
  stickySendText: { fontSize: SIZES.sm + 1, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  // Agency staff: the bar sits on the page colour (no photo under it).
  stickyHeaderStaff: {
    backgroundColor: COLORS.backgroundWarm,
  },
  // Agency staff: no photo to overlap.
  sheetFlat: {
    marginTop: 0,
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    paddingTop: SIZES.spacing_sm,
  },
  stickyHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: SIZES.spacing_sm,
    backgroundColor: COLORS.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  stickyButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.cardBackground,
  },
  stickyButtonSpacer: {
    width: 40,
    height: 40,
  },
  stickyTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  // Round buttons on the photo (same as the place page)
  // Viewer faces + ⋯ on the right of the hero / map buttons.
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  stickyFaces: {
    marginRight: SIZES.spacing_xs,
  },
  tabHeaderFaces: {
    position: 'absolute',
    zIndex: 30,
    elevation: 9,
  },
  heroControls: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  roundButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },

  // Sheet that overlaps the bottom of the hero
  sheet: {
    marginTop: -SIZES.spacing_lg,
    // Soft grey canvas so each white section card stands apart.
    backgroundColor: COLORS.backgroundWarm,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: SIZES.spacing_base,
    // Clears the floating tab bar; padding (not scroll padding) keeps the grey canvas to the bottom.
    paddingBottom: 150,
    flexGrow: 1,
  },
  // Summary as a ticket: the boarding pass with a torn-off half below.
  ticket: {
    marginBottom: SIZES.spacing_md,
  },
  qrButton: {
    width: 34,
    height: 34,
    marginLeft: SIZES.spacing_sm,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.backgroundWarm,
  },
  travellersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
  },
  travellersText: {
    flex: 1,
    minWidth: 0,
  },
  travellersTitle: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  travellersNames: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  inviteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 7,
    borderRadius: SIZES.radius_full,
    // Deeper orange keeps the small white label readable (theme note).
    backgroundColor: COLORS.accentDeep,
  },
  inviteButtonText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  // The merged agency + travellers card, spaced like the travellers card.
  agencyUnderTicket: { marginTop: SIZES.spacing_md, marginBottom: 0 },
  ticketBottom: {
    marginTop: SIZES.spacing_md,
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: SIZES.spacing_md,
    paddingBottom: SIZES.spacing_md,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 2,
  },

  // ── Overview: places ──
  sectionCount: {
    minWidth: 26,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: SIZES.radius_full,
    overflow: 'hidden',
    textAlign: 'center',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
    includeFontPadding: false,
  },
  flexShrink: {
    flexShrink: 1,
  },
  spotsWhereRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 2,
    marginLeft: 38,
  },
  spotsWhereSwitch: {
    marginTop: 0,
    marginLeft: 0,
    flexShrink: 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
  },
  spotsWhere: {
    marginTop: 2,
    marginLeft: 38,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  placesTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    flexShrink: 1,
  },
  // ── Overview: destinations (stop timeline) ──
  // A plain text button ("+ Add", "+ Add stop"): no pill.
  addStopButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
  },
  addStopText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  timeline: {
    marginBottom: SIZES.spacing_xs,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  timelineRail: {
    width: 24,
    alignItems: 'center',
  },
  timelineDot: {
    width: 22,
    height: 22,
    marginTop: 14,
    borderRadius: 11,
    backgroundColor: COLORS.textMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timelineDotActive: {
    backgroundColor: COLORS.accent,
  },
  timelineDotText: {
    fontSize: 11,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  timelineLine: {
    flex: 1,
    width: 2,
    backgroundColor: COLORS.borderLight,
  },
  timelineBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginLeft: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_sm,
    paddingVertical: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  timelineText: {
    flex: 1,
  },
  timelineNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  primaryBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: SIZES.radius_full,
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  primaryBadgeText: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  timelineName: {
    flexShrink: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  timelineMeta: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  timelineMore: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.cardBackground,
  },
  // ── Saved spots: list layout ──
  googleLogo: {
    marginLeft: 0,
  },
  placeRows: {
    gap: 0,
  },
  // All tab: rows under a small heading per kind.
  spotGroup: {
    gap: 0,
  },
  spotGroupHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SIZES.spacing_sm,
    paddingHorizontal: 4,
  },
  spotGroupTitle: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    includeFontPadding: false,
  },
  spotGroupCount: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  // A plain list row: photo, text, ⋯; a thin line between rows.
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  placeThumb: {
    width: 58,
    height: 58,
    borderRadius: 12,
  },
  placeThumbWaiting: {
    backgroundColor: COLORS.cardBackground,
  },
  placeRowBody: {
    flex: 1,
    gap: 1,
  },
  placeRowName: {
    fontSize: SIZES.md,
    lineHeight: 18,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  placeRowArea: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  // Stays: a coloured tile (hand-made ones), or a night tag on the photo.
  stayTile: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: 1,
  },
  stayTileTag: {
    fontSize: 10,
    fontFamily: 'DMMono_500Medium',
    color: COLORS.white,
    includeFontPadding: false,
  },
  stayTagOnPhoto: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  stayTagText: {
    fontSize: 9,
    fontFamily: 'DMMono_500Medium',
    color: COLORS.white,
    includeFontPadding: false,
  },
  stayNoNights: {
    color: COLORS.accentText,
    fontFamily: 'Poppins_500Medium',
  },
  removePlaceButton: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // ── Overview: budget / itinerary tiles ──
  tilesRow: {
    flexDirection: 'row',
    gap: SIZES.spacing_md,
  },
  tile: {
    flex: 1,
    minWidth: 0,
  },
  tileHeader: {
    marginBottom: SIZES.spacing_sm,
  },
  tileValue: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  tileValueOf: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  tileValueMuted: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  tileSub: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  tileLink: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },

  // One white card per section.
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_xl,
    padding: SIZES.spacing_base,
    marginBottom: SIZES.spacing_md,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
    shadowColor: '#2B3F51',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  // Work tabs (no cover photo)
  tabScroll: {
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: 150,
  },
  // Above the floating ScreenHeader (zIndex 20).
  backButtonOnHeader: {
    zIndex: 30,
    elevation: 9,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    flexShrink: 1,
  },
  sectionIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },

  descriptionCard: {
    paddingVertical: SIZES.spacing_md,
  },
  descriptionInList: {
    marginTop: 0,
    marginBottom: SIZES.spacing_md,
  },
  descriptionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  descriptionTitle: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  description: {
    fontSize: SIZES.md,
    lineHeight: 21,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },

  // Summary tiles

  // Countdown
  progressTrack: {
    height: 6,
    marginTop: SIZES.spacing_md,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: COLORS.borderLight,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },


  // Destination timeline
  createdText: {
    marginTop: SIZES.spacing_xs,
    textAlign: 'center',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },

  // Saved places
  // ── Overview: trip at a glance ──
  glanceLink: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  glanceEmpty: {
    gap: SIZES.spacing_xs,
  },
  glanceEmptyText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  glanceLabel: {
    fontSize: 11,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: SIZES.spacing_sm,
    includeFontPadding: false,
  },
  glanceLabelGap: {
    marginTop: SIZES.spacing_base,
  },
  // Stays: a bar across the nights, a piece per stay, its name under it.
  stayBar: {
    flexDirection: 'row',
    gap: 4,
  },
  stayPiece: {
    minWidth: 0,
  },
  stayPieceBar: {
    height: 8,
    borderRadius: 4,
    marginBottom: 6,
  },
  stayPieceName: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
  },
  stayPieceNights: {
    marginTop: 1,
    fontSize: 10,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  // Day tiles, swiped sideways, out to the card's edges.
  dayTiles: {
    marginHorizontal: -SIZES.spacing_base,
  },
  dayTilesContent: {
    paddingHorizontal: SIZES.spacing_base,
    gap: SIZES.spacing_sm,
  },
  dayTile: {
    width: 112,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: isDark ? '#1F2B36' : '#F3F6F9',
  },
  dayTileNum: {
    fontSize: 10,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  dayTileDate: {
    marginTop: 3,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  dayTileStop: {
    marginTop: 2,
    fontSize: 11,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  dayTileIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: SIZES.spacing_sm,
  },
  dayTileIcon: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTileExtra: {
    marginLeft: 1,
    fontSize: 10,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  dayTileCount: {
    marginTop: SIZES.spacing_sm,
    fontSize: 11,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_md,
  },
  sectionTitle: {
    flexShrink: 1,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  placeList: {
    marginTop: SIZES.spacing_md,
  },
  // Full-width place rows: thumbnail left, details right.
  placeImagePlaceholder: {
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },

  emptyPlaces: {
    alignItems: 'center',
    paddingVertical: SIZES.spacing_xl,
    paddingHorizontal: SIZES.spacing_lg,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.cardBackground,
  },
  emptyTitle: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  emptySubtitle: {
    marginTop: 2,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  emptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SIZES.spacing_lg,
    backgroundColor: COLORS.accent,
    paddingHorizontal: SIZES.spacing_xl,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
  },
  emptyButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },

  // Loading / error states
  stateContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SIZES.spacing_xl,
  },
  stateTitle: {
    marginTop: SIZES.spacing_base,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  stateSubtitle: {
    marginTop: SIZES.spacing_xs,
    maxWidth: 300,
    textAlign: 'center',
    lineHeight: 21,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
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
}));
