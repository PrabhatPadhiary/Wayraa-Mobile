import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, {
  LinearTransition,
  Easing as REasing,
  FadeIn,
  ZoomIn,
  useSharedValue,
  useAnimatedProps,
  withTiming,
  withDelay,
  withSpring,
  useAnimatedStyle,
  interpolateColor,
  useReducedMotion,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { PopOnTrue, ArrivalGlow, useLiveArrivals } from './Motion';
import { useCountUp, INTRO_MS } from './BudgetMotion';
import ChecklistItemSheet, { Avatar } from './ChecklistItemSheet';
import ChecklistAddSheet from './ChecklistAddSheet';
import { editorsOf, tripSuggestions } from '../utils/checklistSmart';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import {
  getChecklist,
  createChecklistItem,
  toggleChecklistItem,
  updateChecklistItem,
  deleteChecklistItem,
  AuthRequiredError,
  peekChecklist,
  getStoredUser,
} from '../services';
import { setCache, CacheKeys } from '../services/cache';
import { formatDay } from '../utils/tripDates';
import { isoToDay, todayDay } from './DateRangeCalendar';
import { showAlert } from './AppDialog';
import { ChecklistSkeleton } from './skeletons';
import { useOnReconnect } from '../hooks/useNetwork';

// A row gliding to its new place (ticked into "Done", or back).
const ROW_GLIDE = LinearTransition.duration(300).easing(REasing.bezier(0.2, 0.8, 0.2, 1));
const EASE_OUT = REasing.bezier(0.23, 1, 0.32, 1);
const EASE_OUT_SLOW = REasing.bezier(0.16, 1, 0.3, 1);
const GREEN = '#327956';
// How long a deleted row offers "Undo" before it's really deleted.
const UNDO_MS = 4500;
// "Done" shows this many, then "Show N more".
const DONE_PREVIEW = 5;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Backend categories. Their colours are for the category cards and pickers
 * only; the list itself stays one calm slate (green is kept for "done").
 * `tint` is the pale wash (chips, badges); `card` the richer category card.
 */
export const CHECKLIST_CATEGORIES = [
  { key: 'packing', label: 'Packing', icon: 'briefcase', color: '#0B7A99', tint: '#E1F2F7', card: '#CDE6EF' },
  { key: 'bookings', label: 'Bookings', icon: 'calendar', color: '#6A55C9', tint: '#EEEBFA', card: '#DCD6F5' },
  { key: 'documents', label: 'Documents', icon: 'document-text', color: '#2D6DB3', tint: '#E5EEF8', card: '#D2E1F3' },
  { key: 'money', label: 'Money', icon: 'cash', color: '#B7790B', tint: '#FBF1DD', card: '#F3E3C1' },
  { key: 'safety', label: 'Safety', icon: 'medkit', color: '#D33F2F', tint: '#FBEAE8', card: '#F6D3CF' },
  { key: 'other', label: 'Other', icon: 'ellipsis-horizontal', color: '#6B7980', tint: '#EFF1F2', card: '#DCE1E4' },
];
const CATEGORY_BY_KEY = Object.fromEntries(CHECKLIST_CATEGORIES.map((c) => [c.key, c]));
/** Dark mode: each category as a deep card in its own colour, with a brighter accent. */
const NIGHT = {
  packing: { color: '#4FB8D6', tint: '#132A33', card: '#14313B' },
  bookings: { color: '#A595F0', tint: '#221F3D', card: '#28244A' },
  documents: { color: '#73A6E3', tint: '#152436', card: '#18293F' },
  money: { color: '#E3AE4A', tint: '#2D2414', card: '#352A15' },
  safety: { color: '#EE7A6D', tint: '#311B1A', card: '#3A1F1D' },
  other: { color: '#A3B0B7', tint: '#1F2830', card: '#242E35' },
};
const LIGHT_CATEGORIES = CHECKLIST_CATEGORIES;
const LIGHT_CATEGORY_BY_KEY = CATEGORY_BY_KEY;
export const CHECKLIST_CATEGORIES_DARK = CHECKLIST_CATEGORIES.map((c) => ({ ...c, ...NIGHT[c.key] }));
const CATEGORY_BY_KEY_DARK = Object.fromEntries(CHECKLIST_CATEGORIES_DARK.map((c) => [c.key, c]));
const categoryOf = (item) => (CATEGORY_BY_KEY[item.category] ? item.category : 'other');


const firstName = (name) => (name || '').trim().split(/\s+/)[0] || '';

function errorMessage(e) {
  if (e instanceof AuthRequiredError) return 'Sign in to edit this trip.';
  return e?.message || 'Something went wrong. Please try again.';
}

/**
 * When it's due, the short way: "Today", "Tomorrow", "Friday" (this week),
 * "12 Dec". Late ones say so.
 */
function dueInfo(iso) {
  const day = isoToDay(iso);
  if (day == null) return null;
  const today = todayDay();
  const date = new Date(iso);
  if (day < today) return { text: `Late · ${formatDay(date, false)}`, overdue: true };
  if (day === today) return { text: 'Today', soon: true };
  if (day === today + 1) return { text: 'Tomorrow', soon: true };
  if (day - today < 7) return { text: WEEKDAYS[date.getUTCDay()] };
  return { text: formatDay(date, false) };
}

/** Sooner first; no date last; then the order they were added. */
function byDue(a, b) {
  const da = isoToDay(a.dueDate);
  const db = isoToDay(b.dueDate);
  if (da !== db) {
    if (da == null) return 1;
    if (db == null) return -1;
    return da - db;
  }
  return (a.order ?? 0) - (b.order ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt));
}

