import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigation } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Animated,
  LayoutAnimation,
  useWindowDimensions,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, { FadeIn, FadeOut, useSharedValue, useAnimatedStyle, useAnimatedScrollHandler, useAnimatedRef, useDerivedValue, interpolateColor, runOnJS, runOnUI, scrollTo, withTiming, Easing as REasing } from 'react-native-reanimated';
import { SIZES, PALETTE } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import useFloatingBarBottom from '../hooks/useFloatingBarBottom';
import { ArrivalGlow, useLiveArrivals, PopOnTrue } from './Motion';
import FloatingAddButton from './FloatingAddButton';
import ItineraryAddSheet from './ItineraryAddSheet';
import ItineraryStopSheet from './ItineraryStopSheet';
import ItineraryMapModal from './ItineraryMapModal';
import StaySheet from './StaySheet';
import { tripStays, stayForNight, stayNights } from '../utils/stays';
import { getPolls, peekPolls, rememberPolls } from '../services/pollsService';
import {
  getItinerary,
  createItineraryItem,
  updateItineraryItem,
  deleteItineraryItem,
  deleteItineraryOutsideRange,
  arrangeItinerary,
  AuthRequiredError,
  peekItinerary,
  getTripWeather,
  peekTripWeather,
  getPlaceDetails,
  addPlaceToTrip,
} from '../services';
import { buildTripPlaceDto } from '../utils/tripPlaces';
import DaySky, { skyForDay, skyColors, SkyTemp, SkyDetail, useSkyClock } from './DaySky';
import { setCache, CacheKeys } from '../services/cache';
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import {
  ITINERARY_CATEGORY,
  DAY_SLOTS,
  tripDays,
  isoToDay,
  dayToIso,
  todayDay,
  dayLabel,
  weekdayOf,
  dateOf,
  timeToMinutes,
  placeToItineraryCategory,
  slotOf,
  slotForTime,
  compareInSlot,
  formatDuration,
  timeLabel,
  longDayLabel,
  travelBetween,
  travelLabel,
} from '../utils/itinerary';
import { DragSource, createZones } from './ItineraryDrag';
import { showAlert } from './AppDialog';
import { ItinerarySkeleton } from './skeletons';
import ScreenHeader from './ScreenHeader';
import { useOnReconnect } from '../hooks/useNetwork';

// A removed stop waits this long (with Undo, in its place) before it's deleted.
const UNDO_MS = 4500;
// How long after the add sheet starts closing a new stop glows (so you see it).
const SHEET_CLOSE_MS = 950;
const SLOT_LABEL = Object.fromEntries(DAY_SLOTS.map((s) => [s.key, s.label]));
const SLOT_KEYS = DAY_SLOTS.map((s) => s.key);
// The parts of the day the card shows (Anytime only shows in the plan).
const MAIN_SLOTS = DAY_SLOTS.filter((s) => s.key !== 'anytime');
// Day pills: width + gap (to scroll the selected one into view).
const DAY_PILL_W = 58;
const DAY_PILL_STEP = DAY_PILL_W + 10;
// Plain strings for the worklet: the date over the marker, and the rest.
// Light: the tile under the marker is a soft orange; the others soft grey.
const dialColours = (COLORS, isDark) => ({
  on: COLORS.accentText,
  off: COLORS.primary,
  onBg: isDark ? '#3A2119' : PALETTE.orangeTint,
  onEdge: isDark ? '#7A3A22' : '#F4C4B2',
  target: COLORS.accent,
  offBg: isDark ? '#223040' : '#E1E7EC',
});
const MAX_TICKS = 5;

/**
 * A date on the dial (like the iPhone timer): the dial slides under a fixed
 * marker in the middle. The date over it lights up orange; the further out,
 * the dimmer, so the row seems to curve away round a drum. Only numbers in
 * the worklet.
 */
function useDialStyles(index, x, half, target, sel, live) {
  const theme = useTheme();
  const { on: DIAL_ON, off: DIAL_OFF, onBg: DIAL_ON_BG, onEdge: DIAL_ON_EDGE, target: DIAL_TARGET, offBg: DIAL_OFF_BG } = dialColours(theme.colors, theme.isDark);
  const box = useAnimatedStyle(() => {
    const a = Math.min(1, Math.abs(index * DAY_PILL_STEP - x.value) / Math.max(1, half));
    return {
      // Gently: most of the fade comes near the ends.
      opacity: 1 - a * a * 0.6,
      transform: [{ scale: 1 - a * 0.08 }],
    };
  });
  // How far from the orange spot (0 = on it, 1 = a date or more away).
  // Spun by hand: wherever the dial is. Otherwise: the chosen day (so a
  // tapped date lights up whatever the scroll reports). Read straight from
  // the shared values here, so it updates when any of them changes.
  const near = useDerivedValue(() => {
    const at = live.value ? x.value : sel.value;
    return Math.min(1, Math.abs(index * DAY_PILL_STEP - at) / DAY_PILL_STEP);
  });
  const text = useAnimatedStyle(() => ({ color: interpolateColor(near.value, [0, 0.6], [DIAL_ON, DIAL_OFF]) }));
  // The tile under the marker lifts a touch: a soft orange wash and edge.
  // (A stop dragged over it: orange edge, whatever its place.)
  const tile = useAnimatedStyle(() => ({
    backgroundColor: target ? DIAL_ON_BG : interpolateColor(near.value, [0, 0.6], [DIAL_ON_BG, DIAL_OFF_BG]),
    borderColor: target ? DIAL_TARGET : interpolateColor(near.value, [0, 0.6], [DIAL_ON_EDGE, DIAL_OFF_BG]),
  }));
  return { box, text, tile };
}

/**
 * Where a dragged stop will land: an orange line with a dot, drawn in the gap
 * (it takes no room, so nothing under the finger moves).
 */
function DropLine({ end = false }) {
  const styles = useStyles();
  return (
    <View style={styles.dropLine} pointerEvents="none">
      <View style={[styles.dropLineBar, end ? styles.dropLineEnd : styles.dropLineStart]}>
        <View style={styles.dropLineDot} />
      </View>
    </View>
  );
}

/** A date: a soft tile with the weekday, the date and ticks for stops. */
function DialDate({ index, x, sel, live, half, weekday, date, ticks, active, target, today }) {
  const styles = useStyles();
  const { box, text, tile } = useDialStyles(index, x, half, target, sel, live);
  return (
    <Reanimated.View style={[styles.dialDate, tile, target && styles.dialDateTarget, box]}>
      {/* Today: a small orange tag sitting on the tile's top edge. */}
      {today && (
        <View style={styles.todayTag} pointerEvents="none">
          <Text style={styles.todayTagText}>TODAY</Text>
        </View>
      )}
      <Reanimated.Text style={[styles.dialWeek, text]} numberOfLines={1}>{weekday}</Reanimated.Text>
      <Reanimated.Text style={[styles.dialNum, text]}>{date}</Reanimated.Text>
      {/* One short tick per stop (an empty day has none). */}
      <View style={styles.dialTicks}>
        {Array.from({ length: Math.min(ticks, MAX_TICKS) }, (_, k) => (
          <View key={k} style={[styles.dialTick, (active || target) && styles.dialTickOn]} />
        ))}
      </View>
    </Reanimated.View>
  );
}
// The bin's touch area while dragging (the circle inside is 52).
const BIN_HEIGHT = 72;
// Parts of the day, sunrise to night in the app's own colours: warm orange
// shades for the day, slate for the evening.
const SLOT_LOOK = {
  morning: { tint: PALETTE.orangeTint, icon: PALETTE.orange },
  afternoon: { tint: '#FBE4DA', icon: PALETTE.orangeDeep },
  evening: { tint: PALETTE.slatePale, icon: PALETTE.slate },
  anytime: { tint: PALETTE.frostDeep, icon: PALETTE.slateLight },
};
// The same at night: deep tints, brighter icons.
const SLOT_LOOK_DARK = {
  morning: { tint: '#3A2119', icon: '#F08257' },
  afternoon: { tint: '#45261A', icon: '#F5A07E' },
  evening: { tint: '#223040', icon: '#9DB2C5' },
  anytime: { tint: '#1F2B36', icon: '#8594A1' },
};

function errorMessage(e) {
  if (e instanceof AuthRequiredError) return 'Sign in to edit this trip.';
  return e?.message || 'Something went wrong. Please try again.';
}

function hasTime(t) {
  return timeToMinutes(t) != null;
}

function animateNext() {
  LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity'));
}

/**
 * Itinerary tab of the trip screen: the plan, one day at a time, full screen.
 *
 *  - Top: the trip header and the days (a strip of dates, always visible).
 *  - The day in Morning, Afternoon, Evening (and Anytime), each stop a big
 *    card; between stops, how far the next one is.
 *  - Adding: "+ Add to morning" under each part of the day, or the floating +.
 *    Both open one sheet with the saved spots (one tap each) and your own
 *    entries.
 *  - Tap a stop: a sheet with its part of the day, time, note, other day,
 *    remove.
 *  - Moving: grab a stop by its handle (≡) and drag. A gap opens where it will
 *    land; drop it on a date to move it to that day, or on the bin to remove
 *    it. Screen readers get "Move up" / "Move down" on the handle instead.
 *  - Open polls about a part of the day show there as a line that opens the
 *    poll on the Overview (polls are started and voted on there).
 *  - Stays: "Check in" / "Check out" entries (from the stay's nights, made by
 *    the server; tapping one opens the stay), "Tonight" under each night, and
 *    "Where are you staying tonight?" when a night has none.
 *  - The map is a button: the day full screen, pins numbered like the cards.
 *  - A removed stop leaves an Undo row in its place for a few seconds.
 *
 * The drag ghost and the bin are drawn by the trip screen through
 * `renderOverlay` (above everything else on screen).
 *
 * @param {object} trip
 * @param {object[]} sortedDests  trip destinations in order (with places)
 * @param {boolean} canEdit
 * @param {() => void} onEditTripDates  when the trip has no dates: opens Trip dates
 * @param {(node: React.ReactNode) => void} renderOverlay
 * @param {(locked: boolean) => void} [onScrollLock]
 * @param {() => void} onBack
 * @param {React.ReactNode} [headerRight]  e.g. who else is looking
 * @param {(e) => void} [onListScroll]  the plan scrolled (hides the tab bar)
 * @param {() => void} [onTripChanged]  a stay was saved: reload the trip (its places)
 * @param {(pollId) => void} [onOpenPoll]  a slot's "being voted on" line: show the poll (Overview)
 * @param {number|null} [initialDay]  open on this day (a whole-day number),
 *   e.g. from a day tapped in the Overview's "Trip at a glance"
 * @param {boolean} [active]  the tab is the one showing (coming back to it opens today)
 * @param {{ slot: string, key: any }|null} [focusSlot]  a notification's part
 *   of that day: scroll to it and let it glow (a new key plays it again)
 */
