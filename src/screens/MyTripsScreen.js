import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  Animated,
  Easing,
  FlatList,
  RefreshControl,
  TextInput,
  Keyboard,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { EmptyState, FilterChips, ScreenHeader, TripListSkeleton, EditTripSheet } from '../components';
import AgencyTripRow from '../components/AgencyTripRow';
import TripBoardingPass, { PASS_TIP_SHAPE, placeName, placeCode, tripPhase } from '../components/TripBoardingPass';
import TripSortSheet, { SORT_OPTIONS } from '../components/TripSortSheet';
import FeaturedTripPass, { FEATURED_TIP_SHAPE } from '../components/FeaturedTripPass';
import TripWalletStack from '../components/TripWalletStack';
import { ticketPath } from '../utils/ticketShape';
import { LazyPhotoArea } from '../components/LazyPhotos';
import { useTip } from '../components/Tips';
import { showPassFlip } from '../components/PassFlipOverlay';
import DuplicateTripSheet from '../components/DuplicateTripSheet';
import { confirmDeleteTrip, confirmLeaveTrip, tripRole } from '../utils/tripActions';
import { getMyTrips, peekMyTrips, getTripById, deleteTripInBackground, onMyTripsChanged, getStoredUser, AuthRequiredError, leaveTrip, forgetTrip, emitTripsChanged, useAgencyMode, homeTabName, tripsForSide } from '../services';
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import { sortTripsForList } from '../utils/tripDates';
import useAuth from '../hooks/useAuth';
import { showAlert } from '../components/AppDialog';
import UnfinishedTripCard from '../components/UnfinishedTripCard';
import MemoryShelf from '../components/MemoryShelf';
import NextTripIdea from '../components/NextTripIdea';
import { memoryStats as tripMemoryStats } from '../utils/memories';
import RefreshSpinner from '../components/RefreshSpinner';
import TravelScene from '../components/TravelScene';
import SignInSheet from '../components/SignInSheet';
import { useOnReconnect, useRetryHint } from '../hooks/useNetwork';
import useRollingHints from '../hooks/useRollingHints';
import * as Haptics from 'expo-haptics';
import { useMorphMenu } from '../components/MorphMenu';
import { registerTripPasses } from '../components/TicketHomeOverlay';

// The featured cards' outline, for the wallet stack's shade.
const featuredShape = (w, h) => ticketPath(w, h, FEATURED_TIP_SHAPE);

// Fewer trips than this: no All / Mine / Joined row (nothing to filter).
const FILTER_MIN = 4;
const SEARCH_LABEL = 'Search trips, places or people';

// Group-by and sort choices are remembered between visits.
const ARRANGE_KEY = 'myTrips.arrange.v1';

/**
 * The page's sections, top to bottom: trips under way, the ones coming up,
 * drafts without dates, and finished trips as Memories. `subgroups` sections
 * are split further by year or place.
 */
const SECTIONS = [
  { key: 'now', title: 'Happening now', icon: 'radio-button-on', color: '#3E8E63' },
  { key: 'upcoming', title: 'Upcoming', icon: 'airplane', colorKey: 'accent', subgroups: true },
  { key: 'draft', title: 'Drafts', note: 'Add dates to start planning', icon: 'create', colorKey: 'primaryLight' },
  { key: 'past', title: 'Memories', note: "Where you've been", icon: 'images', color: '#8A6F4E', subgroups: true },
];

// Agency mode: the same sections, named for a business (no Memories).
const AGENCY_SECTION_TITLES = {
  now: { title: 'Travelling now', note: undefined },
  past: { title: 'Finished', note: undefined, icon: 'checkmark-done' },
};
// Space kept under the list for the floating tab bar.
const BOTTOM_INSET = 120;

const time = (d) => {
  const n = d ? new Date(d).getTime() : NaN;
  return Number.isNaN(n) ? null : n;
};