/** Most recently ticked first. */
function byCompleted(a, b) {
  return String(b.completedAt || '').localeCompare(String(a.completedAt || ''));
}

const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);
// The main ring's colour as it fills: red, orange, yellow, then green.
const PROGRESS_STOPS = [0, 0.34, 0.67, 1];
const PROGRESS_COLORS = ['#D33F2F', '#E8731C', '#E0A800', GREEN];

/**
 * Progress as a ring in `color`; a green tick once it's all done. Fills on
 * opening (`fromZero`, after `delay`), then glides with each tick.
 */
function ProgressRing({ ratio, color, byProgress = false, done, size = 26, stroke = 3, fromZero, delay = 0, popIn = false, children }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const reduced = useReducedMotion();
  const p = useSharedValue(fromZero && !reduced ? 0 : ratio);
  const opened = useRef(false);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  useEffect(() => {
    const opening = !opened.current && fromZero;
    opened.current = true;
    if (reduced) {
      p.value = ratio;
      return;
    }
    p.value = withDelay(opening ? delay : 0, withTiming(ratio, {
      duration: opening ? INTRO_MS - 200 : 500,
      easing: opening ? EASE_OUT_SLOW : EASE_OUT,
    }));
  }, [ratio, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  const arc = useAnimatedProps(() => {
    const v = Math.max(0, Math.min(1, p.value));
    return {
      strokeDashoffset: c * (1 - v),
      // Shifts colour as it fills (with the motion, not in steps).
      stroke: byProgress ? interpolateColor(v, PROGRESS_STOPS, PROGRESS_COLORS) : color,
    };
  });
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (done) {
    return (
      <Reanimated.View
        entering={popIn && !reduced ? ZoomIn.springify().damping(24).stiffness(240) : undefined}
        style={[styles.ringDone, box]}
      >
        <Ionicons name="checkmark" size={Math.round(size * 0.55)} color={COLORS.white} />
      </Reanimated.View>
    );
  }
  return (
    <View style={box}>
      <Svg width={size} height={size} style={styles.ringSvg}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(43,63,81,0.1)" strokeWidth={stroke} fill="none" />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={byProgress ? PROGRESS_COLORS[0] : color}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${c} ${c}`}
          animatedProps={arc}
        />
      </Svg>
      {children ? <View style={styles.ringCentre}>{children}</View> : null}
    </View>
  );
}

const CAT_W = 136;
const CAT_H = 112;

/**
 * A category card: one solid colour with a soft shadow in that colour, so it
 * sits a little off the page. Press: it shrinks slightly and springs back.
 * The chosen one gets a ring in its colour.
 */
function CategoryCard({ category: c, active, faded, onPress, accessibilityLabel, children }) {
  const styles = useStyles();
  const scale = useSharedValue(1);
  const press = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => { scale.value = withTiming(0.96, { duration: 110, easing: EASE_OUT }); }}
      onPressOut={() => { scale.value = withSpring(1, { damping: 14, stiffness: 260 }); }}
      // A swipe through the row shouldn't press every card it starts on.
      unstable_pressDelay={60}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={accessibilityLabel}
    >
      <Reanimated.View
        style={[
          styles.catCard,
          { backgroundColor: c.card, shadowColor: c.color },
          active && { borderColor: c.color },
          faded && styles.catCardFaded,
          press,
        ]}
      >
        {children}
      </Reanimated.View>
    </Pressable>
  );
}

/**
 * Checklist tab of the trip screen:
 *  - a ring with how much is done,
 *  - All / Mine / Done,
 *  - category cards (tap one to see only that category),
 *  - "To do" (soonest due first) and "Done" in one list.
 * Tap a row's circle to tick it; tap the row to edit it. New items come from
 * the trip screen's + button (`openAddSheet`). Renders on the trip sheet's
 * grey canvas (it is not itself scrollable).
 *
 * @param {string} tripId
 * @param {boolean} canEdit  owners and editors; viewers only see the list
 * @param {object[]} members  the trip's travellers (for "who's sorting it")
 * @param {string} tripStartDate, tripEndDate  ISO (due dates in the trip's terms)
 * @param {string} tripPlace  the trip's main place (suggestions: "for Delhi in December")
 * @param {boolean} playIntro  rings fill and the count climbs (once per visit)
 * @param {object|boolean} openAddSheet  the + was tapped: open "New item"
 */