export default function ItineraryTab({
  trip,
  liveKey = 0,
  sortedDests,
  canEdit,
  onEditTripDates,
  renderOverlay,
  onScrollLock,
  onBack,
  headerRight = null,
  onListScroll,
  onOpenPoll,
  onTripChanged,
  initialDay = null,
  active = true,
  focusSlot = null,
}) {
  const styles = useStyles();
  const { colors: COLORS, isDark } = useTheme();
  // The floating tab bar (higher on Android with the three-button navigation bar).
  const TAB_BAR_SPACE = useFloatingBarBottom() + 64 + SIZES.spacing_sm;
  const { height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // As last loaded for this trip, at once (switching tabs is instant); the
  // fresh copy loads behind it.
  const [items, setItems] = useState(() => peekItinerary(trip.id) || []);
  const [status, setStatus] = useState(() => (peekItinerary(trip.id) ? 'ready' : 'loading')); // loading | ready | error
  // What you see is what the next visit starts from (your own edits too).
  useEffect(() => {
    if (status === 'ready') setCache(CacheKeys.itinerary(trip.id), items);
  }, [status, items, trip.id]);
  const [selectedDay, setSelectedDay] = useState(null);
  const [expandedId, setExpandedId] = useState(null); // stop open in its sheet
  const [addSlot, setAddSlot] = useState(null); // add sheet open for this part of the day
  const [addAtStay, setAddAtStay] = useState(false); // ...opened straight at "where are you staying?"
  const [mapOpen, setMapOpen] = useState(false);
  const navigation = useNavigation();
  // Left the map for a place page: open it again on the way back.
  const reopenMap = useRef(false);
  useEffect(() => navigation.addListener('focus', () => {
    if (!reopenMap.current) return;
    reopenMap.current = false;
    setMapOpen(true);
  }), [navigation]);
  const [staySheet, setStaySheet] = useState(null); // null | { stay?, draft? }
  const [clearing, setClearing] = useState(false);
  // Removed, with Undo in its place until it's deleted: { item, day, slot, index }.
  const [removed, setRemoved] = useState(null);
  const pendingDelete = useRef(null); // { item, timer }
  // Stops you just added: they glow once in the list (no toast).
  const [mineNew, setMineNew] = useState(() => new Set());
  const savedIdOf = useRef(new Map()); // a just-added card's temporary id → its saved id
  // A date that just got a stop moved onto it: it pops once.
  const [popDay, setPopDay] = useState(null);

  // The plan's own scroll (nudged while dragging near the edges).
  const scrollRef = useRef(null);
  const scrollPos = useRef({ y: 0, max: 0, viewH: 0 });
  const [headerH, setHeaderH] = useState(insets.top + 150);
  const scrollBy = (dy) => {
    const p = scrollPos.current;
    const next = Math.max(0, Math.min(p.max, p.y + dy));
    if (next === p.y) return false;
    p.y = next;
    scrollRef.current?.scrollTo({ y: next, animated: false });
    return true;
  };

  const [drag, setDrag] = useState(null); // { kind: 'item', item, title, bar, icon }
  const [hover, setHover] = useState(null); // { key, after? }
  const dayStripRef = useAnimatedRef();
  const zones = useRef(createZones()).current;
  const ghost = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  // Where the finger is on the lifted card: the card stays put under the
  // finger when it lifts, and only moves as the finger does.
  const ghostGrab = useRef(new Animated.ValueXY({ x: 130, y: 36 })).current;
  const [ghostW, setGhostW] = useState(260);
  const hoverRef = useRef(null);
  const dragRef = useRef(null);
  const autoScroll = useRef({ timer: null, dir: 0, x: 0, y: 0 });
  // When the last drag ended: the release after a long press must not also
  // count as a tap (opening the stop).
  const dragEndedAt = useRef(0);
  const wasDrag = () => !!dragRef.current || Date.now() - dragEndedAt.current < 500;
  const itemsRef = useRef(items);
  itemsRef.current = items;


  /** A day's slot, in order, from the latest items (never a stale render). */
  const slotList = (day, slot) => itemsRef.current
    .filter((i) => isoToDay(i.scheduledDate) === day && slotOf(i) === slot)
    .sort(compareInSlot);

  const days = useMemo(() => tripDays(trip, sortedDests), [trip, sortedDests]);
  const stays = useMemo(() => tripStays(sortedDests), [sortedDests]);
  const daySet = useMemo(() => new Set(days.map((d) => d.day)), [days]);

  // Pull down on the plan to reload it (friends' changes also come in live).
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    load().finally(() => setRefreshing(false));
  };

  const load = useCallback(async () => {
    try {
      const data = await getItinerary(trip.id);
      // A stop waiting to be deleted (Undo still showing) stays hidden.
      const gone = pendingDelete.current?.item.id;
      setItems(gone ? data.filter((i) => i.id !== gone) : data);
      setStatus('ready');
    } catch (e) {
      // Offline or the server didn't answer: keep showing the saved copy if
      // there is one; only show the error when there's nothing to show.
      setStatus(peekItinerary(trip.id) ? 'ready' : 'error');
    }
  }, [trip.id]);
  // Back online: reload what may have failed.
  useOnReconnect(load);

  useEffect(() => {
    if (!peekItinerary(trip.id)) setStatus('loading');
    load();
  }, [load]);

  // Weather for the day card (only stops visited now or in the next ~10
  // days get any). Asked again when the dates or stops change.
  const [weather, setWeather] = useState(() => peekTripWeather(trip.id));
  const stopsKey = (sortedDests || []).map((d) => `${d.id}:${d.startDate || ''}:${d.endDate || ''}`).join('|');
  useEffect(() => {
    let cancelled = false;
    getTripWeather(trip.id).then((w) => { if (!cancelled && w) setWeather(w); });
    return () => { cancelled = true; };
  }, [trip.id, trip.startDate, trip.endDate, stopsKey]);
  // Today's sky moves on (dusk, then night) while the tab is open.
  useSkyClock(!!weather?.destinations?.some((d) => d.now));

  // Polls live on the Overview. Here an open poll about a day and part of
  // the day is only a reminder line in that slot ("being voted on"), which
  // takes you to it, until the winner goes into the plan.
  const [polls, setPolls] = useState(() => peekPolls(trip.id) || []);
  useEffect(() => {
    let cancelled = false;
    getPolls(trip.id).then((list) => {
      if (cancelled) return;
      rememberPolls(trip.id, list);
      setPolls(list);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [trip.id, liveKey]);
  // Stops a friend just added (live): they glow once.
  const freshItems = useLiveArrivals(items, liveKey);

  // A friend changed the trip (live update): reload quietly, but never in the
  // middle of a drag. The reload waits until you let go.
  const liveReloadPending = useRef(false);
  useEffect(() => {
    if (!liveKey) return;
    if (drag) liveReloadPending.current = true;
    else load();
  }, [liveKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!drag && liveReloadPending.current) {
      liveReloadPending.current = false;
      load();
    }
  }, [drag, load]);

  // Open on today while the trip is under way, otherwise on Day 1.
  useEffect(() => {
    if (!days.length) { setSelectedDay(null); return; }
    setSelectedDay((current) => {
      if (current != null && daySet.has(current)) return current;
      if (initialDay != null && daySet.has(initialDay)) return initialDay;
      const today = todayDay();
      return daySet.has(today) ? today : days[0].day;
    });
  }, [days, daySet]);

  // Coming back to the tab: today again (Day 1 before the trip), unless it
  // was opened for a day (a notification, "Trip at a glance").
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current && days.length) {
      const today = todayDay();
      setSelectedDay(initialDay != null && daySet.has(initialDay)
        ? initialDay
        : daySet.has(today) ? today : days[0].day);
    }
    wasActive.current = active;
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  // The tab stays open in the background, so a day picked later from
  // Overview ("Trip at a glance") switches to it here.
  useEffect(() => {
    if (initialDay != null && daySet.has(initialDay)) setSelectedDay(initialDay);
  }, [initialDay]); // eslint-disable-line react-hooks/exhaustive-deps

  // A notification's part of the day: back on its day, then (once that day
  // is drawn) scroll so the part sits under the header, and it glows once.
  const [flashSlot, setFlashSlot] = useState(null);
  useEffect(() => {
    if (!focusSlot) return undefined;
    if (initialDay != null && daySet.has(initialDay)) setSelectedDay(initialDay);
    const timers = [];
    const go = (tries) => {
      zones.measure(`slot:${focusSlot.slot}`, (rect) => {
        if (!rect) {
          // Not drawn yet (still loading, or an empty "anytime"): try a little later.
          if (tries > 0) timers.push(setTimeout(() => go(tries - 1), 250));
          return;
        }
        // From the top of the plan's own scroll (it starts under the header).
        zones.measure('timeline', (list) => {
          const top = list ? list.y : headerH;
          const target = Math.max(0, scrollPos.current.y + rect.y - top - SIZES.spacing_sm);
          scrollRef.current?.scrollTo({ y: target, animated: true });
          setFlashSlot(focusSlot.slot);
          timers.push(setTimeout(() => setFlashSlot(null), 1600));
        });
      });
    };
    timers.push(setTimeout(() => go(8), 350));
    return () => timers.forEach(clearTimeout);
  }, [focusSlot?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // The dates are a wheel: the chosen day turns to the middle.
  const wheelX = useSharedValue(0);
  const [wheelW, setWheelW] = useState(0);
  const wheelPlaced = useRef(false);
  const wheelIdx = useSharedValue(-1);
  const dialClick = useCallback(() => { Haptics.selectionAsync().catch(() => {}); }, []);
  // The orange follows the chosen day (`wheelSel`, in px along the dial),
  // and the dial's scroll only while a finger spins it (`wheelLive`).
  const wheelSel = useSharedValue(0);
  const wheelLive = useSharedValue(false);
  // A click each time a date passes the marker.
  const onWheelScroll = useAnimatedScrollHandler({
    onBeginDrag: () => { wheelLive.value = true; },
    onScroll: (e) => {
      wheelX.value = e.contentOffset.x;
      const idx = Math.round(e.contentOffset.x / DAY_PILL_STEP);
      if (idx !== wheelIdx.value) {
        if (wheelIdx.value >= 0 && e.contentOffset.x > -1) runOnJS(dialClick)();
        wheelIdx.value = idx;
      }
    },
  });
  useEffect(() => {
    const idx = days.findIndex((d) => d.day === selectedDay);
    if (idx < 0 || !wheelW) return;
    const to = idx * DAY_PILL_STEP;
    const animated = wheelPlaced.current;
    // Spun to it by hand: the orange is already there. Tapped (or opened on
    // it): the orange moves over to it as the dial turns.
    if (wheelLive.value || !animated) wheelSel.value = to;
    else wheelSel.value = withTiming(to, { duration: 280, easing: REasing.out(REasing.cubic) });
    wheelLive.value = false;
    runOnUI((tx, anim) => {
      'worklet';
      scrollTo(dayStripRef, tx, 0, anim);
    })(to, animated);
    wheelPlaced.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days.length, selectedDay, wheelW]);
  // Spun by hand: the date it stops on is the day.
  const onWheelStop = (e) => {
    if (drag) return;
    const idx = Math.round(e.nativeEvent.contentOffset.x / DAY_PILL_STEP);
    const d = days[Math.max(0, Math.min(days.length - 1, idx))];
    if (d && d.day !== selectedDay) setSelectedDay(d.day);
    else if (d) {
      // Back on the same day: hand the orange back to the chosen day.
      wheelSel.value = days.indexOf(d) * DAY_PILL_STEP;
      wheelLive.value = false;
    }
  };

  useEffect(() => () => {
    // Leaving with an Undo still showing: delete it now.
    const pending = pendingDelete.current;
    if (pending) {
      clearTimeout(pending.timer);
      deleteItineraryItem(trip.id, pending.item.id).catch(() => {});
    }
    renderOverlay?.(null);
    onScrollLock?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Day -> slot -> items in order.
  const plan = useMemo(() => {
    const map = new Map();
    items.forEach((i) => {
      const d = isoToDay(i.scheduledDate);
      if (!map.has(d)) map.set(d, { morning: [], afternoon: [], evening: [], anytime: [] });
      map.get(d)[slotOf(i)].push(i);
    });
    map.forEach((slots) => Object.values(slots).forEach((list) => list.sort(compareInSlot)));
    return map;
  }, [items]);
  const slotsFor = useCallback(
    (day) => plan.get(day) || { morning: [], afternoon: [], evening: [], anytime: [] },
    [plan]
  );

  const plannedPlaceIds = useMemo(
    () => new Set(items.map((i) => i.tripPlaceId).filter(Boolean)),
    [items]
  );
  const placeById = useMemo(() => {
    const map = new Map();
    sortedDests.forEach((d) => (d.places || []).forEach((p) => map.set(p.id, { ...p, destId: d.id })));
    return map;
  }, [sortedDests]);

  const outside = items.filter((i) => !daySet.has(isoToDay(i.scheduledDate)));
  const current = days.find((d) => d.day === selectedDay) || days[0];

  // ── Showing what changed (in the plan itself, not a toast) ─────────────
  /** Glow these stops once, after `delay` ms (e.g. once the add sheet is gone). */
  const glowNew = useCallback((ids, delay = 0) => {
    setTimeout(() => {
      // Saved meanwhile: glow the saved card.
      ids = ids.map((id) => savedIdOf.current.get(id) || id);
      setMineNew((prev) => new Set([...prev, ...ids]));
      setTimeout(() => setMineNew((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      }), 1600);
    }, delay);
  }, []);
  /** Pop the date a stop was just moved onto. */
  const popDate = useCallback((day) => {
    setPopDay(day);
    setTimeout(() => setPopDay((d) => (d === day ? null : d)), 700);
  }, []);

  // ── Changes (optimistic, put back on failure) ───────────────────────────
  /**
   * Put item `id` on `day` in `slot` at position `index` (end if null),
   * renumbering that slot. Moving to a different part of the day clears an
   * exact time (it would no longer fit). Returns false if it failed.
   */
  const moveItem = async (id, { day, slot, index = null }) => {
    const all = itemsRef.current;
    const item = all.find((i) => i.id === id);
    if (!item) return false;
    const fromDay = isoToDay(item.scheduledDate);
    const fromSlot = slotOf(item);
    // A set time no longer fits once the item moves to another part of the day.
    const clearTime = (slot !== fromSlot || slot === 'anytime') && hasTime(item.startTime);
    const target = slotList(day, slot).filter((i) => i.id !== id);
    const at = index == null ? target.length : Math.max(0, Math.min(index, target.length));
    target.splice(at, 0, item);
    const changes = target.map((i, n) => ({
      id: i.id,
      scheduledDate: i.id === id ? dayToIso(day) : i.scheduledDate,
      slot,
      sortOrder: n,
      clearTime: i.id === id && clearTime,
    }));
    const unchanged = changes.every((c) => {
      const i = all.find((x) => x.id === c.id);
      return isoToDay(i.scheduledDate) === isoToDay(c.scheduledDate) && slotOf(i) === c.slot
        && (i.sortOrder ?? 0) === c.sortOrder && !c.clearTime;
    });
    if (unchanged) return true;

    const before = all;
    animateNext();
    setItems((prev) => prev.map((i) => {
      const c = changes.find((x) => x.id === i.id);
      if (!c) return i;
      return {
        ...i,
        scheduledDate: c.scheduledDate,
        slot: c.slot,
        sortOrder: c.sortOrder,
        ...(c.clearTime ? { startTime: null, endTime: null } : {}),
      };
    }));
    // Saved in the background; the card has already moved.
    // Cards still being created (temporary ids) get their order when they're saved.
    const toSave = changes.filter((c) => !String(c.id).startsWith('temp-'));
    const saved = (toSave.length ? arrangeItinerary(trip.id, toSave) : Promise.resolve()).then(() => true, (e) => {
      setItems(before);
      showAlert('Could not move that', errorMessage(e));
      return false;
    });

    // Onto another day, it leaves this one: its date pops to say where it went.
    if (day !== fromDay) popDate(day);
    return saved;
  };

  /**
   * Add a saved place to `day` / `slot` (at `index`, end if null). The card
   * appears straight away with a temporary id; the server copy replaces it
   * when the save finishes (or it's taken back out if the save fails).
   */
  /** Where a timed item goes in its part of the day: before the first later one. */
  const timeIndex = (list, time) => {
    const m = timeToMinutes(time);
    if (m == null) return list.length;
    const i = list.findIndex((it) => hasTime(it.startTime) && timeToMinutes(it.startTime) > m);
    return i < 0 ? list.length : i;
  };

  const addPlace = (place, { day, slot, index = null, startTime = null, notes = null, glowAfter = 0 }) => {
    if (plannedPlaceIds.has(place.id)) return;
    const stopId = place.destId || current?.stop?.id;
    if (!stopId) return;

    const list = slotList(day, slot);
    const at = index == null ? timeIndex(list, startTime) : Math.max(0, Math.min(index, list.length));
    const tempId = `temp-${place.id}-${Date.now()}`;
    const draft = {
      id: tempId,
      tripId: trip.id,
      destinationId: stopId,
      tripPlaceId: place.id,
      title: place.placeName,
      category: placeToItineraryCategory(place.category),
      scheduledDate: dayToIso(day),
      startTime,
      endTime: null,
      notes: notes || null,
      slot,
      sortOrder: at,
      createdAt: new Date().toISOString(),
    };
    // New order for the part of the day, with the new card in place.
    const ordered = list.slice();
    ordered.splice(at, 0, draft);
    const orderOf = new Map(ordered.map((i, n) => [i.id, n]));
    animateNext();
    setItems((prev) => [
      ...prev.map((i) => (orderOf.has(i.id) ? { ...i, sortOrder: orderOf.get(i.id) } : i)),
      draft,
    ]);

    const created = createItineraryItem(trip.id, {
      destinationId: stopId,
      tripPlaceId: place.id,
      title: place.placeName,
      category: draft.category,
      scheduledDate: draft.scheduledDate,
      startTime,
      notes: notes || null,
      slot,
      sortOrder: at,
    }).then((item) => {
      setItems((prev) => prev.map((i) => (i.id === tempId ? { ...item, sortOrder: at } : i)));
      savedIdOf.current.set(tempId, item.id);
      setMineNew((prev) => (prev.has(tempId) ? new Set([...prev, item.id]) : prev)); // still glowing
      // Others in the part shifted down: save their new order too.
      const shifted = ordered.filter((i) => i.id !== tempId && i.sortOrder !== orderOf.get(i.id));
      if (shifted.length) {
        arrangeItinerary(trip.id, shifted.map((i) => ({
          id: i.id, scheduledDate: i.scheduledDate, slot, sortOrder: orderOf.get(i.id),
        }))).catch(() => {});
      }
      return item;
    }, (e) => {
      setItems((prev) => prev.filter((i) => i.id !== tempId));
      showAlert('Could not add to plan', errorMessage(e));
      return null;
    });

    // No toast: the new stop glows in its place (once the sheet is gone).
    glowNew([tempId], glowAfter);
  };

  /** A typed entry ("Flight to Osaka", "Check in"). Resolves true when it's in. */
  const addCustom = async ({ title, category = 'custom', slot, notes = null, startTime = null }) => {
    const stopId = current?.stop?.id;
    if (!title || !stopId) return false;
    try {
      const list = slotList(current.day, slot);
      const at = timeIndex(list, startTime);
      const created = await createItineraryItem(trip.id, {
        destinationId: stopId,
        title,
        category,
        scheduledDate: dayToIso(current.day),
        startTime,
        slot,
        notes: notes || null,
        sortOrder: at,
      });
      // Later ones in the part move down one.
      const shifted = list.slice(at);
      animateNext();
      setItems((prev) => [
        ...prev.map((i) => {
          const n = shifted.indexOf(i);
          return n < 0 ? i : { ...i, sortOrder: at + 1 + n };
        }),
        { ...created, sortOrder: at },
      ]);
      glowNew([created.id], SHEET_CLOSE_MS); // from the add sheet: glows once it's closed
      if (shifted.length) {
        arrangeItinerary(trip.id, shifted.map((i, n) => ({
          id: i.id, scheduledDate: i.scheduledDate, slot, sortOrder: at + 1 + n,
        }))).catch(() => {});
      }
      return true;
    } catch (e) {
      showAlert('Could not add that', errorMessage(e));
      return false;
    }
  };

  /** Actually delete a removed stop (its Undo time is up). Put back if it fails. */
  const deleteNow = (item) => {
    deleteItineraryItem(trip.id, item.id).catch((e) => {
      animateNext();
      setItems((prev) => (prev.some((i) => i.id === item.id) ? prev : [...prev, item]));
      showAlert('Could not remove that', errorMessage(e));
    });
  };

  /**
   * Remove a stop: it goes at once, and an Undo row sits in its place for a
   * few seconds. It's only deleted when that time is up (or you leave), so
   * Undo puts back the very same stop.
   */
  const removeItem = (item) => {
    // One Undo at a time: an earlier one is deleted now.
    const earlier = pendingDelete.current;
    if (earlier) {
      clearTimeout(earlier.timer);
      deleteNow(earlier.item);
    }
    const day = isoToDay(item.scheduledDate);
    const slot = slotOf(item);
    const index = slotList(day, slot).findIndex((i) => i.id === item.id);
    animateNext();
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    if (expandedId === item.id) setExpandedId(null);
    setRemoved({ item, day, slot, index: Math.max(0, index) });
    const timer = setTimeout(() => {
      pendingDelete.current = null;
      setRemoved((r) => (r?.item.id === item.id ? null : r));
      deleteNow(item);
    }, UNDO_MS);
    pendingDelete.current = { item, timer };
  };

  const undoRemove = () => {
    const pending = pendingDelete.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingDelete.current = null;
    Haptics.selectionAsync().catch(() => {});
    animateNext();
    setItems((prev) => [...prev, pending.item]);
    setRemoved(null);
    glowNew([pending.item.id]);
  };

  /** Save edits made in the open item (time, note, title, category). */
  const updateItem = async (item, changes) => {
    const before = itemsRef.current;
    const local = { ...changes };
    if (local.startTime === '') local.startTime = null;
    if (local.endTime === '') local.endTime = null;
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...local } : i)));
    try {
      await updateItineraryItem(trip.id, item.id, changes);
    } catch (e) {
      setItems(before);
      showAlert('Could not save that', errorMessage(e));
    }
  };

  /**
   * Setting a time files the item under the matching part of the day, placed
   * among that part's timed items in time order.
   */
  const setItemTime = async (item, time) => {
    const slot = slotForTime(time);
    const day = isoToDay(item.scheduledDate);
    const m = timeToMinutes(time);
    const list = slotList(day, slot).filter((i) => i.id !== item.id);
    let index = list.findIndex((i) => hasTime(i.startTime) && timeToMinutes(i.startTime) > m);
    if (index < 0) index = list.length;
    await moveItem(item.id, { day, slot, index });
    await updateItem(item, { startTime: time, endTime: '', slot });
  };

  const clearOutside = () => {
    if (!days.length) return;
    showAlert(
      'Clear items outside the trip?',
      `${outside.length} ${outside.length === 1 ? 'item is' : 'items are'} scheduled on days that are no longer part of this trip.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            setClearing(true);
            try {
              await deleteItineraryOutsideRange(trip.id, dayToIso(days[0].day), dayToIso(days[days.length - 1].day));
              setItems((prev) => prev.filter((i) => daySet.has(isoToDay(i.scheduledDate))));
            } catch (e) {
              showAlert('Could not clear', errorMessage(e));
            } finally {
              setClearing(false);
            }
          },
        },
      ]
    );
  };

  // ── Drag and drop ────────────────────────────────────────────────────────
  const startDrag = (payload, x, y) => {
    if (!canEdit) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    ghost.setValue({ x, y });
    // Lift the card where it is: until it's measured (a frame), keep the
    // finger at the card's usual spot.
    ghostGrab.setValue({ x: 130, y: 36 });
    if (payload?.item) {
      zones.measure(`item:${payload.item.id}`, (r) => {
        if (!r) return;
        ghostGrab.setValue({ x: x - r.x, y: y - r.y });
        setGhostW(r.w);
      });
    }
    hoverRef.current = null;
    setHover(null);
    dragRef.current = payload;
    setDrag(payload);
    onScrollLock?.(true);
    zones.measureAll();
  };

  // Measure again once the drag layout is on screen (Anytime and the bin
  // appear), and whenever the gap moves (the cards around it shift).
  useEffect(() => {
    if (!drag) return undefined;
    const frame = requestAnimationFrame(() => zones.measureAll());
    return () => cancelAnimationFrame(frame);
  }, [drag, hover, zones]);

  const applyHover = (hit) => {
    hoverRef.current = hit;
    setHover(hit);
    if (hit && !hit.same) Haptics.selectionAsync().catch(() => {});
  };

  /**
   * Where a drop at (x, y) would land. Over a date or the bin: that. Over the
   * plan: a part of the day and the place in it (between the two stops whose
   * middles the finger is between). Nothing in the plan moves while dragging,
   * so the positions measured at the start stay right.
   */
  const dropAt = (x, y) => {
    const hit = zones.hit(x, y);
    if (!hit) return null;
    if (hit.key.startsWith('dock') || hit.key.startsWith('day:')) return { key: hit.key };
    const moving = dragRef.current?.item;
    const slot = hit.key.startsWith('slot:')
      ? hit.key.slice(5)
      : slotOf(items.find((i) => `item:${i.id}` === hit.key) || {});
    const all = daySlots[slot] || [];
    const list = all.filter((i) => i.id !== moving?.id);
    const index = list.filter((i) => {
      const r = zones.rect(`item:${i.id}`);
      return r && y > r.y + r.h / 2;
    }).length;
    // Right where it already is: nothing to show (it wouldn't move).
    const same = !!moving && slotOf(moving) === slot && isoToDay(moving.scheduledDate) === current?.day
      && all.findIndex((i) => i.id === moving.id) === index;
    return { key: `slot:${slot}`, index, same };
  };

  const updateHover = (x, y) => {
    const hit = dropAt(x, y);
    const prev = hoverRef.current;
    if (hit?.key === prev?.key && hit?.index === prev?.index && hit?.same === prev?.same) return;
    applyHover(hit);
  };

  const stopAutoScroll = () => {
    clearInterval(autoScroll.current.timer);
    autoScroll.current.timer = null;
    autoScroll.current.dir = 0;
  };

  // Near the top or bottom of the plan while dragging: scroll it, measuring
  // the drop targets again as they move.
  const setAutoScroll = (dir) => {
    const a = autoScroll.current;
    if (dir === a.dir) return;
    stopAutoScroll();
    if (!dir) return;
    a.dir = dir;
    a.timer = setInterval(() => {
      if (!scrollBy(dir * 22)) return;
      zones.measureAll();
      setTimeout(() => updateHover(a.x, a.y), 16);
    }, 40);
  };

  const binTop = screenH - TAB_BAR_SPACE - BIN_HEIGHT;
  const moveDrag = (x, y) => {
    ghost.setValue({ x, y });
    autoScroll.current.x = x;
    autoScroll.current.y = y;
    // Just under the dates (not on them: they're drop targets), and just
    // above the bin.
    if (y > headerH && y < headerH + 70) setAutoScroll(-1);
    else if (y > binTop - 80 && y < binTop - 4) setAutoScroll(1);
    else setAutoScroll(0);
    updateHover(x, y);
  };

  const endDrag = (x, y, canceled) => {
    const payload = dragRef.current;
    dragRef.current = null;
    dragEndedAt.current = Date.now();
    stopAutoScroll();
    // Where it lands is what was shown (the line / the highlighted target).
    const hit = canceled || hoverRef.current?.same ? null : (hoverRef.current || null);
    setDrag(null);
    setHover(null);
    hoverRef.current = null;
    onScrollLock?.(false);
    if (!payload || !hit) return;
    dropOn(payload, hit);
  };

  const dropOn = (payload, hit) => {
    const [kind, value] = [hit.key.split(':')[0], hit.key.slice(hit.key.indexOf(':') + 1)];
    const moving = payload.item;
    if (kind === 'dock-bin') {
      removeItem(moving);
      return;
    }
    if (kind === 'day') {
      const day = Number(value);
      if (day !== isoToDay(moving.scheduledDate)) moveItem(moving.id, { day, slot: slotOf(moving) });
      return;
    }
    if (!current) return;
    if (kind === 'item') {
      // Before or after another card, in that card's part of the day.
      const target = items.find((i) => i.id === value);
      if (!target || target.id === moving.id) return;
      const slot = slotOf(target);
      const list = slotList(current.day, slot).filter((i) => i.id !== moving.id);
      const index = list.findIndex((i) => i.id === target.id) + (hit.after ? 1 : 0);
      moveItem(moving.id, { day: current.day, slot, index });
      return;
    }
    if (kind === 'slot') {
      moveItem(moving.id, { day: current.day, slot: value, index: hit.index ?? null });
    }
  };

  const dragHandlers = { onStart: startDrag, onMove: moveDrag, onEnd: endDrag };

  /** One place up or down the day (into the next part at the ends): the handle's screen-reader actions. */
  const nudge = (item, dir) => {
    const day = isoToDay(item.scheduledDate);
    const slot = slotOf(item);
    const list = slotList(day, slot);
    const pos = list.findIndex((i) => i.id === item.id);
    Haptics.selectionAsync().catch(() => {});
    if (dir < 0 && pos > 0) {
      moveItem(item.id, { day, slot, index: pos - 1 });
    } else if (dir > 0 && pos < list.length - 1) {
      moveItem(item.id, { day, slot, index: pos + 1 });
    } else {
      const next = SLOT_KEYS[SLOT_KEYS.indexOf(slot) + dir];
      if (next) moveItem(item.id, { day, slot: next, index: dir < 0 ? null : 0 });
    }
  };

  // ── Overlay (ghost, bin), drawn by the trip screen ──────────────────────
  const overlay = useMemo(() => {
    if (!drag) return null;
    return (
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {drag && (
          <>
            {/* A small bin: drop a stop on it to remove it. (The target is a
                bit bigger than the circle, so it's easy to hit.) */}
            <View style={[styles.binRow, { bottom: TAB_BAR_SPACE }]} pointerEvents="none">
              <View
                ref={zones.register('dock-bin')}
                onLayout={() => zones.measure('dock-bin')}
                collapsable={false}
                style={styles.binHit}
                accessibilityLabel="Drop here to remove"
              >
                <View style={[styles.bin, hover?.key === 'dock-bin' && styles.binOn]}>
                  <Ionicons name="trash-outline" size={22} color={hover?.key === 'dock-bin' ? COLORS.white : COLORS.error} />
                </View>
              </View>
            </View>

            {/* The card under your finger. */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.ghost,
                { width: ghostW },
                { transform: [{ translateX: Animated.subtract(ghost.x, ghostGrab.x) }, { translateY: Animated.subtract(ghost.y, ghostGrab.y) }, { scale: 1.03 }] },
              ]}
            >
              <View style={[styles.ghostTile, { backgroundColor: drag.bar || COLORS.accent }]}>
                <Ionicons name={drag.icon || 'bookmark'} size={20} color={COLORS.white} />
              </View>
              <Text style={styles.ghostTitle} numberOfLines={2}>{drag.title}</Text>
              <Ionicons name="reorder-three" size={24} color={COLORS.textMuted} />
            </Animated.View>
          </>
        )}

      </View>
    );
    // Only drag / hover changes rebuild it: anything else here would
    // re-send it to the trip screen on every render (an update loop).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag, hover, ghostW]);

  useEffect(() => {
    renderOverlay?.(overlay);
  }, [overlay, renderOverlay]);

  useEffect(() => () => {
    clearInterval(autoScroll.current.timer);
  }, []);

  // ── Frame: header + dates on top, the plan scrolling under them ─────────
  const wrap = (content, { dayStrip = null, fab = false, sheets = null, map = false } = {}) => (
    <View style={styles.screen}>
      {/* The same header as Budget and Checklist (title in the middle, back on
          the left), with the dates under it. */}
      <ScreenHeader
        floating={false}
        title="Itinerary"
        subtitle={trip.name}
        titleInset={headerRight ? 96 : 38 + SIZES.spacing_sm}
        style={styles.header}
        onLayout={(e) => setHeaderH(Math.round(e.nativeEvent.layout.height))}
        left={(
          <TouchableOpacity
            style={styles.back}
            onPress={onBack}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Back to overview"
            hitSlop={8}
          >
            <Ionicons name="chevron-back" size={22} color={COLORS.white} />
          </TouchableOpacity>
        )}
        right={(map || headerRight) ? (
          <View style={styles.headerRight}>
            {headerRight}
            {/* The day's map: always in reach, whatever is scrolled. */}
            {map && (
              <TouchableOpacity
                style={styles.back}
                onPress={() => setMapOpen(true)}
                activeOpacity={0.8}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Show the day on a map"
              >
                <Ionicons name="map-outline" size={19} color={COLORS.white} />
              </TouchableOpacity>
            )}
          </View>
        ) : null}
      >
        {dayStrip}
      </ScreenHeader>

      {/* The plan (also the area where stops count as drop targets). */}
      <View ref={zones.register('timeline')} collapsable={false} style={styles.flex}>
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          scrollEnabled={!drag}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={(e) => { scrollPos.current.y = e.nativeEvent.contentOffset.y; onListScroll?.(e); }}
          onLayout={(e) => { scrollPos.current.viewH = e.nativeEvent.layout.height; }}
          onContentSizeChange={(_, h) => {
            const p = scrollPos.current;
            p.max = Math.max(0, h - p.viewH);
          }}
          contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_SPACE + 96 }]}
          refreshControl={(
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              enabled={!drag}
              tintColor={COLORS.accent}
              colors={[COLORS.accent]}
            />
          )}
        >
          {content}
        </ScrollView>
      </View>

      {fab && !drag && (
        <FloatingAddButton onPress={() => openAdd(null)} accessibilityLabel="Add a stop" />
      )}
      {sheets}
    </View>
  );

  // ── States ───────────────────────────────────────────────────────────────
  // Loading: placeholders shaped like the plan, so nothing jumps when it arrives.
  if (status === 'loading') {
    return wrap(<ItinerarySkeleton />);
  }

  if (status === 'error') {
    return wrap(
      <View style={[styles.card, styles.center]}>
        <Ionicons name="cloud-offline-outline" size={32} color={COLORS.textMuted} />
        <Text style={styles.stateTitle}>Couldn't load the itinerary</Text>
        <TouchableOpacity
          style={styles.solidButton}
          onPress={() => { setStatus('loading'); load(); }}
          activeOpacity={0.9}
        >
          <Text style={styles.solidButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!days.length) {
    return wrap(
      <View style={[styles.card, styles.center]}>
        <View style={[styles.bigIcon, { backgroundColor: isDark ? '#1F2B36' : '#ECF1F5' }]}>
          <Ionicons name="calendar" size={26} color={COLORS.primaryLight} />
        </View>
        <Text style={styles.stateTitle}>Set your trip dates to plan each day</Text>
        <Text style={styles.stateText}>Once the trip has dates, you'll get a day-by-day plan here.</Text>
        {canEdit && (
          <TouchableOpacity style={styles.solidButton} onPress={onEditTripDates} activeOpacity={0.9}>
            <Text style={styles.solidButtonText}>Set trip dates</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  // ── Selected day ─────────────────────────────────────────────────────────
  const daySlots = slotsFor(current.day);
  const dayCount = DAY_SLOTS.reduce((n, s) => n + daySlots[s.key].length, 0);
  // Every saved spot on the trip not planned yet, on every day. This day's
  // stop comes first; each row says which stop it's from.
  const multiStop = sortedDests.length > 1;
  const unplanned = sortedDests
    .slice()
    .sort((a, b) => (a.id === current.stop?.id ? -1 : b.id === current.stop?.id ? 1 : 0))
    .flatMap((d) => (d.places || [])
      .filter((p) => !plannedPlaceIds.has(p.id))
      .map((p) => ({ ...p, destId: d.id, destName: d.name })));

  // A place found by search in the add sheet: save it to its stop first (it
  // isn't one of the trip's places yet), then plan it like a saved one.
  // True once it's in; false (sheet stays open) if it couldn't be.
  const addFoundPlace = async (found, { day, slot, notes, startTime }) => {
    const plan = (place) => {
      addPlace(place, { day, slot, notes, startTime });
      return true;
    };
    const existing = [...placeById.values()].find((p) => p.placeId === found.placeId);
    if (existing) {
      if (!plannedPlaceIds.has(existing.id)) return plan(existing);
      showAlert('Already in the plan', `${existing.placeName} is already on one of your days.`);
      return false;
    }
    try {
      const details = await getPlaceDetails(found.placeId);
      const source = details
        ? { ...details, placeId: found.placeId, name: details.name || found.placeName }
        : { placeId: found.placeId, name: found.placeName };
      const res = await addPlaceToTrip(trip.id, found.destId, buildTripPlaceDto(source, found.category));
      // Saved before (by someone else, just now): pick it up with the trip.
      if (res.alreadyAdded || !res.id) {
        onTripChanged?.();
        showAlert('Already saved', `${found.placeName} is already in ${found.destName}. Pick it from your saved places.`);
        return false;
      }
      // The trip reloads in the background, for the place's photo and map pin.
      onTripChanged?.();
      return plan({ id: res.id, placeName: found.placeName, category: found.category, destId: found.destId });
    } catch (e) {
      showAlert('Could not add that place', errorMessage(e));
      return false;
    }
  };

  const thumbFor = (item) => {
    const place = item?.tripPlaceId ? placeById.get(item.tripPlaceId) : null;
    return place ? (placePhotoUrl(place.placeId) || normalizePhotoUrl(place.photoUrl)) : null;
  };

  // The day in visiting order (Morning → Afternoon → Evening → Anytime).
  const dayOrder = DAY_SLOTS.flatMap((sl) => daySlots[sl.key]);
  // The card's "First up": the day's first stop, when it is, and how it looks.
  const firstStop = dayOrder[0] || null;
  const firstCat = (firstStop && ITINERARY_CATEGORY[firstStop.category]) || ITINERARY_CATEGORY.custom;
  const firstWhen = !firstStop ? null
    : (timeToMinutes(firstStop.startTime) != null
      ? timeLabel(firstStop.startTime)
      : DAY_SLOTS.find((sl) => sl.key === slotOf(firstStop))?.label || null);
  const passPlace = current.stop
    ? (current.fromStop ? `${current.fromStop.name} → ${current.stop.name}` : current.stop.name)
    : null;
  const passKicker = [
    `DAY ${current.index + 1} OF ${days.length}`,
    current.day === todayDay() ? 'TODAY' : null,
    passPlace ? passPlace.toUpperCase() : null,
  ].filter(Boolean).join(' · ');

  const coordsOf = (item) => {
    const p = item.tripPlaceId ? placeById.get(item.tripPlaceId) : null;
    return p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)
      ? { latitude: p.latitude, longitude: p.longitude }
      : null;
  };
  // Map numbers: stops that have a location, in order (same on map + list).
  const stopNumber = new Map();
  const mapStops = [];
  dayOrder.forEach((item) => {
    const c = coordsOf(item);
    if (!c) return;
    stopNumber.set(item.id, mapStops.length + 1);
    const cat = ITINERARY_CATEGORY[item.category] || ITINERARY_CATEGORY.custom;
    mapStops.push({
      id: item.id,
      n: mapStops.length + 1,
      title: item.title,
      color: cat.bar,
      item,
      place: placeById.get(item.tripPlaceId),
      ...c,
    });
  });
  // Time spent getting from stop to stop (for the card's footer).
  const moveMinutes = mapStops.reduce((sum, st, i) => (
    i ? sum + (travelBetween(mapStops[i - 1], st)?.minutes || 0) : sum
  ), 0);

  // The day on the map: numbered stops, plus this stop's unplanned spots
  // as faded pins (plannable from the full map).
  const extras = unplanned
    .filter((p) => p.destId === current.stop?.id && Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
    .map((p) => ({ id: p.id, title: p.placeName, latitude: p.latitude, longitude: p.longitude, place: p }));
  // Where to centre the map when the day has nothing on it: a stop's city.
  const areaStop = (current?.stop && Number.isFinite(current.stop.latitude) ? current.stop : null)
    || sortedDests.find((d) => Number.isFinite(d.latitude) && Number.isFinite(d.longitude));
  const area = areaStop ? { latitude: areaStop.latitude, longitude: areaStop.longitude } : null;
  const dayTitle = `Day ${current.index + 1}${current.stop ? ` · ${current.stop.name}` : ''}`;

  // The floating + adds after what's already planned (or in the morning).
  /** Open a stop as tapping it in the plan does (stay entries open the stay). */
  function openStop(item) {
    if (String(item.id).startsWith('temp-')) return;
    if (item.stayRole) {
      const st = stays.find((x) => x.id === item.tripPlaceId);
      if (st) setStaySheet({ stay: st });
      return;
    }
    setExpandedId(item.id);
  }

  function openAdd(slotKey) {
    if (!canEdit) return;
    const last = ['evening', 'afternoon', 'morning'].find((k) => daySlots[k].length);
    setAddSlot(slotKey || last || 'morning');
  }

  /**
   * Between two stops: how far it is ("12 min walk · 0.9 km"), and free time
   * within the same part of the day when it's a useful gap (30 min – 3 h).
   */
  const renderGap = (prev, item) => {
    const travel = travelBetween(coordsOf(prev), coordsOf(item));
    let free = null;
    if (slotOf(prev) === slotOf(item) && hasTime(prev.startTime) && hasTime(item.startTime)) {
      const prevEnd = timeToMinutes(prev.endTime) ?? timeToMinutes(prev.startTime) + 60;
      const gap = timeToMinutes(item.startTime) - prevEnd - (travel?.minutes || 0);
      if (gap >= 30 && gap <= 180) free = `${formatDuration(gap)} free`;
    }
    if (!travel && !free) {
      return (
        <View key={`gap-${item.id}`} style={styles.gapSpace}>
          <View style={styles.gapLine} />
        </View>
      );
    }
    return (
      <View key={`gap-${item.id}`} style={styles.gapRow}>
        <View style={styles.gapLine} />
        <View style={styles.gapChip}>
          {travel && (
            <Ionicons
              name={travel.mode === 'drive' ? 'car-outline' : travel.mode === 'walk' ? 'walk-outline' : 'location-outline'}
              size={14}
              color={COLORS.textSecondary}
            />
          )}
          <Text style={styles.gapText} numberOfLines={1}>
            {[travel ? travelLabel(travel) : null, free].filter(Boolean).join('  ·  ')}
          </Text>
        </View>
      </View>
    );
  };

  /** A stop: type tile (with its map number), title, time and type, note; handle. */
  const renderItem = (item, { first = false, last = false } = {}) => {
    const cat = ITINERARY_CATEGORY[item.category] || ITINERARY_CATEGORY.custom;
    const dragging = drag?.item?.id === item.id;
    const timed = hasTime(item.startTime);
    const n = stopNumber.get(item.id);
    // Just added and still saving: shown, but not editable or movable yet.
    const saving = String(item.id).startsWith('temp-');
    // "Check in" / "Check out": made from the stay's nights, so they open the
    // stay (and move with its dates, not by dragging).
    const stayEntry = !!item.stayRole;
    // "Check out · Svamitva Emerald Square": the name as the title, "Check out"
    // where the type usually goes (so the name isn't cut short).
    const [stayLabel, ...stayName] = stayEntry ? String(item.title).split(' · ') : [];
    const shownTitle = stayEntry && stayName.length ? stayName.join(' · ') : item.title;
    const open = () => {
      if (saving || wasDrag()) return;
      if (stayEntry) {
        const st = stays.find((x) => x.id === item.tripPlaceId);
        if (st) setStaySheet({ stay: st });
        return;
      }
      setExpandedId(item.id);
    };
    const payload = { kind: 'item', item, title: item.title, bar: cat.bar, icon: cat.icon };
    const timeText = timed ? `${timeLabel(item.startTime)}${hasTime(item.endTime) ? `–${timeLabel(item.endTime)}` : ''}` : null;

    return (
      <React.Fragment key={item.id}>
        <View ref={zones.register(`item:${item.id}`)} collapsable={false} style={styles.stopRow}>
          {/* The day's route down the left: numbered like the map. */}
          <View style={styles.spine}>
            {!(first && last) && (
              <View style={[styles.spineLine, first && styles.spineLineFirst, last && styles.spineLineLast]} />
            )}
            {n ? (
              <View style={[styles.spineDot, n === 1 && styles.spineDotStart]}>
                <Text style={[styles.spineNo, n === 1 && styles.spineNoStart]}>{n}</Text>
              </View>
            ) : <View style={styles.spinePlain} />}
          </View>
          {/* Hold anywhere on the card to drag too (the handle is quicker). */}
          <DragSource style={styles.flex} enabled={canEdit && !saving && !stayEntry} payload={payload} {...dragHandlers}>
            <View style={[styles.item, dragging && styles.itemDragging, saving && styles.itemSaving]}>
              <ArrivalGlow active={freshItems.has(item.id) || mineNew.has(item.id)} />
              <TouchableOpacity
                style={styles.itemMain}
                onPress={open}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={[n ? `Stop ${n}` : null, item.title, timed ? `at ${timeLabel(item.startTime)}` : null, cat.label].filter(Boolean).join(', ')}
                accessibilityHint={canEdit ? 'Opens the stop. Drag the handle to move it.' : 'Opens the stop.'}
              >
                <View style={[styles.tile, { backgroundColor: cat.tint }]}>
                  <Ionicons name={cat.icon} size={21} color={cat.color} />
                </View>
                <View style={styles.itemText}>
                  <Text style={styles.itemTitle} numberOfLines={2}>{shownTitle}</Text>
                  <View style={styles.itemMetaRow}>
                    {timed && (
                      <View style={styles.timePill}>
                        <Ionicons name="time" size={13} color={COLORS.accentText} />
                        <Text style={styles.timePillText}>{timeText}</Text>
                      </View>
                    )}
                    <Text style={[styles.itemMeta, { color: cat.color }]} numberOfLines={1}>{stayEntry && stayName.length ? stayLabel : cat.label}</Text>
                  </View>
                  {!!item.notes && <Text style={styles.itemNote} numberOfLines={1}>{item.notes}</Text>}
                </View>
              </TouchableOpacity>
              {stayEntry && (
                <View style={styles.handle}>
                  <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
                </View>
              )}
              {canEdit && !stayEntry && (
                <DragSource enabled={!saving} delay={90} payload={payload} {...dragHandlers}>
                  <View
                    style={styles.handle}
                    accessible
                    accessibilityLabel={`Move ${item.title}`}
                    accessibilityHint="Hold and drag to move it, or onto a date."
                    accessibilityActions={[{ name: 'up', label: 'Move up' }, { name: 'down', label: 'Move down' }]}
                    onAccessibilityAction={(e) => { if (!saving) nudge(item, e.nativeEvent.actionName === 'up' ? -1 : 1); }}
                  >
                    <Ionicons name="reorder-three" size={28} color={saving ? COLORS.border : COLORS.textMuted} />
                  </View>
                </DragSource>
              )}
            </View>
          </DragSource>
        </View>
      </React.Fragment>
    );
  };

  /** Where a removed stop was: its name and Undo, until it's deleted. */
  const renderRemoved = () => (
    <Reanimated.View
      key={`removed-${removed.item.id}`}
      entering={FadeIn.duration(160)}
      exiting={FadeOut.duration(140)}
      style={styles.removedRow}
      accessibilityLiveRegion="polite"
    >
      <Ionicons name="trash-outline" size={17} color={COLORS.textMuted} />
      <Text style={styles.removedText} numberOfLines={1}>{`“${removed.item.title}” removed`}</Text>
      <TouchableOpacity
        style={styles.undoButton}
        onPress={undoRemove}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityRole="button"
        accessibilityLabel={`Undo removing ${removed.item.title}`}
      >
        <Text style={styles.undoText}>Undo</Text>
      </TouchableOpacity>
    </Reanimated.View>
  );

  const renderSlot = (slot) => {
    const list = daySlots[slot.key];
    // A stop just removed from here: its Undo row sits where it was.
    const gone = !drag && removed && removed.day === current.day && removed.slot === slot.key ? removed : null;
    const goneAt = gone ? Math.min(gone.index, list.length) : -1;
    const hoverHere = !!drag && hover?.key === `slot:${slot.key}`;
    // Where the dragged stop would land: a line before the stop at `index`
    // (counting without the one being dragged), or after the last.
    const lineAt = hoverHere && !hover.same ? hover.index : -1;
    let counted = 0;
    const slotPolls = polls.filter((p) => !p.isClosed && !p.itineraryItemId
      && p.scheduledDate && isoToDay(p.scheduledDate) === current.day
      && (p.slot || 'anytime') === slot.key);
    // Anytime only shows when it has something (or while dragging).
    if (slot.key === 'anytime' && !list.length && !slotPolls.length && !drag && !gone) return null;
    return (
      <View
        key={slot.key}
        ref={zones.register(`slot:${slot.key}`)}
        collapsable={false}
        style={[styles.slot, slot.key === DAY_SLOTS[0].key && styles.slotFirst]}
      >
        {/* Opened from a notification about this part of the day: it glows once. */}
        <ArrivalGlow active={flashSlot === slot.key} radius={SIZES.radius_xl} />
        {/* One line down the whole day, from "Your day" to the evening: the
            parts of the day are points on it, the stops hang off it. */}
        <View style={styles.slotSpine} pointerEvents="none" />
        <View style={styles.slotHead}>
          <View style={[styles.slotIcon, { backgroundColor: (isDark ? SLOT_LOOK_DARK : SLOT_LOOK)[slot.key].tint }]}>
            <Ionicons name={slot.icon} size={16} color={(isDark ? SLOT_LOOK_DARK : SLOT_LOOK)[slot.key].icon} />
          </View>
          <Text style={styles.slotTitle}>
            {slot.label.toUpperCase()}
            {list.length > 0 && <Text style={styles.slotCount}>{`  ·  ${list.length}`}</Text>}
          </Text>
        </View>

        {list.map((item) => {
          const at = dayOrder.indexOf(item);
          const prev = at > 0 ? dayOrder[at - 1] : null;
          const isMoving = drag?.item?.id === item.id;
          const lineHere = !isMoving && counted === lineAt;
          if (!isMoving) counted += 1;
          return (
            <React.Fragment key={item.id}>
              {/* How far it is from the stop before, within this part of the day. */}
              {list.indexOf(item) === goneAt && renderRemoved()}
              {prev && list.indexOf(item) > 0 && renderGap(prev, item)}
              {lineHere && <DropLine />}
              {renderItem(item, { first: list.indexOf(item) === 0, last: list.indexOf(item) === list.length - 1 })}
            </React.Fragment>
          );
        })}
        {gone && goneAt === list.length && renderRemoved()}
        {lineAt >= 0 && lineAt === counted && list.length > 0 && <DropLine end />}

        {/* Still being decided: a reminder that takes you to the poll. */}
        {!drag && slotPolls.map((p) => (
          <TouchableOpacity
            key={p.id}
            style={[styles.pollLine, list.length > 0 && styles.pollLineAfter]}
            onPress={() => onOpenPoll?.(p.id)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Being voted on: ${p.question}. Opens the poll.`}
          >
            <Ionicons name="stats-chart" size={15} color={COLORS.accentText} />
            <Text style={styles.pollLineText} numberOfLines={1}>
              <Text style={styles.pollLineLabel}>Being voted on · </Text>{p.question}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={COLORS.accentText} />
          </TouchableOpacity>
        ))}

        {canEdit && (!drag || !list.length) && (
          <TouchableOpacity
            style={[styles.addSlot, list.length > 0 && styles.addSlotAfter, hoverHere && styles.addSlotHover]}
            onPress={() => { if (!drag) openAdd(slot.key); }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Add to ${slot.label.toLowerCase()}`}
          >
            <Ionicons name={drag ? 'arrow-down' : 'add'} size={20} color={hoverHere ? COLORS.accentDeep : COLORS.primaryLight} />
            <Text style={[styles.addSlotText, hoverHere && styles.addSlotTextHover]}>
              {drag ? 'Drop here' : `Add to ${slot.label.toLowerCase()}`}
            </Text>
          </TouchableOpacity>
        )}
        {!canEdit && !list.length && !slotPolls.length && (
          <Text style={styles.slotNothing}>Nothing planned</Text>
        )}
      </View>
    );
  };

  // The dates: tap to switch day; while dragging, drop a stop on one to move it there.
  const wheelPad = Math.max(SIZES.spacing_lg, (wheelW - DAY_PILL_W) / 2);
  const dayStrip = (
    <View>
      <Reanimated.ScrollView
        ref={dayStripRef}
        horizontal
        scrollEnabled={!drag}
        showsHorizontalScrollIndicator={false}
        onLayout={(e) => setWheelW(Math.round(e.nativeEvent.layout.width))}
        onScroll={onWheelScroll}
        scrollEventThrottle={16}
        snapToInterval={DAY_PILL_STEP}
        decelerationRate="fast"
        onMomentumScrollEnd={onWheelStop}
        contentContainerStyle={[styles.dayStrip, { paddingHorizontal: wheelPad }]}
      >
        {days.map((d, i) => {
          const active = d.day === current.day;
          const s = slotsFor(d.day);
          const count = DAY_SLOTS.reduce((n, x) => n + s[x.key].length, 0);
          const target = !!drag && hover?.key === `day:${d.day}`;
          const today = d.day === todayDay();
          return (
            <View key={d.day} ref={zones.register(`day:${d.day}`)} collapsable={false}>
              <TouchableOpacity
                onPress={() => { if (!drag) setSelectedDay(d.day); }}
                activeOpacity={0.7}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Day ${d.index + 1}, ${today ? 'today, ' : ''}${dayLabel(d.day)}, ${count ? `${count} ${count === 1 ? 'stop' : 'stops'}` : 'nothing planned'}`}
              >
                <PopOnTrue active={popDay === d.day}>
                <DialDate
                  index={i}
                  x={wheelX}
                  sel={wheelSel}
                  live={wheelLive}
                  half={wheelW / 2}
                  weekday={weekdayOf(d.day).toUpperCase()}
                  today={today}
                  date={dateOf(d.day)}
                  ticks={count}
                  active={active}
                  target={target}
                />
                </PopOnTrue>
              </TouchableOpacity>
            </View>
          );
        })}
      </Reanimated.ScrollView>
      {/* The marker: fixed in the middle; the dates slide under it. */}
      <View style={styles.dialMarker} pointerEvents="none" />
    </View>
  );

  // Where you sleep tonight (none on the last day: no night left).
  const tonight = stayForNight(stays, current.day);
  const lastDay = days[days.length - 1].day;
  const unbookedStays = stays.filter((st) => !stayNights(st));
  // A quiet line above "Your day": tonight's stay, or (editors) that there's
  // none yet, with Add (the add sheet, at its stay step). None on the last
  // day: no night left.
  const tonightNights = tonight ? stayNights(tonight) : null;
  const tonightRow = tonight ? (
    <TouchableOpacity
      style={styles.tonightRow}
      onPress={() => setStaySheet({ stay: tonight })}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`Tonight at ${tonight.placeName}, night ${current.day - tonightNights.from + 1} of ${tonightNights.to - tonightNights.from}. Opens the stay.`}
    >
      <Ionicons name="moon" size={14} color={COLORS.textMuted} />
      <Text style={styles.tonightText} numberOfLines={1}>
        Tonight at <Text style={styles.tonightName}>{tonight.placeName}</Text>
        {`  ·  night ${current.day - tonightNights.from + 1} of ${tonightNights.to - tonightNights.from}`}
      </Text>
      <Ionicons name="chevron-forward" size={14} color={COLORS.textMuted} />
    </TouchableOpacity>
  ) : (canEdit && current.day !== lastDay ? (
    <TouchableOpacity
      style={styles.tonightRow}
      onPress={() => { setAddAtStay(true); setAddSlot('morning'); }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel="No stay added for tonight. Add one."
    >
      <Ionicons name="moon-outline" size={14} color={COLORS.textMuted} />
      <Text style={styles.tonightText} numberOfLines={1}>No stay added for tonight</Text>
      <Text style={styles.tonightAdd}>Add</Text>
    </TouchableOpacity>
  ) : null);

  const openItem = expandedId ? items.find((i) => i.id === expandedId) || null : null;
  const openPlace = openItem?.tripPlaceId ? placeById.get(openItem.tripPlaceId) : null;

  const sheets = (
    <>
      <ItineraryAddSheet
        visible={!!addSlot}
        title={`Add to Day ${current.index + 1}`}
        subtitle={`${longDayLabel(current.day)}${current.stop ? ` · ${current.stop.name}` : ''}`}
        initialSlot={addSlot || 'morning'}
        places={unplanned}
        multiStop={multiStop}
        onAddPlace={(place, { slot, notes, startTime }) => addPlace(place, { day: current.day, slot, notes, startTime, glowAfter: SHEET_CLOSE_MS })}
        onAddCustom={addCustom}
        onAddFound={(place, opts) => addFoundPlace(place, { day: current.day, ...opts })}
        searchDest={current.stop ? { id: current.stop.id, name: current.stop.name } : null}
        searchNear={current.stop && Number.isFinite(current.stop.latitude) && Number.isFinite(current.stop.longitude)
          ? { lat: current.stop.latitude, lng: current.stop.longitude }
          : null}
        // Stays are steps of the same sheet; they go in by their nights.
        stayFlow={{
          trip,
          sortedDests,
          canEdit,
          onSaved: () => { onTripChanged?.(); load(); },
          stays,
          unbookedStays,
          // Only for a night with no stay yet (the last day has no night).
          askTonight: !tonight && current.day !== lastDay,
          day: current.day,
          destId: current.stop?.id,
        }}
        startAtStay={addAtStay}
        onClose={() => { setAddSlot(null); setAddAtStay(false); }}
      />
      <StaySheet
        visible={!!staySheet}
        trip={trip}
        sortedDests={sortedDests}
        stay={staySheet?.stay || null}
        draft={staySheet?.draft || null}
        canEdit={canEdit}
        onSaved={() => { onTripChanged?.(); load(); }}
        onClose={() => setStaySheet(null)}
      />
      <ItineraryStopSheet
        item={openItem}
        number={openItem ? stopNumber.get(openItem.id) || null : null}
        photo={openItem ? thumbFor(openItem) : null}
        place={openPlace && Number.isFinite(openPlace.latitude) ? {
          latitude: openPlace.latitude,
          longitude: openPlace.longitude,
          placeId: openPlace.placeId,
          name: openPlace.placeName,
        } : null}
        days={days}
        currentDay={openItem ? isoToDay(openItem.scheduledDate) : current.day}
        onSlot={(it, slot) => moveItem(it.id, { day: isoToDay(it.scheduledDate), slot })}
        onTime={(it, time) => setItemTime(it, time)}
        onClearTime={(it) => updateItem(it, { startTime: '', endTime: '' })}
        onSave={(it, changes) => updateItem(it, changes)}
        onMoveDay={(it, day) => { setExpandedId(null); moveItem(it.id, { day, slot: slotOf(it) }); }}
        onRemove={(it) => { setExpandedId(null); removeItem(it); }}
        onClose={() => setExpandedId(null)}
      />
      <ItineraryMapModal
        visible={mapOpen}
        title={dayTitle}
        stops={mapStops}
        extras={extras}
        area={area}
        onPlan={canEdit ? (place, slot) => addPlace(place, { day: current.day, slot }) : undefined}
        onAddFound={canEdit && current.stop ? (r, slot) => addFoundPlace({
          placeId: r.placeId,
          placeName: r.title,
          category: r.category,
          destId: current.stop.id,
          destName: current.stop.name,
        }, { day: current.day, slot }) : undefined}
        onShowStop={(id) => {
          setMapOpen(false);
          // After the map has gone (two modals can't move at once on iOS).
          setTimeout(() => setExpandedId(id), 450);
        }}
        onOpenPlace={(params) => {
          // The map is a modal: close it, show the place, and open the map
          // again (search and card as they were) when coming back.
          setMapOpen(false);
          reopenMap.current = true;
          setTimeout(() => navigation.navigate('PlaceDetail', params), 450);
        }}
        onClose={() => setMapOpen(false)}
        days={mapOpen ? days.map((d) => {
          const s = slotsFor(d.day);
          return { day: d.day, index: d.index, planned: DAY_SLOTS.some((x) => s[x.key].length) };
        }) : undefined}
        currentDay={current.day}
        onDay={setSelectedDay}
      />
    </>
  );

  // The day's sky: now (today, while there), the forecast, or none.
  const sky = current.stop ? skyForDay(weather, current.stop.id, current.day, current.day === todayDay()) : null;

  return wrap(
    <View>
      {/* The day: when and where, the weather, how the day is spread out,
          and what's first. (Design: "Day card — redesign".) */}
      <View style={styles.pass}>
      <LinearGradient
        colors={[PALETTE.slate, PALETTE.slateLight]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.passInner}
      >
        {/* The sky fades in over the usual slate (and in again on a new sky). */}
        {!!sky && (
          <Reanimated.View key={`${sky.phase}-${sky.sky}`} entering={FadeIn.duration(500)} style={styles.passSky} pointerEvents="none">
            <LinearGradient colors={skyColors(sky)} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={styles.passSky} />
            <DaySky sky={sky} />
          </Reanimated.View>
        )}
        {/* Top: day and place, the date; the weather on the right. */}
        <View style={styles.passTop}>
          <View style={styles.flex}>
            <Text style={styles.passKicker} numberOfLines={1}>{passKicker}</Text>
            <Text style={styles.passDate} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{longDayLabel(current.day)}</Text>
          </View>
          {!!sky && (
            <View style={styles.passWeather}>
              <SkyTemp sky={sky} />
              <SkyDetail sky={sky} />
            </View>
          )}
        </View>

        {dayCount > 0 ? (
          <>
            {/* How the day is spread out. */}
            <View style={styles.passSlots}>
              {MAIN_SLOTS.map((sl) => {
                const n = daySlots[sl.key].length;
                const free = !n;
                const Tile = free && canEdit ? TouchableOpacity : View;
                return (
                  <Tile
                    key={sl.key}
                    style={[styles.passSlot, free && styles.passSlotFree]}
                    {...(free && canEdit ? {
                      onPress: () => openAdd(sl.key),
                      activeOpacity: 0.8,
                      accessibilityRole: 'button',
                      accessibilityLabel: `${sl.label} is free. Add a stop.`,
                    } : { accessible: true, accessibilityLabel: `${sl.label}, ${n} ${n === 1 ? 'stop' : 'stops'}` })}
                  >
                    <Text style={styles.passSlotName} numberOfLines={1}>{sl.label.toUpperCase()}</Text>
                    <Text style={[styles.passSlotCount, free && styles.passSlotCountFree]} numberOfLines={1}>
                      {free ? 'Free' : `${n} ${n === 1 ? 'stop' : 'stops'}`}
                    </Text>
                  </Tile>
                );
              })}
            </View>

            {/* What's first: opens it, like tapping it in the plan. */}
            {!!firstStop && (
              <TouchableOpacity
                style={styles.firstUp}
                onPress={() => openStop(firstStop)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`First up${firstWhen ? `, ${firstWhen}` : ''}: ${firstStop.title}`}
              >
                <View style={[styles.firstUpTile, { backgroundColor: firstCat.tint }]}>
                  <Ionicons name={firstCat.icon} size={20} color={firstCat.color} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.firstUpLabel} numberOfLines={1}>
                    FIRST UP{firstWhen ? ` · ${firstWhen.toUpperCase()}` : ''}
                  </Text>
                  <Text style={styles.firstUpTitle} numberOfLines={1}>{firstStop.title}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
            )}
          </>
        ) : (
          <View style={styles.blank}>
            <Text style={styles.blankTitle}>A blank day</Text>
            <Text style={styles.blankText}>
              {canEdit
                ? 'Add a stop to start planning. Morning, afternoon and evening fill in as you go.'
                : 'Nothing planned for this day yet.'}
            </Text>
            {canEdit && (
              <TouchableOpacity
                style={styles.blankButton}
                onPress={() => openAdd('morning')}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <Ionicons name="add" size={20} color={COLORS.accentText} />
                <Text style={styles.blankButtonText}>Add first stop</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Footer: the day in numbers; Google's credit (their terms: next to
            the weather, as is), in the phone's font so it reads apart. */}
        {(dayCount > 0 || !!sky) && (
          <View style={styles.passFoot}>
            {dayCount > 0 && (
              <Text style={styles.passFootText} numberOfLines={1}>
                {`${dayCount} ${dayCount === 1 ? 'stop' : 'stops'} · ${moveMinutes ? `${formatDuration(moveMinutes)} travel` : 'No travel yet'}`}
              </Text>
            )}
            {!!sky && (
              <Text style={styles.weatherCreditText} numberOfLines={1}>Includes weather data from Google</Text>
            )}
          </View>
        )}
      </LinearGradient>
      </View>
      {/* "Your day", tonight's stay just under it, then the parts of the day. */}
      <View style={styles.toolsRow}>
        <Text style={styles.count}>
          Your day
        </Text>
      </View>
      {SHOW_TONIGHT_LINE && tonightRow}

      {DAY_SLOTS.map(renderSlot)}
      {/* At the end, out of the way: how stops are changed and moved. */}
      {canEdit && dayCount > 0 && (
        <Text style={styles.hint}>Tap a stop to edit. Drag ≡ to move it, or onto a date.</Text>
      )}

      {/* Items on days outside the trip */}
      {outside.length > 0 && (
        <View style={[styles.card, styles.outsideCard]}>
          <View style={styles.outsideHead}>
            <Text style={styles.cardTitle}>Outside trip dates</Text>
            {canEdit && (
              clearing ? (
                <ActivityIndicator size="small" color={COLORS.error} />
              ) : (
                <TouchableOpacity onPress={clearOutside} accessibilityRole="button" hitSlop={8}>
                  <Text style={styles.clearText}>Clear these</Text>
                </TouchableOpacity>
              )
            )}
          </View>
          {outside.map((i) => (
            <Text key={i.id} style={styles.outsideItem} numberOfLines={1}>
              {dayLabel(isoToDay(i.scheduledDate))} · {i.title}
            </Text>
          ))}
        </View>
      )}
    </View>,
    { dayStrip, fab: canEdit, sheets, map: true },
  );
}

// The route line's column, left of the cards.
const SPINE_W = 44;

const cardShadow = {
  shadowColor: '#2B3F51',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.07,
  shadowRadius: 10,
  elevation: 3,
};

// Tonight's stay under "Your day" (booked, or "No stay added… Add"). Hidden
// for now, while the look of the page settles: set true to bring it back.
const SHOW_TONIGHT_LINE = false;

// Barely there; keeps the day card's white text crisp over its sky.
const SKY_TEXT_SHADOW = {
  textShadowColor: 'rgba(0,0,0,0.22)',
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 4,
};

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  content: {
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: SIZES.spacing_base,
  },

  // Header
  // Over the plan (its shadow falls on the list).
  header: {
    zIndex: 10,
  },
  // Like the trip screen's back button on Budget and Checklist.
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(43, 63, 81, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  dayStrip: {
    // Must match DAY_PILL_STEP, or dates drift away from the marker as the
    // dial turns (snapping and centring count in steps).
    gap: DAY_PILL_STEP - DAY_PILL_W,
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: 8, // room for the "Today" tag on top of today's date
  },
  // A date: a soft tile (colours from the dial, see useDialStyles).
  dialDate: {
    width: DAY_PILL_W,
    alignItems: 'center',
    paddingTop: 7,
    paddingBottom: 6,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  // A stop dragged over a date (its colours: useDialStyles).
  dialDateTarget: {
    borderWidth: 2,
  },
  todayTag: {
    position: 'absolute',
    top: -8,
    alignSelf: 'center',
    paddingHorizontal: 6,
    height: 15,
    justifyContent: 'center',
    borderRadius: 7.5,
    backgroundColor: COLORS.accent,
    borderWidth: 1.5,
    borderColor: COLORS.white,
    zIndex: 1,
  },
  todayTagText: {
    fontSize: 8,
    fontFamily: 'Poppins_700Bold',
    letterSpacing: 0.5,
    color: COLORS.white,
    includeFontPadding: false,
  },
  dialWeek: {
    fontSize: 11,
    fontFamily: 'Poppins_600SemiBold',
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  dialNum: {
    marginTop: 1,
    fontSize: 22,
    lineHeight: 28,
    fontFamily: 'Poppins_700Bold',
    includeFontPadding: false,
  },
  dialTicks: {
    flexDirection: 'row',
    gap: 3,
    height: 6,
    marginTop: 2,
  },
  dialTick: {
    width: 3,
    height: 6,
    borderRadius: 1.5,
    backgroundColor: '#9AA8B4',
  },
  dialTickOn: {
    backgroundColor: COLORS.accent,
  },
  // The small ▲ under the middle of the dial.
  dialMarker: {
    alignSelf: 'center',
    marginTop: 5,
    width: 0,
    height: 0,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderBottomWidth: 8,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: COLORS.accent,
  },

  // The day card: the one block of slate on the page.
  // Shadow outside, sky clipped inside (iOS drops a shadow on a clipped view).
  pass: {
    borderRadius: 24,
    backgroundColor: PALETTE.slate,
    shadowColor: PALETTE.slateDark,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 6,
  },
  passInner: {
    borderRadius: 24,
    overflow: 'hidden',
    paddingTop: SIZES.spacing_base,
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: SIZES.spacing_md,
  },
  passSky: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  passTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SIZES.spacing_md,
  },
  passWeather: {
    alignItems: 'flex-end',
    gap: 2,
    maxWidth: '50%',
  },
  passKicker: {
    marginTop: 4,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    letterSpacing: 1.2,
    color: '#FBC6B2',
    includeFontPadding: false,
    ...SKY_TEXT_SHADOW,
  },
  passDate: {
    marginTop: 2,
    fontSize: 22,
    lineHeight: 28,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
    ...SKY_TEXT_SHADOW,
  },
  // Morning / Afternoon / Evening: soft tiles; a free one is just dashed.
  passSlots: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_base,
  },
  passSlot: {
    flex: 1,
    minHeight: 54,
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'transparent',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  passSlotFree: {
    backgroundColor: 'transparent',
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.4)',
  },
  passSlotName: {
    fontSize: 11,
    fontFamily: 'Poppins_600SemiBold',
    letterSpacing: 0.8,
    color: 'rgba(255,255,255,0.78)',
    includeFontPadding: false,
    ...SKY_TEXT_SHADOW,
  },
  passSlotCount: {
    marginTop: 2,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    ...SKY_TEXT_SHADOW,
  },
  passSlotCountFree: {
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.85)',
  },
  // "First up": a white card on the sky, like a stop in the plan.
  firstUp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_md,
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: SIZES.spacing_md,
    borderRadius: 16,
    backgroundColor: COLORS.surface,
  },
  firstUpTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  firstUpLabel: {
    fontSize: 11,
    fontFamily: 'Poppins_600SemiBold',
    letterSpacing: 0.8,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  firstUpTitle: {
    marginTop: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  // Nothing planned: say so, and one way in.
  blank: {
    marginTop: SIZES.spacing_base,
  },
  blankTitle: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
    ...SKY_TEXT_SHADOW,
  },
  blankText: {
    marginTop: 4,
    fontSize: SIZES.md,
    lineHeight: 20,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.88)',
    includeFontPadding: false,
    ...SKY_TEXT_SHADOW,
  },
  blankButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 48,
    marginTop: SIZES.spacing_base,
    borderRadius: 16,
    backgroundColor: COLORS.surface,
  },
  blankButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  passFoot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: SIZES.spacing_md,
    rowGap: 2,
    marginTop: SIZES.spacing_md,
  },
  passFootText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.88)',
    includeFontPadding: false,
    ...SKY_TEXT_SHADOW,
  },
  // Google's credit: the phone's own font, small and light, so it reads apart.
  weatherCreditText: {
    marginLeft: 'auto',
    fontSize: 11,
    fontWeight: '400',
    fontStyle: 'italic',
    color: 'rgba(255,255,255,0.65)',
    letterSpacing: 0.2,
    ...SKY_TEXT_SHADOW,
  },
  // More room above "Your day" than below it: it belongs to the plan under it.
  toolsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_lg,
    minHeight: 32,
  },
  // The section's name: the same heading as the other tabs' sections
  // (Checklist's sectionTitle); the parts of the day are small labels under it.
  count: {
    flexShrink: 1,
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  hint: {
    marginTop: SIZES.spacing_md,
    textAlign: 'center',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },

  // A part of the day
  // Open on the page (no panel); outlined only as a drop target.
  // Parts of the day touch (no margin), so the line through them is unbroken;
  // the room between them is padding.
  slot: {
    marginHorizontal: -SIZES.spacing_sm,
    padding: SIZES.spacing_sm,
    paddingTop: SIZES.spacing_lg,
    borderRadius: SIZES.radius_xl,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  // Right under "Your day" (its padding is the gap).
  slotFirst: {
    paddingTop: SIZES.spacing_sm,
  },
  // Same x as the stops' spine (see spineLine), inside the slot's 2px border.
  slotSpine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: SIZES.spacing_sm + SPINE_W / 2 - 1 - 4,
    width: 2,
    backgroundColor: PALETTE.slatePale,
  },
  // The part of the day's icon sits on the line.
  slotHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingLeft: SPINE_W / 2 - 4 - 15,
    marginBottom: SIZES.spacing_md,
  },
  slotIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  slotTitle: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_700Bold',
    letterSpacing: 1.2,
    color: COLORS.primary,
    includeFontPadding: false,
  },
  slotCount: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
  },
  slotButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
  },
  pollLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    minHeight: 44,
    marginLeft: SPINE_W,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: 14,
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  pollLineAfter: {
    marginTop: SIZES.spacing_sm,
  },
  pollLineText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  pollLineLabel: {
    fontFamily: 'Poppins_500Medium',
    color: COLORS.accentText,
  },
  slotNothing: {
    marginLeft: SPINE_W,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  addSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 52,
    marginLeft: SPINE_W, // right of the day's line
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: isDark ? '#3A4A58' : '#C5D0DA',
    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.55)',
  },
  addSlotAfter: {
    marginTop: SIZES.spacing_sm,
  },
  addSlotHover: {
    borderColor: COLORS.accent,
    backgroundColor: isDark ? '#3A2119' : '#FDF4F1',
  },
  addSlotText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primaryLight,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  addSlotTextHover: {
    color: COLORS.accentText,
  },

  // A stop
  stopRow: {
    flexDirection: 'row',
  },
  spine: {
    width: SPINE_W,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spineLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: SPINE_W / 2 - 1 - 4,
    width: 2,
    backgroundColor: PALETTE.slatePale,
  },
  spineLineFirst: {
    top: '50%',
  },
  spineLineLast: {
    bottom: '50%',
  },
  spineDot: {
    width: 28,
    height: 28,
    marginRight: 8,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: PALETTE.slatePale,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
  },
  spineDotStart: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  spineNoStart: {
    color: COLORS.white,
  },
  spineNo: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primaryLight,
    includeFontPadding: false,
  },
  spinePlain: {
    width: 12,
    height: 12,
    marginRight: 8,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: PALETTE.slateLight,
    backgroundColor: COLORS.backgroundWarm,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 76,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
    ...cardShadow,
  },
  itemMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_md,
    paddingLeft: SIZES.spacing_md,
  },
  tile: {
    width: 44,
    height: 44,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemText: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: SIZES.base,
    lineHeight: 21,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginTop: 4,
  },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: SIZES.radius_full,
    backgroundColor: PALETTE.orangeTint,
  },
  timePillText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  itemMeta: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
  },
  itemNote: {
    marginTop: 3,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  handle: {
    width: 52,
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemDragging: {
    opacity: 0.3,
  },
  itemSaving: {
    opacity: 0.6,
  },
  // Tonight's stay: a quiet line above "Your day"
  tonightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 32,
    marginTop: 2,
  },
  tonightText: {
    flexShrink: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  tonightName: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
  },
  tonightAdd: {
    marginLeft: 'auto',
    paddingLeft: SIZES.spacing_md,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  // Where a dragged stop will land
  // The drop line: no height of its own; the bar sits in the space around it.
  dropLine: {
    height: 0,
    marginLeft: SPINE_W,
    zIndex: 5,
  },
  // Starts on the day's route line (left of the cards), so its dot shows
  // beside the lifted card, which covers the rest.
  dropLineBar: {
    position: 'absolute',
    left: -26,
    right: 0,
    height: 3,
    borderRadius: 2,
    backgroundColor: COLORS.accent,
  },
  dropLineStart: {
    top: -7,
  },
  dropLineEnd: {
    top: 4,
  },
  dropLineDot: {
    position: 'absolute',
    left: -5,
    top: -4,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2.5,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.surface,
  },
  // Between stops
  gapSpace: {
    height: SIZES.spacing_md,
  },
  gapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingLeft: SPINE_W - 12,
    height: 38,
  },
  gapLine: {
    position: 'absolute',
    left: SPINE_W / 2 - 1 - 4,
    top: 0,
    bottom: 0,
    width: 2,
    borderRadius: 1,
    backgroundColor: isDark ? '#3A4A58' : '#CFDAE5',
  },
  gapChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginLeft: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.surface,
    flexShrink: 1,
  },
  gapText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },

  // Cards / states
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_xl,
    padding: SIZES.spacing_base,
    marginBottom: SIZES.spacing_md,
    ...cardShadow,
  },
  center: {
    alignItems: 'center',
    paddingVertical: SIZES.spacing_xl,
    gap: SIZES.spacing_sm,
  },
  bigIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stateTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  stateText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  solidButton: {
    marginTop: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_xl,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accentDeep,
  },
  solidButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  cardTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  outsideCard: {
    marginTop: SIZES.spacing_base,
  },
  outsideHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_sm,
  },
  clearText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.error,
    includeFontPadding: false,
  },
  outsideItem: {
    marginTop: SIZES.spacing_xs,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },

  // Drag overlay
  // Lifts where the card is and moves with the finger (a touch bigger).
  ghost: {
    position: 'absolute',
    top: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_md,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    shadowColor: '#2B3F51',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.28,
    shadowRadius: 18,
    elevation: 16,
  },
  ghostTile: {
    width: 44,
    height: 44,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  ghostTitle: {
    flex: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  binRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  binHit: {
    width: BIN_HEIGHT,
    height: BIN_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bin: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: isDark ? '#6A3424' : '#F0BDB7',
    shadowColor: '#2B3F51',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 8,
  },
  binOn: {
    backgroundColor: COLORS.error,
    borderColor: COLORS.error,
    transform: [{ scale: 1.15 }],
  },
  // A removed stop's place, with Undo (like the checklist's).
  removedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 52,
    marginLeft: SPINE_W, // lines up with the cards, right of the day's line
    marginVertical: 4,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.border,
  },
  removedText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  undoButton: {
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 6,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.primaryFill,
  },
  undoText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
}));