/** Trips in the chosen order. */
function sortTrips(list, sort) {
  const byName = (a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
  const created = (t) => time(t.createdAt) || 0;
  switch (sort) {
    case 'newest':
      // Undated drafts first (newest drafts on top), then latest start first.
      return [...list].sort((a, b) => {
        const sa = time(a.startDate);
        const sb = time(b.startDate);
        if (sa === null || sb === null) return (sa === null ? -1 : 0) - (sb === null ? -1 : 0) || created(b) - created(a);
        return sb - sa;
      });
    case 'oldest':
      return [...list].sort((a, b) => {
        const sa = time(a.startDate);
        const sb = time(b.startDate);
        if (sa === null || sb === null) return (sa === null ? 1 : 0) - (sb === null ? 1 : 0) || created(a) - created(b);
        return sa - sb;
      });
    case 'created':
      return [...list].sort((a, b) => created(b) - created(a));
    case 'name':
      return [...list].sort(byName);
    case 'upcoming':
    default:
      return sortTripsForList(list);
  }
}

/** Which group a trip falls in: its start year, or its main place. */
function groupOf(trip, group) {
  if (group === 'place') {
    const name = placeName(trip);
    return name ? { key: name.toLowerCase(), label: name, code: placeCode(name) } : { key: '~none', label: 'No place yet', code: null };
  }
  const start = trip.startDate ? new Date(trip.startDate) : null;
  if (!start || Number.isNaN(start.getTime())) return { key: '~none', label: 'No dates yet', code: null };
  const year = String(start.getUTCFullYear());
  return { key: year, label: year, code: year };
}

/**
 * Sorted trips split into groups. Groups come in the order their first trip
 * appears, so they follow the sort; for A–Z, years go newest first and
 * places alphabetically.
 */
function groupTrips(sorted, group, sort) {
  const map = new Map();
  sorted.forEach((entry) => {
    const g = groupOf(entry.trip, group);
    if (!map.has(g.key)) map.set(g.key, { ...g, items: [] });
    map.get(g.key).items.push(entry);
  });
  const groups = [...map.values()];
  if (sort === 'name') {
    groups.sort((a, b) => {
      if (a.key === '~none' || b.key === '~none') return a.key === '~none' ? 1 : -1;
      return group === 'year' ? b.key.localeCompare(a.key) : a.label.localeCompare(b.label);
    });
  }
  return groups;
}

/** Does a trip match the search (name, places, stops, people)? */
function matches(trip, q) {
  if (!q) return true;
  const hay = [
    trip.name,
    trip.primaryDestination,
    trip.description,
    ...(Array.isArray(trip.stops) ? trip.stops.map((s) => s?.name) : []),
    ...(Array.isArray(trip.members) ? trip.members.map((m) => m?.name) : []),
  ].filter(Boolean).join(' ').toLowerCase();
  return q.split(/\s+/).every((word) => hay.includes(word));
}

/**
 * Group heading in the style of an airport departures board: the year (or
 * place code) in split-flap tiles, then the name and how many trips.
 */
function DepartureHeader({ group }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const count = group.items.length;
  const isPlace = group.code && group.code !== group.label;
  return (
    <View
      style={styles.board}
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${group.label}, ${count} ${count === 1 ? 'trip' : 'trips'}`}
    >
      {group.code ? (
        <View style={styles.flaps}>
          {group.code.split('').map((ch, i) => (
            <View key={i} style={styles.flap}>
              <Text style={styles.flapText}>{ch}</Text>
              <View style={styles.flapSeam} />
            </View>
          ))}
        </View>
      ) : (
        <View style={[styles.flap, styles.flapIcon]}>
          <Ionicons name={group.key === '~none' && group.label.includes('dates') ? 'calendar-outline' : 'help'} size={14} color={COLORS.white} />
          <View style={styles.flapSeam} />
        </View>
      )}
      {(isPlace || !group.code) && <Text style={styles.boardLabel} numberOfLines={1}>{group.label}</Text>}
      <View style={styles.boardRule} />
      <Text style={styles.boardCount}>{count} {count === 1 ? 'trip' : 'trips'}</Text>
    </View>
  );
}

// A deleted trip's row: the pass fades and sinks back a little, then the
// space closes up. No tearing, nothing flying around.
const REMOVE_FADE_MS = 200;
const REMOVE_CLOSE_MS = 300;

/**
 * Wraps a deleted trip's pass on its way out: it fades and shrinks a touch,
 * then its row closes. Purely visual: the delete runs on its own timer (see
 * confirmDelete), so a recycled row can't stop it.
 */
function RemovingRow({ height, children }) {
  const fade = useRef(new Animated.Value(1)).current;
  const h = useRef(new Animated.Value(height)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 0, duration: REMOVE_FADE_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    Animated.sequence([
      Animated.delay(REMOVE_FADE_MS * 0.6),
      Animated.timing(h, { toValue: 0, duration: REMOVE_CLOSE_MS, easing: Easing.bezier(0.77, 0, 0.175, 1), useNativeDriver: false }),
    ]).start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Animated.View style={{ height: h, overflow: 'hidden' }} pointerEvents="none">
      <Animated.View style={{ opacity: fade, transform: [{ scale: fade.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }}>
        {children}
      </Animated.View>
    </Animated.View>
  );
}

/** A section's title row: icon, title, count, and a short note. */
function SectionHeader({ section, first }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const color = section.colorKey ? COLORS[section.colorKey] : section.color;
  return (
    <View
      style={[styles.section, !first && styles.sectionSpaced]}
      accessible
      accessibilityRole="header"
      accessibilityLabel={`${section.title}, ${section.count} ${section.count === 1 ? 'trip' : 'trips'}`}
    >
      <View style={[styles.sectionIcon, { backgroundColor: `${color}1F` }]}>
        <Ionicons name={section.icon} size={15} color={color} />
      </View>
      <View style={styles.sectionText}>
        <Text style={styles.sectionTitle}>{section.title}</Text>
        {!!section.note && <Text style={styles.sectionNote}>{section.note}</Text>}
      </View>
      <View style={styles.sectionCount}>
        <Text style={styles.sectionCountText}>{section.count}</Text>
      </View>
    </View>
  );
}

/** Totals over your past trips (entries): trips, distinct places, days away. */
const memoryStats = (items) => tripMemoryStats(items.map((e) => e.trip));

/** A strip of totals under the Memories heading. */
function MemoryStats({ items }) {
  const styles = useStyles();
  const stats = memoryStats(items);
  return (
    <View
      style={styles.stats}
      accessible
      accessibilityLabel={stats.map((st) => `${st.value} ${st.label}`).join(', ')}
    >
      {stats.map((st, i) => (
        <React.Fragment key={st.key}>
          {i > 0 && <View style={styles.statDivider} />}
          <View style={styles.stat}>
            <Text style={styles.statValue}>{st.value}</Text>
            <Text style={styles.statLabel}>{st.label}</Text>
          </View>
        </React.Fragment>
      ))}
    </View>
  );
}

/** The heading over Memories: "Memories" in serif, your totals under it. */
function MemoriesHeader({ items, first }) {
  const styles = useStyles();
  const stats = memoryStats(items);
  const line = stats.filter((st) => st.value > 0).map((st) => `${st.value} ${st.label}`).join(', ');
  return (
    <View
      style={[styles.memories, !first && styles.memoriesSpaced]}
      accessible
      accessibilityRole="header"
      accessibilityLabel={`Memories, ${stats.map((st) => `${st.value} ${st.label}`).join(', ')}`}
    >
      <Text style={styles.memoriesTitle}>Memories</Text>
      {!!line && <Text style={styles.memoriesLine}>{line}</Text>}
    </View>
  );
}

/**
 * MyTripsScreen: the signed-in user's trips as boarding passes, grouped by
 * year or place, with search, a Mine / Joined switch, sort options, and
 * clear Join and New trip buttons in the header.
 */
export default function MyTripsScreen({ navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  // The tab bar hides while you scroll down and comes back when you scroll up (like Home).
  const onBarScroll = useHideTabBarOnScroll();
  const retryHint = useRetryHint();
  const { isAuthenticated, isAuthReady } = useAuth();
  // Your trips as last loaded, at once; fresh ones load behind them.
  const [allTrips, setTrips] = useState(() => peekMyTrips() || []);
  // Each side its own trips (services/agencyMode): agency mode shows the
  // trips your agency runs, personal mode everything else.
  const agencyMode = useAgencyMode();
  const trips = useMemo(() => tripsForSide(allTrips, agencyMode), [allTrips, agencyMode]);
  const [loading, setLoading] = useState(() => !peekMyTrips());
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  // Guest: "Sign in" opens the sign-in sheet over the tab.
  const [signInOpen, setSignInOpen] = useState(false);
  // Swipe actions: full trip being edited (the sheet needs its stops), the
  // card currently swiped open, and the signed-in user (for owner checks on
  // older backends that don't send myRole).
  const [editingTrip, setEditingTrip] = useState(null);
  // Trip being copied ("Use this plan again").
  const [duplicating, setDuplicating] = useState(null);
  const [myUserId, setMyUserId] = useState(null);
  useEffect(() => {
    getStoredUser().then((u) => setMyUserId(u?.id || null)).catch(() => {});
  }, []);

  // Finding and arranging.
  const [query, setQuery] = useState('');
  // Search pill, as on Home: the hint rolls through example searches (places
  // from your own trips) and the magnifier tilts as each lands. While you're
  // typing, or it's focused, it holds still.
  const [searchFocused, setSearchFocused] = useState(false);
  const placeKey = trips.map((t) => placeName(t) || '').join('|');
  const searchHints = useMemo(() => {
    const seen = new Set();
    const places = [];
    for (const t of trips) {
      const city = (placeName(t) || '').split(',')[0].trim();
      if (city && !seen.has(city.toLowerCase())) {
        seen.add(city.toLowerCase());
        places.push(city);
      }
      if (places.length === 3) break;
    }
    return [SEARCH_LABEL, ...places.map((p) => `Try "${p}"`)];
  }, [placeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const { hintStyle, iconStyle } = useRollingHints(searchHints, { paused: searchFocused || !!query });
  // Pressing the pill sinks it a touch, with a light tick.
  const searchPress = useRef(new Animated.Value(1)).current;
  const pressSearch = (down) => {
    Animated.spring(searchPress, {
      toValue: down ? 0.97 : 1,
      speed: down ? 40 : 18,
      bounciness: down ? 0 : 8,
      useNativeDriver: true,
    }).start();
  };
  const [segment, setSegment] = useState('all'); // all | mine | joined
  const [group, setGroup] = useState('year'); // year | place
  const [sort, setSort] = useState('upcoming');
  const [arrangeOpen, setArrangeOpen] = useState(false);
  // Header: search hides behind an icon and opens over the title row; the +
  // opens a small menu (New trip / Join with a code).
  const [searchOpen, setSearchOpen] = useState(false);
  // The + grows into its menu (components/MorphMenu).
  const addMenu = useMorphMenu();
  const addRef = useRef(null);
  const { width: winW } = useWindowDimensions();
  // All / Mine / Joined and sorting only once there's something to sort.
  const showFilters = trips.length >= FILTER_MIN;
  useEffect(() => {
    if (!showFilters && segment !== 'all') setSegment('all');
  }, [showFilters]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeSearch = () => {
    setQuery('');
    setSearchOpen(false);
    Keyboard.dismiss();
  };
  useEffect(() => {
    AsyncStorage.getItem(ARRANGE_KEY)
      .then((raw) => {
        const saved = raw ? JSON.parse(raw) : null;
        if (saved?.group === 'year' || saved?.group === 'place') setGroup(saved.group);
        if (SORT_OPTIONS.some((o) => o.key === saved?.sort)) setSort(saved.sort);
      })
      .catch(() => {});
  }, []);
  const saveArrange = (next) => {
    AsyncStorage.setItem(ARRANGE_KEY, JSON.stringify({ group, sort, ...next })).catch(() => {});
  };

  const [headerHeight, setHeaderHeight] = useState(0);
  // "Finish planning" card under the header: its height pushes the list down.
  const [draftHeight, setDraftHeight] = useState(0);
  const topInset = headerHeight + (draftHeight ? draftHeight + SIZES.spacing_md : 0);

  // Header collapses on scroll down: the title row (search, title, +) and the
  // "Finish planning" card fold away, leaving the All / Mine / Joined row
  // and sort pinned. It opens again near the top.
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const collapseAnim = useRef(new Animated.Value(0)).current; // 0 open, 1 collapsed
  useEffect(() => {
    Animated.timing(collapseAnim, {
      toValue: headerCollapsed ? 1 : 0,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true, // opacity and transforms only (smooth while scrolling)
    }).start();
  }, [headerCollapsed, collapseAnim]);
  // How far the header's bottom edge moves up when it collapses (from ScreenHeader).
  const [collapseDistance, setCollapseDistance] = useState(0);
  // Covers load as their trips come on screen.
  const photoArea = useRef(null);
  const checkPhotos = () => photoArea.current?.check();
  const onListScroll = (e) => {
    checkPhotos();
    onBarScroll(e); // the tab bar hides on scroll down, returns on scroll up
    const y = e.nativeEvent.contentOffset.y;
    // Collapse once the room above the first trip (header and any "Finish
    // planning" card) has scrolled away, so no gap shows under the header.
    // Open again a little before it comes back.
    const room = collapseDistance + (draftHeight ? draftHeight + SIZES.spacing_md : 0);
    if (y > room + 40 && !headerCollapsed && showFilters && !searchOpen) setHeaderCollapsed(true);
    else if (y < room + 20 && headerCollapsed) setHeaderCollapsed(false);
  };
  // What folds away: fades fast, lifts a touch.
  const foldAway = {
    opacity: collapseAnim.interpolate({ inputRange: [0, 0.25], outputRange: [1, 0], extrapolate: 'clamp' }),
    transform: [{ translateY: collapseAnim.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) }],
  };
  const listOpacity = useRef(new Animated.Value(1)).current;
  const listRef = useRef(null);

  // Apply a change with a quick cross-fade of the list, back at the top.
  const fadeTo = (apply) => {
    Animated.timing(listOpacity, { toValue: 0, duration: 110, useNativeDriver: true }).start(() => {
      apply();
      listRef.current?.scrollToOffset?.({ offset: 0, animated: false });
      Animated.timing(listOpacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    });
  };
  const changeSegment = (key) => { if (key !== segment) fadeTo(() => setSegment(key)); };
  const changeGroup = (key) => { if (key !== group) { saveArrange({ group: key }); fadeTo(() => setGroup(key)); } };
  const changeSort = (key) => { if (key !== sort) { saveArrange({ sort: key }); fadeTo(() => setSort(key)); } };

  // Each trip with whether it's yours, and who hosts it when it isn't.
  const entries = useMemo(() => trips.map((trip) => {
    const isOwner = tripRole(trip, myUserId) === 'owner';
    const host = !isOwner && Array.isArray(trip.members)
      ? trip.members.find((m) => m.userId !== myUserId)?.name || null
      : null;
    return { trip, isOwner, host };
  }), [trips, myUserId]);
  const mineCount = entries.filter((e) => e.isOwner).length;
  const joinedCount = entries.length - mineCount;

  const q = query.trim().toLowerCase();
  // Trips split by where they stand (see SECTIONS), each sorted, and
  // Upcoming / Memories further split by year or place.
  const arranged = useMemo(() => {
    const inSegment = entries.filter((e) => (segment === 'mine' ? e.isOwner : segment === 'joined' ? !e.isOwner : true));
    const found = inSegment.filter((e) => matches(e.trip, q));
    const byTrip = new Map(found.map((e) => [e.trip, e]));
    // Featured at the top (not while searching): every trip you're on, in a
    // wallet stack when there's more than one; else the next trip. They're
    // left out of their section below.
    const inPhase = (phase) => sortTripsForList(found.filter((e) => tripPhase(e.trip) === phase).map((e) => e.trip));
    const live = inPhase('now');
    // Agency mode: no big featured cards, every trip is a plain row.
    const featuredTrips = q || agencyMode ? [] : live.length ? live : inPhase('upcoming').slice(0, 1);
    const isFeatured = new Set(featuredTrips);
    const list = SECTIONS.map((sec) => {
      const order = sortTrips(found.filter((e) => !isFeatured.has(e.trip) && tripPhase(e.trip) === sec.key).map((e) => e.trip), sort)
        .map((t) => byTrip.get(t));
      const groups = sec.subgroups ? groupTrips(order, group, sort) : [{ key: 'all', items: order }];
      // Sub-headings only help when there's more than one, or for places.
      const showGroups = sec.subgroups && (groups.length > 1 || group === 'place');
      return { ...sec, ...(agencyMode ? AGENCY_SECTION_TITLES[sec.key] : null), count: order.length, items: order, groups, showGroups };
    }).filter((sec) => sec.count > 0);
    return { featured: featuredTrips.map((t) => byTrip.get(t)), sections: list };
  }, [entries, segment, q, sort, group, agencyMode]);
  const { featured, sections } = arranged;
  // One-time tip: hold a ticket for its menu, the spotlight in the ticket's
  // own shape. On the stack's front card when there's a stack (only after
  // the stack's swipe nudge has played and finished, so they never overlap);
  // else on the first ticket in the list; else on the one featured card.
  const holdTipRef = useRef(null);
  const firstCardIsWallet = featured.length > 1;
  const holdTipOn = firstCardIsWallet ? 'wallet' : sections.length > 0 ? 'list' : 'featured';
  useTip('mytrips_hold', holdTipRef, {
    shape: holdTipOn === 'list' ? PASS_TIP_SHAPE : FEATURED_TIP_SHAPE,
    title: 'Hold a ticket for more',
    text: 'Press and hold any trip to reuse its plan, or to edit or delete a trip you made.',
    enabled: !agencyMode && !loading && !q && (featured.length > 0 || sections.length > 0),
    after: firstCardIsWallet ? 'trip_wallet_swipe' : undefined,
    // The nudge starts ~0.7s in and takes ~1.1s.
    delay: firstCardIsWallet ? 2600 : 1200,
  });
  const shownCount = sections.reduce((n, sec) => n + sec.count, 0) + featured.length;
  // The featured cards get a heading of their own, so it's clear what they
  // are (two big cards on their own read as just "cards").
  const featuredLive = featured.length > 0 && tripPhase(featured[0].trip) === 'now';
  const featuredSection = featured.length > 0 ? {
    key: 'featured',
    title: featuredLive ? (featured.length > 1 ? `${featured.length} trips happening now` : 'Happening now') : 'Up next',
    icon: featuredLive ? 'radio-button-on' : 'airplane',
    color: featuredLive ? '#3E8E63' : COLORS.accent,
    count: featured.length,
  } : null;
  // Nothing under way, coming up or in drafts, only Memories: a trip idea
  // that's good this month at the top, as the next trip (or plan your own).
  const nothingAhead = !q && !agencyMode && segment !== 'joined' && !featured.length
    && sections.length > 0 && sections.every((sec) => sec.key === 'past');
  const rows = [
    ...(nothingAhead ? [
      { type: 'nothingAhead', id: 'nothing-ahead' },
    ] : []),
    ...(featuredSection ? [{ type: 'section', id: 's-featured', section: featuredSection, first: true }] : []),
    ...(featured.length > 1
      ? [{ type: 'wallet', id: 'wallet', entries: featured }]
      : featured.map((e) => ({ type: 'featured', id: `f-${e.trip.id}`, entry: e }))),
    ...sections.flatMap((sec, i) => [
    // Memories: a heading of its own.
    sec.key === 'past' && !q && !agencyMode
      ? { type: 'memories', id: `s-${sec.key}`, items: sec.items, first: i === 0 && !featuredSection }
      : { type: 'section', id: `s-${sec.key}`, section: sec, first: i === 0 && !featuredSection },
    // Memories: the latest finished trip as a cover card and the earlier
    // ones as tiles (MemoryShelf); "See all" opens the Memories page.
    // While searching, the matching trips as tickets only, easy to scan.
    // Agency mode: finished trips are a plain list too.
    ...(sec.key === 'past' && !q && !agencyMode ? [{ type: 'book', id: 'memory-book', entries: sec.items }] : []),
    ...(sec.key === 'past' && q && !agencyMode ? [{ type: 'stats', id: 'memory-stats', items: sec.items }] : []),
    ...(sec.key === 'past' && !q && !agencyMode ? [] : sec.groups).flatMap((g) => [
      ...(sec.showGroups ? [{ type: 'header', id: `h-${sec.key}-${g.key}`, group: g }] : []),
      ...g.items.map((e) => ({ type: 'trip', id: String(e.trip.id), entry: e })),
    ]),
    ]),
  ];
  // The row the hold tip points at (see holdTipOn).
  const holdTipRowId = rows.find((r) => r.type === (holdTipOn === 'list' ? 'trip' : holdTipOn))?.id;

  const loadTrips = useCallback(async () => {
    setError(false);
    // Nothing to show yet (just signed in, say): the skeleton while they
    // load, not an empty page. With a copy, it stays and refreshes quietly.
    if (!peekMyTrips()) setLoading(true);
    setNeedsAuth(false);
    try {
      const data = await getMyTrips();
      setTrips(data);
    } catch (e) {
      if (e instanceof AuthRequiredError) {
        setNeedsAuth(true);
      } else {
        setError(true);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);
  // Back online: reload what may have failed.
  useOnReconnect(loadTrips);

  // Reload whenever the tab regains focus (it stays mounted in the tab navigator).
  useFocusEffect(
    useCallback(() => {
      // Wait until Firebase has restored persisted auth before deciding.
      if (!isAuthReady) return;
      if (!isAuthenticated) {
        setNeedsAuth(true);
        setLoading(false);
        return;
      }
      loadTrips();
    }, [loadTrips, isAuthReady, isAuthenticated])
  );

  // Owner actions (swipe left, long press, or screen reader actions).
  const editTrip = async (item) => {
    try {
      setEditingTrip(await getTripById(item.id));
    } catch (e) {
      showAlert('Could not open trip', e?.message || 'Please try again.');
    }
  };

  // Deleting is instant: the pass goes now, the server catches up in the
  // background (and if it fails, the trip comes back with a note).
  const passRefs = useRef({});
  // A trip page's ticket flying back onto its pass: that pass hides till it lands.
  const [homing, setHoming] = useState(null);
  useEffect(() => registerTripPasses({
    measure: (tripId, cb) => {
      const view = passRefs.current[tripId];
      if (!view?.measureInWindow) { cb(null); return; }
      // The wrapper's bottom margin isn't part of it: its box is the pass.
      view.measureInWindow((x, y, width, height) => cb(width ? { x, y, width, height } : null));
    },
    hide: setHoming,
  }), []);
  const removeTrip = (item) => confirmDelete(item);
  // Trips on their way out: their row fades and closes (id -> row height).
  const [removing, setRemoving] = useState({});
  const finishDelete = (item) => {
    setRemoving((cur) => {
      const next = { ...cur };
      delete next[item.id];
      return next;
    });
    const left = (peekMyTrips() || trips).filter((t) => t.id !== item.id);
    setTrips((cur) => cur.filter((t) => t.id !== item.id));
    deleteTripInBackground(item.id).catch((e) => {
      showAlert(`Could not delete "${item.name}"`, e?.message || 'It\'s back in your trips. Please try again.');
    });
    // That was the only trip: back to Home.
    if (left.length === 0) navigation.getParent()?.navigate(homeTabName());
  };
  const confirmDelete = (item) => confirmDeleteTrip(item.name, () => {
    // Its row fades and closes, then it's deleted (in the background).
    const view = passRefs.current[item.id];
    if (!view?.measureInWindow) { finishDelete(item); return; }
    view.measureInWindow((x, y, width, height) => {
      if (!width) { finishDelete(item); return; }
      setRemoving((cur) => ({ ...cur, [item.id]: height }));
      setTimeout(() => finishDelete(item), REMOVE_FADE_MS * 0.6 + REMOVE_CLOSE_MS + 20);
    });
  });
  // Leave a trip someone else hosts. The server can refuse (money still owed
  // either way), so its row fades while we ask, and comes back if it says no.
  const removeAfterFade = REMOVE_FADE_MS * 0.6 + REMOVE_CLOSE_MS + 20;
  const leaveFromList = (item) => confirmLeaveTrip(item.name, () => {
    const view = passRefs.current[item.id];
    const started = Date.now();
    const hideRow = (height) => setRemoving((cur) => ({ ...cur, [item.id]: height }));
    const showRow = () => setRemoving((cur) => {
      const next = { ...cur };
      delete next[item.id];
      return next;
    });
    if (view?.measureInWindow) view.measureInWindow((x, y, w, h) => { if (w) hideRow(h); });
    leaveTrip(item.id).then(() => {
      // Gone: once the row has closed, out of the list (and the cache).
      setTimeout(() => {
        showRow();
        const left = (peekMyTrips() || trips).filter((t) => t.id !== item.id);
        setTrips((cur) => cur.filter((t) => t.id !== item.id));
        forgetTrip(item.id);
        emitTripsChanged();
        if (left.length === 0) navigation.getParent()?.navigate(homeTabName());
      }, Math.max(0, removeAfterFade - (Date.now() - started)));
    }).catch((e) => {
      showRow();
      if (e?.code === 'unsettled') {
        showAlert('Settle up first', e.message, [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open budget', onPress: () => openTrip(item, 'budget') },
        ]);
      } else {
        showAlert(`Could not leave "${item.name}"`, e?.message || 'Please try again.');
      }
    });
  });
  // The list changed elsewhere (deleted from the trip page, or put back).
  useEffect(() => onMyTripsChanged(() => {
    const cached = peekMyTrips();
    if (Array.isArray(cached)) setTrips(cached);
  }), []);

  const onRefresh = () => {
    setRefreshing(true);
    loadTrips();
  };

  // Cover comes straight from the destination's place id (the backend keeps
  // it fresh). Falls back to the first saved place, then the stored cover.
  const coverFor = (trip) => {
    const coverPlaceId = trip.primaryPlaceId || (Array.isArray(trip.placeIds) ? trip.placeIds[0] : null);
    return placePhotoUrl(coverPlaceId) || normalizePhotoUrl(trip.coverPhotoUrl);
  };
  // passLook: how its pass looks here, so the trip page shows the very same
  // ticket (and coming back, nothing changes as it lands).
  const openTrip = (trip, initialTab, look) => navigation.navigate('TripDetail', {
    tripId: trip.id,
    tripName: trip.name,
    ...(initialTab ? { initialTab } : {}),
    ...(look ? { passLook: look } : {}),
  });

  // Long press: copy the plan (anyone on the trip), edit / delete for owners,
  // leave for everyone else.
  const showPassMenu = (trip, isOwner) => showAlert(trip.name, undefined, [
    { text: 'Use this plan again', icon: 'copy-outline', onPress: () => setDuplicating(trip) },
    ...(isOwner ? [
      { text: 'Edit trip', onPress: () => editTrip(trip) },
      { text: 'Delete trip', style: 'destructive', onPress: () => removeTrip(trip) },
    ] : [
      { text: 'Leave trip', style: 'destructive', onPress: () => leaveFromList(trip) },
    ]),
    { text: 'Cancel', style: 'cancel' },
  ], { sheet: true });

  const renderPass = ({ trip, isOwner, host }) => {
    // Agency mode: a plain row, no ticket.
    if (agencyMode) {
      return (
        <AgencyTripRow
          trip={trip}
          onPress={() => openTrip(trip)}
          onLongPress={() => showPassMenu(trip, isOwner)}
        />
      );
    }
    const coverUri = coverFor(trip);
    return (
      // Edit, delete and copy live in the long-press menu (no swipe).
        <TripBoardingPass
          trip={trip}
          imageUri={coverUri}
          isOwner={isOwner}
          hostName={host}
          showYear={group !== 'year'}
          onPress={() => openTrip(trip, undefined, { isOwner, host, showYear: group !== 'year' })}
          onLongPress={() => showPassMenu(trip, isOwner)}
          accessibilityActions={[
            { name: 'duplicate', label: 'Use this plan again' },
            ...(isOwner ? [{ name: 'edit', label: 'Edit trip' }, { name: 'delete', label: 'Delete trip' }] : [{ name: 'leave', label: 'Leave trip' }]),
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'duplicate') setDuplicating(trip);
            if (e.nativeEvent.actionName === 'edit') editTrip(trip);
            if (e.nativeEvent.actionName === 'delete') removeTrip(trip);
            if (e.nativeEvent.actionName === 'leave') leaveFromList(trip);
          }}
        />
    );
  };

  const refreshControlProps = {
    refreshing,
    onRefresh,
    tintColor: COLORS.accent,
    colors: [COLORS.accent],
    // Below the header and the unfinished-trip card, when there is one.
    progressViewOffset: topInset,
  };

  const goCreate = () => navigation.navigate('CreateTrip');
  const goJoin = () => navigation.navigate('JoinTrip');

  const renderEmpty = () => {
    if (loading) return null;
    if (error) {
      return (
        <View style={styles.stateContainer}>
          <Ionicons name="cloud-offline-outline" size={48} color={COLORS.textMuted} />
          <Text style={styles.stateTitle}>Couldn't load your trips</Text>
          <Text style={styles.stateSubtitle}>{retryHint}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={loadTrips}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (trips.length === 0 && agencyMode) {
      return (
        <EmptyState
          style={styles.stateContainer}
          icon="briefcase-outline"
          title="No customer trips yet"
          text="Plan the days, stays and essentials, then send customers the link on WhatsApp."
          actionLabel="Plan a trip"
          onAction={goCreate}
        />
      );
    }
    if (trips.length === 0) {
      return (
        <EmptyState
          style={styles.stateContainer}
          icon="map-outline"
          title="No trips yet"
          text="Pick a destination and your dates. Then plan each day, track the budget and share a packing list."
          actionLabel="Plan a trip"
          onAction={goCreate}
          secondaryLabel="Have an invite? Join a trip"
          onSecondary={goJoin}
        />
      );
    }
    if (q) {
      return (
        <EmptyState
          compact
          style={styles.stateContainer}
          icon="search-outline"
          title={`No trips match “${query.trim()}”`}
          text="Try a trip name, a place on the route or someone who's going."
          actionLabel="Clear search"
          onAction={() => setQuery('')}
        />
      );
    }
    if (segment === 'joined') {
      return (
        <EmptyState
          compact
          style={styles.stateContainer}
          icon="people-outline"
          title="No joined trips yet"
          text="When a friend invites you to their trip, it shows up here."
          actionLabel="Join with an invite"
          onAction={goJoin}
        />
      );
    }
    return (
      <EmptyState
        compact
        style={styles.stateContainer}
        icon="airplane-outline"
        title="You haven't planned a trip yet"
        text="Trips you create show up here. The ones you joined are under Joined."
        actionLabel="Plan a trip"
        onAction={goCreate}
      />
    );
  };

  // Guest: what trips here look like, one way in (plan one; the account is
  // asked for when it's saved), and a quiet line to sign in for your own.
  if (needsAuth) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <StatusBar barStyle={statusBar} />
        <View style={styles.guest}>
          <View style={styles.guestScene}>
            <TravelScene style={styles.guestSceneFill} />
          </View>
          <Text style={styles.guestTitle} accessibilityRole="header">Your next trip starts here</Text>
          <Text style={styles.guestBody}>
            Plan it day by day, split the costs and pack together, with friends or on your own.
          </Text>
          <TouchableOpacity style={styles.guestButton} onPress={goCreate} activeOpacity={0.88} accessibilityRole="button">
            <Text style={styles.guestButtonText}>Plan your first trip</Text>
            <Ionicons name="arrow-forward" size={18} color={COLORS.white} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.guestSignIn}
            onPress={() => setSignInOpen(true)}
            hitSlop={{ top: 10, bottom: 10, left: 16, right: 16 }}
            accessibilityRole="button"
            accessibilityLabel="Already have trips? Sign in"
          >
            <Text style={styles.guestSignInText}>
              Already have trips? <Text style={styles.guestSignInBold}>Sign in</Text>
            </Text>
          </TouchableOpacity>
        </View>
        <SignInSheet
          visible={signInOpen}
          onClose={() => setSignInOpen(false)}
          onSignedIn={() => setSignInOpen(false)}
          title="Welcome back"
          subtitle="Sign in to see your trips, on any of your devices."
        />
      </SafeAreaView>
    );
  }

  const segments = [
    { key: 'all', label: `All ${trips.length}` },
    { key: 'mine', label: `Mine ${mineCount}` },
    { key: 'joined', label: `Joined ${joinedCount}` },
  ];
  const sortLabel = SORT_OPTIONS.find((o) => o.key === sort)?.label;

  return (
    // No top safe-area padding here: the floating header already clears the
    // status bar / notch itself, and content is offset by its measured height.
    <SafeAreaView style={styles.screen} edges={['left', 'right']}>
      <StatusBar barStyle={statusBar} />

      {/* A trip you started creating but didn't finish. */}
      {headerHeight > 0 && (
        <Animated.View
          style={[styles.unfinishedWrap, { top: headerHeight + SIZES.spacing_sm }, foldAway]}
          pointerEvents={headerCollapsed ? 'none' : 'box-none'}
        >
          <UnfinishedTripCard navigation={navigation} onHeight={setDraftHeight} />
        </Animated.View>
      )}

      {loading ? (
        <View style={{ paddingTop: topInset + SIZES.spacing_lg }}>
          <TripListSkeleton />
        </View>
      ) : (
        <Animated.View style={[styles.listWrap, { opacity: listOpacity }]}>
          <LazyPhotoArea ref={photoArea} style={styles.listWrap}>
          <FlatList
            ref={listRef}
            onContentSizeChange={checkPhotos}
            onMomentumScrollEnd={checkPhotos}
            data={rows}
            extraData={homing}
            keyExtractor={(r) => r.id}
            renderItem={({ item }) => {
              const tipRef = item.id === holdTipRowId ? holdTipRef : undefined;
              if (item.type === 'featured') {
                return (
                  <FeaturedTripPass
                    cardRef={tipRef}
                    trip={item.entry.trip}
                    imageUri={coverFor(item.entry.trip)}
                    onOpen={(tab) => openTrip(item.entry.trip, tab)}
                    onLongPress={() => showPassMenu(item.entry.trip, item.entry.isOwner)}
                  />
                );
              }
              if (item.type === 'wallet') {
                return (
                  <TripWalletStack
                    cardShape={featuredShape}
                    hint={false}
                    style={styles.walletStack}
                    items={item.entries.map((e) => ({ key: String(e.trip.id), label: e.trip.name, entry: e }))}
                    renderItem={({ entry }, { isFront }) => (
                      <FeaturedTripPass
                        cardRef={isFront ? tipRef : undefined}
                        style={styles.walletCard}
                        trip={entry.trip}
                        imageUri={coverFor(entry.trip)}
                        onOpen={(tab) => openTrip(entry.trip, tab)}
                        onLongPress={() => showPassMenu(entry.trip, entry.isOwner)}
                      />
                    )}
                  />
                );
              }
              if (item.type === 'section') return <SectionHeader section={item.section} first={item.first} />;
              if (item.type === 'nothingAhead') {
                return <NextTripIdea navigation={navigation} onPlanOwn={goCreate} />;
              }
              if (item.type === 'stats') return <MemoryStats items={item.items} />;
              if (item.type === 'memories') return <MemoriesHeader items={item.items} first={item.first} />;
              if (item.type === 'book') {
                return (
                  <MemoryShelf
                    entries={item.entries}
                    coverFor={coverFor}
                    onOpenTrip={(trip) => openTrip(trip)}
                    onMenu={(entry) => entry && showPassMenu(entry.trip, entry.isOwner)}
                    onAddPhotos={(trip) => navigation.navigate('WriteJournal', { tripId: trip.id })}
                    onReadStory={(story) => navigation.navigate('JournalDetail', { journalId: story.id, title: story.title })}
                    onSeeAll={() => navigation.navigate('Memories', { segment })}
                  />
                );
              }
              if (item.type === 'header') return <DepartureHeader group={item.group} />;
              const removingH = removing[item.entry.trip.id];
              if (removingH != null) {
                return (
                  <RemovingRow height={removingH + SIZES.spacing_md}>
                    <View style={styles.passGap}>{renderPass(item.entry)}</View>
                  </RemovingRow>
                );
              }
              return (
                <View
                  style={[styles.passGap, homing === item.entry.trip.id && styles.homing]}
                  ref={(r) => {
                    passRefs.current[item.entry.trip.id] = r;
                    if (tipRef) tipRef.current = r;
                  }}
                  collapsable={false}
                >
                  {renderPass(item.entry)}
                </View>
              );
            }}
            ListEmptyComponent={<View style={styles.emptyWrap}>{renderEmpty()}</View>}
            ListFooterComponent={shownCount > 0 && q ? (
              <Text style={styles.footer}>{shownCount} {shownCount === 1 ? 'trip' : 'trips'} found</Text>
            ) : null}
            contentContainerStyle={[styles.listContent, { paddingTop: topInset + SIZES.spacing_lg }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            onScroll={onListScroll}
            {...onBarScroll.drag}
            scrollEventThrottle={16}
            refreshControl={<RefreshControl {...refreshControlProps} />}
          />
          </LazyPhotoArea>
        </Animated.View>
      )}

      {/* iPhone: the refresh spinner, below the header and the unfinished-trip card. */}
      <RefreshSpinner refreshing={refreshing} top={topInset} />
      <ScreenHeader
        title={searchOpen ? '' : agencyMode ? 'Trips' : 'My trips'}
        collapsed={headerCollapsed}
        onCollapseDistance={setCollapseDistance}
        // Left: search (an icon; opens over the title row). Right: + (menu).
        // Both fold away with the title.
        left={loading || trips.length === 0 ? null : searchOpen ? (
          <View style={[styles.searchOpenRow, { width: winW - SIZES.spacing_lg * 2 }]}>
              <Animated.View style={[styles.searchWrap, { transform: [{ scale: searchPress }] }]}>
                <View style={[styles.search, styles.searchTop]}>
                  <Animated.View style={iconStyle}>
                    <Ionicons name="search" size={19} color={COLORS.primaryLight} />
                  </Animated.View>
                  <View style={styles.searchField}>
                    {/* The rolling hint, behind the empty field (as on Home). */}
                    {!query && !searchFocused && (
                      <View style={styles.searchHintClip} pointerEvents="none">
                        {searchHints.map((hint, i) => (
                          <Animated.View key={hint} style={[styles.searchHintSlot, hintStyle(i)]}>
                            <Text style={styles.searchHint} numberOfLines={1}>{hint}</Text>
                          </Animated.View>
                        ))}
                      </View>
                    )}
                    <TextInput
                      style={styles.searchInput}
                      value={query}
                      onChangeText={setQuery}
                      placeholder={searchFocused ? SEARCH_LABEL : ''}
                      placeholderTextColor={COLORS.textLight}
                      onPressIn={() => pressSearch(true)}
                      onPressOut={() => pressSearch(false)}
                      onFocus={() => {
                        setSearchFocused(true);
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                      }}
                      onBlur={() => setSearchFocused(false)}
                      returnKeyType="search"
                      autoCorrect={false}
                      autoCapitalize="none"
                      clearButtonMode="never"
                      accessibilityRole="search"
                      accessibilityLabel="Search your trips"
                      autoFocus
                    />
                  </View>
                  {!!query && (
                    <TouchableOpacity
                      onPress={() => setQuery('')}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel="Clear search"
                    >
                      <Ionicons name="close-circle" size={18} color={COLORS.textLight} />
                    </TouchableOpacity>
                  )}
                </View>
              </Animated.View>
            <TouchableOpacity onPress={closeSearch} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close search">
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <Animated.View style={foldAway} pointerEvents={headerCollapsed ? 'none' : 'auto'}>
            <TouchableOpacity
              style={styles.roundButton}
              activeOpacity={0.8}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); setSearchOpen(true); }}
              accessibilityRole="button"
              accessibilityLabel="Search your trips"
              hitSlop={4}
            >
              <Ionicons name="search" size={19} color={COLORS.primary} />
            </TouchableOpacity>
          </Animated.View>
        )}
        right={loading || searchOpen ? null : (
          <Animated.View style={foldAway} pointerEvents={headerCollapsed ? 'none' : 'auto'}>
            <TouchableOpacity
              // Hidden while its menu is open: the menu grew out of it (AddMorph).
              ref={addRef}
              style={[styles.roundButton, styles.addButton, addMenu.isHidden('add') && { opacity: 0 }]}
              activeOpacity={0.85}
              // Agencies don't join trips: + plans one straight away.
              onPress={agencyMode ? goCreate : () => addMenu.open(addRef, {
                key: 'add',
                look: { bg: COLORS.accent, border: COLORS.accent, icon: 'add', iconColor: COLORS.white },
                title: 'ADD A TRIP',
                items: [
                  { key: 'new', label: 'Plan a new trip', sub: 'Start from a destination', icon: 'airplane', tone: 'accent', onPress: goCreate },
                  { key: 'join', label: 'Join a trip', sub: 'With an invite link or code', icon: 'people', onPress: goJoin },
                ],
              })}
              accessibilityRole="button"
              accessibilityLabel={agencyMode ? 'Plan a new trip' : 'New trip or join a trip'}
              hitSlop={4}
            >
              <Ionicons name="add" size={24} color={COLORS.white} />
            </TouchableOpacity>
          </Animated.View>
        )}
        onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
      >
        {!loading && showFilters && (
          <View style={styles.controls}>
            {/* All / Mine / Joined, and group & sort at the end. */}
            <View style={styles.filterRow}>
              <View style={styles.filterPills}>
                <FilterChips
                  filters={segments}
                  activeKey={segment}
                  onChange={changeSegment}
                  variant="pills"
                  fullWidth
                  tinted={false}
                />
              </View>
              <TouchableOpacity
                style={styles.arrangeButton}
                activeOpacity={0.8}
                onPress={() => { Keyboard.dismiss(); setArrangeOpen(true); }}
                accessibilityRole="button"
                accessibilityLabel={`Group and sort. Grouped by ${group}, ${sortLabel}`}
              >
                <Ionicons name="swap-vertical" size={19} color={COLORS.primary} />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScreenHeader>

      <TripSortSheet
        visible={arrangeOpen}
        group={group}
        sort={sort}
        onChangeGroup={changeGroup}
        onChangeSort={changeSort}
        onClose={() => setArrangeOpen(false)}
      />
      <DuplicateTripSheet
        visible={!!duplicating}
        trip={duplicating}
        onClose={() => setDuplicating(null)}
        onDone={(created) => {
          const source = duplicating;
          setDuplicating(null);
          loadTrips();
          if (!created?.id) return;
          // The copy's boarding pass rises into view, then the new trip opens
          // under it. The copy's pass, as My Trips will show it.
          showPassFlip({
            trip: { id: created.id, name: created.name },
            pass: {
              id: created.id,
              name: created.name,
              primaryDestination: created.primaryDestination || source?.primaryDestination,
              startDate: created.startDate,
              endDate: created.endDate,
              status: created.status,
              travelersCount: 1,
              members: [],
              memberCount: 1,
            },
          });
          // Opens under it; the pass lands on its first card.
          navigation.navigate('TripDetail', { tripId: created.id, tripName: created.name, printLanding: true });
        }}
      />
      <EditTripSheet
        visible={!!editingTrip}
        trip={editingTrip}
        onClose={() => setEditingTrip(null)}
        onSaved={() => { setEditingTrip(null); loadTrips(); }}
      />

      {/* The + menu, grown out of the + itself. */}
      {addMenu.element}
    </SafeAreaView>
  );
}

const useStyles = themedStyles((COLORS) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm,
  },
  // Guest
  guest: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SIZES.spacing_lg,
    // Clears the floating tab bar.
    paddingBottom: 110,
  },
  guestScene: {
    height: 220,
    borderRadius: SIZES.radius_xl,
    overflow: 'hidden',
    marginBottom: SIZES.spacing_xl,
  },
  // Written out (RN 0.88: spreading absoluteFillObject does nothing).
  guestSceneFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  guestTitle: {
    fontSize: 26,
    lineHeight: 34,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  guestBody: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.base,
    lineHeight: 24,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  guestButton: {
    marginTop: SIZES.spacing_xl,
    minHeight: 56,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
  },
  guestButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  guestSignIn: {
    alignSelf: 'center',
    marginTop: SIZES.spacing_lg,
  },
  guestSignInText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  guestSignInBold: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
  },
  unfinishedWrap: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    zIndex: 2,
  },
  listWrap: { flex: 1 },
  listContent: {
    flexGrow: 1,
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: BOTTOM_INSET,
  },
  walletCard: { marginBottom: 0 },
  // The next section's heading brings its own space.
  walletStack: { marginBottom: 0 },
  passGap: {
    marginBottom: SIZES.spacing_md,
  },
  homing: {
    opacity: 0,
  },
  emptyWrap: { flex: 1 },

  footer: {
    textAlign: 'center',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    marginTop: SIZES.spacing_sm,
    includeFontPadding: false,
  },

  // Header buttons: Join (quiet) on the left, New (orange) on the right.
  // Header buttons: search (quiet) on the left, + (orange) on the right.
  roundButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.field,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
  },
  addButton: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  // Search open: the pill and Cancel take the whole title row.
  searchOpenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
  },
  searchTop: {
    height: 44,
  },
  cancelText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  filterPills: {
    flex: 1,
  },
  // Search, arrange and Mine / Joined under the title.
  controls: {
    paddingHorizontal: SIZES.spacing_lg,
    gap: SIZES.spacing_md,
  },
  searchWrap: {
    flex: 1,
  },
  // The search pill, as on Home: white, a light outline and a soft lift.
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    height: 48,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.field,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
  },
  // The field, with the rolling hint stacked behind it.
  searchField: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
  },
  searchHintClip: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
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
  searchInput: {
    flex: 1,
    height: 46,
    paddingVertical: 0,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  // Matches the search pill beside it: same fill and outline.
  arrangeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.field,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Section title row.
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md - 2,
    paddingTop: SIZES.spacing_sm,
    paddingBottom: SIZES.spacing_md,
    paddingHorizontal: 2,
  },
  sectionSpaced: {
    marginTop: SIZES.spacing_lg,
  },
  sectionIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionText: { flex: 1 },
  sectionTitle: {
    fontSize: SIZES.lg + 1,
    lineHeight: 24,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  sectionNote: {
    fontSize: SIZES.sm,
    lineHeight: 16,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  sectionCount: {
    minWidth: 26,
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 11,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionCountText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },

  // The Memories heading (a title page, not a list section).
  memories: {
    paddingTop: SIZES.spacing_sm,
    paddingHorizontal: 8,
    marginBottom: 20,
  },
  memoriesSpaced: {
    marginTop: SIZES.spacing_xl,
  },
  memoriesTitle: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 32,
    lineHeight: 40,
    letterSpacing: -0.5,
    color: COLORS.textPrimary,
  },
  memoriesLine: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 14,
    lineHeight: 22,
    color: COLORS.textSecondary,
  },

  // Totals under Memories.
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_md,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
  },
  stat: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    fontSize: SIZES.xl,
    lineHeight: 28,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  statLabel: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.borderLight,
  },

  // Departures-board group heading (inside Upcoming / Memories).
  board: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingTop: SIZES.spacing_xs,
    paddingBottom: SIZES.spacing_md,
    paddingHorizontal: 2,
  },
  flaps: {
    flexDirection: 'row',
    gap: 3,
  },
  flap: {
    width: 22,
    height: 30,
    borderRadius: 5,
    backgroundColor: COLORS.inkFill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  flapIcon: { width: 30 },
  flapText: {
    fontSize: 17,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  // The split across the middle of each tile.
  flapSeam: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 14.5,
    height: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  boardLabel: {
    flexShrink: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  boardRule: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border,
  },
  boardCount: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },

  // State (empty / error)
  stateContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SIZES.spacing_xl,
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
    textAlign: 'center',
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
}));