export default function ChecklistTab({
  tripId, canEdit, liveKey = 0, members: tripMembers, tripStartDate, tripEndDate, tripPlace,
  playIntro = false, onIntroPlayed, openAddSheet = false, onAddSheetOpened,
}) {
  const styles = useStyles();
  const { colors: COLORS, isDark } = useTheme();
  // This theme's category colours (same names, so the code below is unchanged).
  const CHECKLIST_CATEGORIES = isDark ? CHECKLIST_CATEGORIES_DARK : LIGHT_CATEGORIES;
  const CATEGORY_BY_KEY = isDark ? CATEGORY_BY_KEY_DARK : LIGHT_CATEGORY_BY_KEY;
  // The opening motion: fixed for this mount, like Budget's.
  const intro = useRef(playIntro).current;
  useEffect(() => { if (intro) onIntroPlayed?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // As last loaded for this trip, at once (switching tabs is instant); the
  // fresh copy loads behind it.
  const [items, setItems] = useState(() => peekChecklist(tripId) || []);
  const [status, setStatus] = useState(() => (peekChecklist(tripId) ? 'ready' : 'loading')); // loading | ready | error
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(() => new Set()); // item ids mid-request
  const [editing, setEditing] = useState(null); // the item in the edit sheet
  const [quickAdd, setQuickAdd] = useState(false); // the "New item" sheet
  const [myUserId, setMyUserId] = useState(null);
  const [view, setView] = useState('all'); // all | mine | done
  const [categoryFilter, setCategoryFilter] = useState(null);
  const [showAllDone, setShowAllDone] = useState(false);
  // Just ticked / unticked: they keep their old place for a beat, so you see
  // the tick land before the row glides to its new spot. id -> old isCompleted
  const [settling, setSettling] = useState(() => new Map());
  const settleTimers = useRef({});
  // Deleted, but "Undo" is still offered: id -> timer. The server delete
  // runs when the timer ends (or when the tab closes).
  const [removing, setRemoving] = useState(() => new Set());
  const removeTimers = useRef({});
  // Rows a friend just added (live): they glow once.
  const fresh = useLiveArrivals(items, liveKey);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const members = useMemo(
    () => (tripMembers || []).filter((m) => m.userId).map((m) => ({ userId: m.userId, name: m.name, photoUrl: m.photoUrl })),
    [tripMembers],
  );
  const isGroup = members.length > 1;
  // Who can be given things to sort (owners and editors).
  const people = useMemo(() => editorsOf(tripMembers), [tripMembers]);
  // My own tick on an item several people share (null: one shared tick).
  const myShare = (i) => (myUserId ? i.assignees?.find((a) => a.userId === myUserId) || null : null);

  // What you see is what the next visit starts from (your own edits too),
  // without rows waiting to be deleted.
  useEffect(() => {
    if (status === 'ready') setCache(CacheKeys.checklist(tripId), items.filter((i) => !removing.has(i.id)));
  }, [status, items, removing, tripId]);

  const load = useCallback(async () => {
    try {
      const data = await getChecklist(tripId);
      setItems(data);
      setStatus('ready');
    } catch (e) {
      // Offline or the server didn't answer: keep showing the saved copy if
      // there is one; only show the error when there's nothing to show.
      setStatus(peekChecklist(tripId) ? 'ready' : 'error');
    }
  }, [tripId]);
  // Back online: reload what may have failed.
  useOnReconnect(load);

  useEffect(() => {
    if (!peekChecklist(tripId)) setStatus('loading');
    load();
    getStoredUser().then((u) => setMyUserId(u?.id || null)).catch(() => {});
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  // A friend changed the trip (live update): reload quietly.
  useEffect(() => {
    if (liveKey) load();
  }, [liveKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The trip screen's +: a new item, in the category you're looking at.
  useEffect(() => {
    if (!openAddSheet) return;
    onAddSheetOpened?.();
    if (canEdit) setQuickAdd(true);
  }, [openAddSheet]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the tab: deletes still waiting on "Undo" go through now.
  useEffect(() => () => {
    Object.values(settleTimers.current).forEach(clearTimeout);
    const waiting = Object.keys(removeTimers.current);
    if (waiting.length === 0) return;
    waiting.forEach((id) => {
      clearTimeout(removeTimers.current[id]);
      deleteChecklistItem(tripId, id).catch(() => {});
    });
    setCache(CacheKeys.checklist(tripId), itemsRef.current.filter((i) => !waiting.includes(i.id)));
  }, [tripId]);

  const markPending = (id, on) => setPending((prev) => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const markRemoving = (id, on) => setRemoving((prev) => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  // Straight from a starter chip (the empty list).
  const addQuick = async (s) => {
    if (adding) return;
    setAdding(true);
    try {
      const created = await createChecklistItem(tripId, { title: s.title, category: s.category, order: items.length });
      setItems((prev) => [...prev, created]);
      Haptics.selectionAsync().catch(() => {});
    } catch (e) {
      showAlert('Could not add item', errorMessage(e));
    } finally {
      setAdding(false);
    }
  };

  // Optimistic: flip immediately, then take the server's version.
  const toggle = async (item) => {
    if (!canEdit || pending.has(item.id) || removing.has(item.id)) return;
    // Shared by several people: you tick your own.
    const share = myShare(item);
    if (share) {
      toggleMine(item, share);
      return;
    }
    const ticking = !item.isCompleted;
    // Tick: a light tap; the last open one in its category: a success buzz.
    const group = items.filter((i) => !removing.has(i.id) && categoryOf(i) === categoryOf(item));
    const finishesGroup = ticking && group.every((i) => i.id === item.id || i.isCompleted);
    if (finishesGroup) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    else if (ticking) Haptics.selectionAsync().catch(() => {});
    setSettling((prev) => new Map(prev).set(item.id, item.isCompleted));
    clearTimeout(settleTimers.current[item.id]);
    settleTimers.current[item.id] = setTimeout(() => {
      setSettling((prev) => {
        const next = new Map(prev);
        next.delete(item.id);
        return next;
      });
    }, 450);
    const flipped = {
      isCompleted: ticking,
      completedAt: ticking ? new Date().toISOString() : null,
    };
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...flipped } : i)));
    markPending(item.id, true);
    try {
      const updated = await toggleChecklistItem(tripId, item.id);
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...updated } : i)));
    } catch (e) {
      setItems((prev) => prev.map((i) => (i.id === item.id
        ? { ...i, isCompleted: item.isCompleted, completedAt: item.completedAt } : i)));
      showAlert('Could not update item', errorMessage(e));
    } finally {
      markPending(item.id, false);
    }
  };

  // Your own tick on an item several people share: the row stays in "To do"
  // until everyone's done; its count moves now.
  const toggleMine = async (item, share) => {
    const ticking = !share.done;
    if (ticking) Haptics.selectionAsync().catch(() => {});
    const assignees = item.assignees.map((a) => (a.userId === share.userId ? { ...a, done: ticking } : a));
    const doneCount = assignees.filter((a) => a.done).length;
    const finished = assignees.length > 0 && doneCount === assignees.length;
    if (finished) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setSettling((prev) => new Map(prev).set(item.id, item.isCompleted));
    clearTimeout(settleTimers.current[item.id]);
    settleTimers.current[item.id] = setTimeout(() => {
      setSettling((prev) => {
        const next = new Map(prev);
        next.delete(item.id);
        return next;
      });
    }, 450);
    setItems((prev) => prev.map((i) => (i.id === item.id ? {
      ...i, assignees, doneCount, isCompleted: finished, completedAt: finished ? new Date().toISOString() : null,
    } : i)));
    markPending(item.id, true);
    try {
      const updated = await toggleChecklistItem(tripId, item.id);
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...updated } : i)));
    } catch (e) {
      setItems((prev) => prev.map((i) => (i.id === item.id ? item : i)));
      showAlert('Could not update item', errorMessage(e));
    } finally {
      markPending(item.id, false);
    }
  };

  // The "New item" sheet's add: in the list at once (it stays open for the next).
  const addFromSheet = async (fields) => {
    const created = await createChecklistItem(tripId, { ...fields, order: itemsRef.current.length });
    setItems((prev) => [...prev, created]);
    return created;
  };

  // "View" on its already-on-the-list warning: that item, once the sheet has gone.
  const viewFromSheet = (item) => {
    setQuickAdd(false);
    setTimeout(() => setEditing(item), 280);
  };

  // The sheet's Add / Save: the server's copy goes in the list.
  const saveSheet = async (fields) => {
    const item = editing;
    if (!item.id) {
      const created = await createChecklistItem(tripId, { ...fields, order: items.length });
      setItems((prev) => [...prev, created]);
      Haptics.selectionAsync().catch(() => {});
    } else {
      const updated = await updateChecklistItem(tripId, item.id, fields);
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...updated } : i)));
    }
    // The sheet shows "✓ Saved" and closes itself.
  };

  // Delete with a few seconds to undo, instead of asking first.
  const removeItem = (item) => {
    setEditing(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    markRemoving(item.id, true);
    clearTimeout(removeTimers.current[item.id]);
    removeTimers.current[item.id] = setTimeout(async () => {
      delete removeTimers.current[item.id];
      try {
        await deleteChecklistItem(tripId, item.id);
        setItems((prev) => prev.filter((i) => i.id !== item.id));
      } catch (e) {
        showAlert('Could not delete item', errorMessage(e));
      } finally {
        markRemoving(item.id, false);
      }
    }, UNDO_MS);
  };

  const undoRemove = (id) => {
    clearTimeout(removeTimers.current[id]);
    delete removeTimers.current[id];
    markRemoving(id, false);
    Haptics.selectionAsync().catch(() => {});
  };

  const live = items.filter((i) => !removing.has(i.id));
  const total = live.length;
  const done = live.filter((i) => i.isCompleted).length;
  const allDone = total > 0 && done === total;
  const shownDone = Math.round(useCountUp(done, { fromZero: intro, duration: intro ? INTRO_MS : 450, delay: intro ? 150 : 0, slowEnd: intro }));

  // All done because of a tick here (not opening the tab that way): a buzz
  // for the whole list, and the ring turns into a tick that pops in.
  const wasAllDone = useRef(null);
  const justFinished = wasAllDone.current === false && allDone;
  useEffect(() => {
    if (status !== 'ready') return;
    if (wasAllDone.current === false && allDone) {
      setTimeout(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}), 220);
    }
    wasAllDone.current = allDone;
  }, [allDone, status]);

  // A filter that no longer has anything (its last item deleted): drop it.
  useEffect(() => {
    if (categoryFilter && !items.some((i) => categoryOf(i) === categoryFilter)) setCategoryFilter(null);
  }, [items, categoryFilter]);

  // Starters on the empty list: for the trip's place and month.
  const suggestions = tripSuggestions({ place: tripPlace, startDate: tripStartDate, items: live }).items;

  const sheet = (
    <>
      <ChecklistAddSheet
        visible={quickAdd}
        tripId={tripId}
        items={live}
        people={people}
        myUserId={myUserId}
        place={tripPlace}
        tripStartDate={tripStartDate}
        tripEndDate={tripEndDate}
        categories={CHECKLIST_CATEGORIES}
        initialCategory={categoryFilter || 'packing'}
        onAdd={addFromSheet}
        onViewItem={viewFromSheet}
        onClose={() => setQuickAdd(false)}
      />
      <ChecklistItemSheet
        item={editing}
        categories={CHECKLIST_CATEGORIES}
        people={people}
        myUserId={myUserId}
        items={live}
        tripStartDate={tripStartDate}
        tripEndDate={tripEndDate}
        onSave={saveSheet}
        onDelete={() => editing?.id && removeItem(editing)}
        onClose={() => setEditing(null)}
      />
    </>
  );

  // Loading: placeholders shaped like the tab, so nothing jumps when it arrives.
  if (status === 'loading') return <ChecklistSkeleton />;

  if (status === 'error') {
    return (
      <View style={[styles.card, styles.center]}>
        <Ionicons name="cloud-offline-outline" size={32} color={COLORS.textMuted} />
        <Text style={styles.stateTitle}>Couldn't load the checklist</Text>
        <TouchableOpacity
          style={styles.retryButton}
          onPress={() => { setStatus('loading'); load(); }}
          activeOpacity={0.9}
        >
          <Text style={styles.retryText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Empty: what it's for, and a few starters ──
  if (total === 0 && removing.size === 0) {
    return (
      <View>
        <View style={styles.emptyHero}>
          <View style={styles.emptyIcon}>
            <Ionicons name="checkbox-outline" size={28} color={COLORS.primary} />
          </View>
          <Text style={styles.emptyTitle}>Nothing on the list yet</Text>
          <Text style={styles.emptyText}>
            {canEdit
              ? 'Keep track of what to pack, book and sort before you go.'
              : 'Nothing has been added to this checklist.'}
          </Text>
          {canEdit && (
            <TouchableOpacity
              style={styles.addButton}
              onPress={() => setQuickAdd(true)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Add an item"
            >
              <Ionicons name="add" size={22} color="#FFFFFF" />
              <Text style={styles.addButtonText}>Add an item</Text>
            </TouchableOpacity>
          )}
          {canEdit && !!suggestions.length && (
            <Text style={styles.startersLabel}>Or start with these</Text>
          )}
          {canEdit && (
            <View style={styles.starters}>
              {suggestions.map((s) => {
                const c = CATEGORY_BY_KEY[s.category];
                return (
                  <TouchableOpacity
                    key={s.title}
                    style={[styles.starter, { backgroundColor: c.tint }]}
                    onPress={() => addQuick(s)}
                    disabled={adding}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${s.title}`}
                  >
                    <Ionicons name="add-circle" size={15} color={c.color} />
                    <Text style={[styles.starterText, { color: c.color }]}>{s.title}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
        {sheet}
      </View>
    );
  }

  // ── What the list shows ──
  const mine = (i) => !!myUserId && (i.assignedToUserId === myUserId || !!myShare(i));
  const inView = (i) => (view !== 'mine' || mine(i)) && (!categoryFilter || categoryOf(i) === categoryFilter);
  // Rows sit by where they were a beat ago while a tick settles.
  const looksDone = (i) => (settling.has(i.id) ? settling.get(i.id) : i.isCompleted);
  const shown = items.filter(inView);
  const todo = view === 'done' ? [] : shown.filter((i) => !looksDone(i)).sort(byDue);
  const doneRows = shown.filter((i) => looksDone(i)).sort(byCompleted);
  const doneLimit = view === 'done' || showAllDone ? doneRows.length : DONE_PREVIEW;
  const doneShown = doneRows.slice(0, doneLimit);
  const doneHidden = doneRows.length - doneShown.length;
  // Yours and not done by you yet.
  const mineCount = live.filter((i) => mine(i) && !(myShare(i)?.done ?? i.isCompleted)).length;

  const categories = CHECKLIST_CATEGORIES
    .map((c) => {
      const inCat = live.filter((i) => categoryOf(i) === c.key);
      return { ...c, total: inCat.length, done: inCat.filter((i) => i.isCompleted).length };
    })
    .filter((c) => c.total > 0 || c.key === categoryFilter);

  const assigneeLabel = (item) => {
    if (!item.assignedToUserId) return null;
    if (item.assignedToUserId === myUserId) return 'You';
    return firstName(item.assignedToName || members.find((m) => m.userId === item.assignedToUserId)?.name) || null;
  };

  const left = total - done;
  const tabs = [
    { key: 'all', label: 'All' },
    ...(isGroup ? [{ key: 'mine', label: 'Mine', count: mineCount }] : []),
    { key: 'done', label: 'Done', count: done },
  ];

  // One flat list (section titles included), so a ticked row glides from
  // "To do" into "Done" instead of jumping.
  const rows = [];
  if (view !== 'done') {
    rows.push({ type: 'title', key: 'h-todo', text: 'To do', count: todo.filter((i) => !removing.has(i.id)).length });
    if (todo.length === 0) {
      rows.push({
        type: 'note',
        key: 'n-todo',
        text: view === 'mine'
          ? (categoryFilter ? 'Nothing here is yours to sort.' : 'Nothing is assigned to you right now.')
          : 'Nothing left to do here.',
      });
    }
    todo.forEach((i) => rows.push({ type: 'item', key: i.id, item: i }));
  }
  if (doneRows.length > 0 || view === 'done') {
    rows.push({ type: 'title', key: 'h-done', text: 'Done', count: doneRows.filter((i) => !removing.has(i.id)).length, spaced: view !== 'done' });
    if (doneRows.length === 0) rows.push({ type: 'note', key: 'n-done', text: 'Nothing ticked off yet.' });
    doneShown.forEach((i) => rows.push({ type: 'item', key: i.id, item: i }));
    if (doneHidden > 0) rows.push({ type: 'more', key: 'more', count: doneHidden });
  }

  const renderRow = (row) => {
    if (row.type === 'title') {
      return (
        <Reanimated.View key={row.key} layout={ROW_GLIDE} style={[styles.sectionHead, row.spaced && styles.sectionHeadSpaced]}>
          <Text style={styles.sectionTitle}>{row.text}</Text>
          {row.count > 0 && <Text style={styles.sectionCount}>{row.count}</Text>}
        </Reanimated.View>
      );
    }
    if (row.type === 'note') {
      return (
        <Reanimated.View key={row.key} layout={ROW_GLIDE} entering={FadeIn.duration(200)}>
          <Text style={styles.note}>{row.text}</Text>
        </Reanimated.View>
      );
    }
    if (row.type === 'more') {
      return (
        <Reanimated.View key={row.key} layout={ROW_GLIDE}>
          <TouchableOpacity
            style={styles.moreButton}
            onPress={() => setShowAllDone(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.moreText}>Show {row.count} more</Text>
            <Ionicons name="chevron-down" size={15} color={COLORS.textSecondary} />
          </TouchableOpacity>
        </Reanimated.View>
      );
    }

    const { item } = row;
    const c = CATEGORY_BY_KEY[categoryOf(item)];
    if (removing.has(item.id)) {
      return (
        <Reanimated.View
          key={item.id}
          layout={ROW_GLIDE}
          entering={FadeIn.duration(160)}
          style={[styles.itemRow, styles.removedRow]}
          accessibilityLiveRegion="polite"
        >
          <Ionicons name="trash-outline" size={17} color={COLORS.textMuted} />
          <Text style={styles.removedText} numberOfLines={1}>“{item.title}” deleted</Text>
          <TouchableOpacity
            style={styles.undoButton}
            onPress={() => undoRemove(item.id)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Undo deleting ${item.title}`}
          >
            <Text style={styles.undoText}>Undo</Text>
          </TouchableOpacity>
        </Reanimated.View>
      );
    }
    const busy = pending.has(item.id);
    const due = !item.isCompleted ? dueInfo(item.dueDate) : null;
    const who = assigneeLabel(item);
    // Shared by several people: the circle is your own tick, with the count.
    const share = myShare(item);
    const ticked = share ? share.done : item.isCompleted;
    const shared = item.assignees?.length > 0;
    return (
      <Reanimated.View key={item.id} layout={ROW_GLIDE} style={styles.itemRow}>
        <ArrivalGlow active={fresh.has(item.id)} radius={10} />
        <TouchableOpacity
          style={styles.checkHit}
          onPress={() => toggle(item)}
          disabled={!canEdit || busy}
          activeOpacity={0.6}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: ticked, disabled: !canEdit }}
          accessibilityLabel={share ? `${item.title}, your part` : item.title}
        >
          <PopOnTrue
            active={ticked}
            style={[styles.check, ticked && styles.checkDone]}
          >
            {ticked && <Ionicons name="checkmark" size={13} color={COLORS.white} />}
          </PopOnTrue>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.itemMain}
          onPress={canEdit ? () => setEditing(item) : undefined}
          disabled={!canEdit}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={[`Edit ${item.title}`, c.label, due?.text && `due ${due.text}`, who && `${who === 'You' ? 'you are' : `${who} is`} sorting it`].filter(Boolean).join(', ')}
        >
          <View style={styles.itemText}>
            <Text style={[styles.itemTitle, item.isCompleted && styles.itemTitleDone]} numberOfLines={2}>
              {item.title}
            </Text>
            {shared ? (
              <View style={[styles.who, item.isCompleted && styles.dim]}>
                <View style={styles.faces}>
                  {item.assignees.slice(0, 4).map((a, ai) => (
                    <Avatar
                      key={a.userId}
                      name={a.name}
                      photoUrl={a.photoUrl}
                      size={16}
                      style={[ai > 0 && styles.faceOverlap, !a.done && styles.faceWaiting]}
                    />
                  ))}
                </View>
                <Text style={styles.whoText} numberOfLines={1}>
                  {item.assignMode === 'everyone' ? 'Everyone · ' : ''}{item.doneCount ?? 0}/{item.assigneeCount ?? item.assignees.length} done
                </Text>
              </View>
            ) : who ? (
              <View style={[styles.who, item.isCompleted && styles.dim]}>
                <Avatar
                  name={item.assignedToName}
                  photoUrl={item.assignedToPhotoUrl || members.find((m) => m.userId === item.assignedToUserId)?.photoUrl}
                  size={16}
                />
                <Text style={styles.whoText} numberOfLines={1}>{who}</Text>
              </View>
            ) : null}
          </View>
          {busy ? (
            <ActivityIndicator size="small" color={COLORS.textMuted} />
          ) : due ? (
            <View style={styles.dueWrap}>
              {!!item.reminderAt && <Ionicons name="notifications-outline" size={12} color={COLORS.textMuted} />}
              <Text style={[styles.due, due.soon && styles.dueSoon, due.overdue && styles.dueLate]} numberOfLines={1}>
                {due.text}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </Reanimated.View>
    );
  };

  return (
    <View>
      {/* Ring + how much is done */}
      <View style={styles.hero}>
        <ProgressRing
          ratio={total ? done / total : 0}
          byProgress
          done={allDone}
          size={64}
          stroke={6}
          fromZero={intro}
          delay={150}
          popIn={justFinished}
        >
          <Text style={styles.ringPercent}>{total ? Math.round((shownDone / total) * 100) : 0}%</Text>
        </ProgressRing>
        <View style={styles.heroText}>
          <Text style={styles.heroTitle} accessibilityLabel={`${done} of ${total} complete`}>
            {allDone ? 'All set' : `${shownDone}/${total} complete`}
          </Text>
          <Text style={styles.heroSub} numberOfLines={2}>
            {allDone
              ? "Everything's sorted. Enjoy the trip."
              : `${left} ${left === 1 ? 'thing' : 'things'} left to sort before you go`}
          </Text>
        </View>
      </View>

      {/* All · Mine · Done */}
      <View style={styles.tabs} accessibilityRole="tablist">
        {tabs.map((t) => {
          const active = view === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              style={styles.tab}
              onPress={() => { setView(t.key); Haptics.selectionAsync().catch(() => {}); }}
              activeOpacity={0.7}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {t.label}
                {t.count ? <Text style={styles.tabCount}>{`  ${t.count}`}</Text> : null}
              </Text>
              {active && <Reanimated.View entering={FadeIn.duration(150)} style={styles.tabLine} />}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Categories: tap one to see only it */}
      <View style={styles.catHead}>
        <Text style={styles.blockTitle}>Categories</Text>
        {categoryFilter && (
          <TouchableOpacity
            onPress={() => setCategoryFilter(null)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
          >
            <Text style={styles.clearText}>Show all</Text>
          </TouchableOpacity>
        )}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.catRow}
        style={styles.catScroll}
      >
        {categories.map((c, ci) => {
          const active = categoryFilter === c.key;
          const finished = c.total > 0 && c.done === c.total;
          return (
            <CategoryCard
              key={c.key}
              category={c}
              active={active}
              faded={!!categoryFilter && !active}
              onPress={() => {
                setCategoryFilter(active ? null : c.key);
                Haptics.selectionAsync().catch(() => {});
              }}
              accessibilityLabel={`${c.label}, ${c.done} of ${c.total} done${active ? ', showing only these' : ''}`}
            >
              <View style={styles.catTop}>
                <View style={styles.catIcon}>
                  <Ionicons name={c.icon} size={16} color={c.color} />
                </View>
                <ProgressRing
                  ratio={c.total ? c.done / c.total : 0}
                  color={c.color}
                  done={finished}
                  size={24}
                  stroke={3}
                  fromZero={intro}
                  delay={300 + ci * 90}
                />
              </View>
              <Text style={styles.catLabel} numberOfLines={1}>{c.label}</Text>
              <Text style={[styles.catCount, { color: c.color }]}>
                {finished ? 'All done' : `${c.done}/${c.total} done`}
              </Text>
            </CategoryCard>
          );
        })}
      </ScrollView>

      {/* To do + Done */}
      <View style={styles.card}>
        {rows.map(renderRow)}
      </View>

      {sheet}
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_xl,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
    marginBottom: SIZES.spacing_md,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SIZES.spacing_xl,
    gap: SIZES.spacing_sm,
  },
  stateTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  retryButton: {
    marginTop: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_xl,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accent,
  },
  retryText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },

  // Ring header
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_base,
    paddingHorizontal: SIZES.spacing_xs,
    paddingTop: SIZES.spacing_sm,
    paddingBottom: SIZES.spacing_lg,
  },
  heroText: {
    flex: 1,
  },
  heroTitle: {
    fontSize: 24,
    lineHeight: 32,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  heroSub: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  ringSvg: {
    transform: [{ rotate: '-90deg' }],
  },
  ringCentre: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  ringPercent: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  ringDone: {
    backgroundColor: GREEN,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // All · Mine · Done
  tabs: {
    flexDirection: 'row',
    gap: SIZES.spacing_xl,
    paddingHorizontal: SIZES.spacing_xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    marginBottom: SIZES.spacing_lg,
  },
  tab: {
    paddingVertical: SIZES.spacing_md,
    minHeight: 50,
    justifyContent: 'center',
  },
  tabText: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  tabTextActive: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  tabCount: {
    fontSize: SIZES.md,
    color: COLORS.textMuted,
  },
  tabLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -StyleSheet.hairlineWidth,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: COLORS.primaryFill,
  },

  // Category cards
  catHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SIZES.spacing_xs,
    marginBottom: SIZES.spacing_sm,
  },
  blockTitle: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  clearText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  catScroll: {
    marginHorizontal: -SIZES.spacing_base,
    marginBottom: SIZES.spacing_sm,
  },
  catRow: {
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    // Room for the cards' shadows.
    paddingTop: 2,
    paddingBottom: 12,
  },
  catCard: {
    width: CAT_W,
    minHeight: CAT_H,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    borderWidth: 2,
    borderColor: 'transparent',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 2,
  },
  catCardFaded: {
    opacity: 0.55,
  },
  catTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SIZES.spacing_md,
  },
  catIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  catLabel: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  catCount: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    includeFontPadding: false,
  },

  // To do / Done
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SIZES.spacing_sm,
    paddingTop: SIZES.spacing_xs,
    paddingBottom: SIZES.spacing_xs,
  },
  sectionHeadSpaced: {
    marginTop: SIZES.spacing_base,
  },
  sectionTitle: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  sectionCount: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  note: {
    paddingVertical: SIZES.spacing_sm,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
  },
  checkHit: {
    width: 40,
    height: 44,
    justifyContent: 'center',
    marginRight: 2,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#5E7A93', // slate, lighter than the ticked fill
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkDone: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryFill,
  },
  itemMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
  },
  itemText: {
    flex: 1,
  },
  itemTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  itemTitleDone: {
    color: COLORS.textMuted,
    textDecorationLine: 'line-through',
  },
  who: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  whoText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  faces: {
    flexDirection: 'row',
  },
  faceOverlap: {
    marginLeft: -5,
    borderWidth: 1,
    borderColor: COLORS.white,
  },
  // Hasn't ticked their part yet.
  faceWaiting: {
    opacity: 0.45,
  },
  dueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  dim: {
    opacity: 0.6,
  },
  due: {
    maxWidth: 120,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  dueSoon: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  dueLate: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.error,
    includeFontPadding: false,
  },
  moreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    minHeight: 40,
    paddingLeft: 42,
  },
  moreText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  removedRow: {
    gap: SIZES.spacing_md,
    paddingLeft: 2,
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

  // Empty
  emptyHero: {
    alignItems: 'center',
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: SIZES.spacing_xl,
  },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: COLORS.surface,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SIZES.spacing_md,
  },
  emptyTitle: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  emptyText: {
    marginTop: SIZES.spacing_xs,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  // Same as Budget's "Set budget": full width, slate.
  addButton: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    height: 52,
    marginTop: SIZES.spacing_lg,
    borderRadius: 16,
    backgroundColor: COLORS.primaryFill,
  },
  addButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  startersLabel: {
    marginTop: SIZES.spacing_lg,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  starters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_md,
  },
  starter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
  },
  starterText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
  },
}));
