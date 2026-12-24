import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, Linking, ScrollView, FlatList, useWindowDimensions, ActivityIndicator, TextInput, Keyboard } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, useSharedValue, useAnimatedStyle, withTiming, runOnJS, useAnimatedKeyboard } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Image from './PlaceImage';
import { ratingText } from './RatingRow';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { DayMapBackground, openDirections, shortName } from './DayMap';
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import { areaFromAddress } from '../utils/address';
import { getNearbyPlaces, searchAnyPlace, getPlaceDetails, placeCoords, tripCategoryForPlace, isRegionResult } from '../services';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import { AppDialogHost } from './AppDialog';
import {
  ITINERARY_CATEGORY,
  DAY_SLOTS,
  slotOf,
  timeLabel,
  timeToMinutes,
  todayDay,
  weekdayOf,
  dateOf,
  dayLabel,
  placeToItineraryCategory,
  travelBetween,
  formatDuration,
} from '../utils/itinerary';

/** "4 stops · ~1 h 20 min getting around" for the title pill. */
function daySummary(stops) {
  if (!stops.length) return 'Nothing on the map yet';
  const minutes = stops.reduce((sum, s, i) => sum + ((i && travelBetween(stops[i - 1], s)?.minutes) || 0), 0);
  const parts = [`${stops.length} ${stops.length === 1 ? 'stop' : 'stops'}`];
  if (minutes) parts.push(`~${formatDuration(minutes)} getting around`);
  return parts.join(' · ');
}

const SLOT_LABEL = Object.fromEntries(DAY_SLOTS.map((s) => [s.key, s.label]));
const hasTime = (t) => timeToMinutes(t) != null;

/**
 * The day's map, full screen (opened from the plan's Map button). Numbered
 * pins for the day's stops, faded pins for saved spots not planned yet.
 * Tapping a pin shows a card: a stop can be opened in the plan, a saved spot
 * can be planned straight into a part of the day.
 *
 * The map is only built while this is open (it's the heaviest part of the tab).
 *
 * @param {boolean} visible
 * @param {string} title             "Day 2 · Kyoto"
 * @param {object[]} stops           { id, n, title, color, item, place, latitude, longitude }
 * @param {object[]} extras          { id, title, place, latitude, longitude }
 * @param {{latitude, longitude}|null} area  where to look when there are no pins
 * @param {(place, slot) => void} [onPlan]  plan a saved spot (editors only)
 * @param {(result, slot) => Promise<boolean>} [onAddFound]  add a place found
 *        with "Search this area" to the day (editors only; also turns search on)
 * @param {(itemId) => void} onShowStop      "Open" on a stop's card
 * @param {(place) => void} [onOpenPlace]    a spot's card was tapped: show its
 *        place page ({ placeId, name, vicinity, photoUrl, rating }). The map
 *        keeps its search and card for when it's opened again.
 * @param {() => void} onClose
 * @param {object[]} [days]          { day, index, planned } for the date strip
 * @param {number} [currentDay]      the day shown
 * @param {(day) => void} [onDay]    switch the day (the map follows)
 */
export default function ItineraryMapModal({
  visible, title, stops, extras, area, onPlan, onAddFound, onShowStop, onOpenPlace, onClose, days, currentDay, onDay,
}) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const [pin, setPin] = useState(null); // { type: 'stop' | 'extra' | 'found', data }
  const search = useAreaSearch({ stops, extras, enabled: !!onAddFound });
  // Closed for a place page: keep the search and the open card for coming back.
  const keep = useRef(false);
  useEffect(() => {
    if (visible) keep.current = false;
    else if (!keep.current) { setPin(null); search.close(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  // A pin belongs to one day: close its card when the day changes.
  const lastDay = useRef(currentDay);
  useEffect(() => {
    if (lastDay.current !== currentDay) setPin(null);
    lastDay.current = currentDay;
  }, [currentDay]);
  // The found card last open: the cards come back scrolled to it.
  const lastFound = useRef(null);
  if (pin?.type === 'found') lastFound.current = pin.data.id;
  const openPlace = onOpenPlace ? (d) => {
    const place = d.place || {};
    if (!place.placeId) return;
    keep.current = true;
    onOpenPlace({
      placeId: place.placeId,
      name: d.title,
      vicinity: place.vicinity,
      photoUrl: place.photoUrl,
      rating: place.rating,
    });
  } : null;

  const top = insets.top + SIZES.spacing_sm;
  const showDays = !!onDay && (days?.length || 0) > 1;
  const mapTop = top + 44 + SIZES.spacing_sm + (showDays ? STRIP_H : 0);
  // The search panel sits along the bottom; cards float just above it.
  const panel = search.enabled;
  const keyboard = useKeyboardHeight();
  const [panelH, setPanelH] = useState(PANEL_H);
  const [typing, setTyping] = useState(false); // the search field has focus
  // Floats just above the bottom edge, or above the keyboard while typing.
  const panelBottom = keyboard ? keyboard + SIZES.spacing_sm : insets.bottom + SIZES.spacing_sm;
  const cardsBottom = panel ? panelBottom + panelH + SIZES.spacing_sm : insets.bottom + SIZES.spacing_sm;
  const card = pin && pin.type !== 'stop';
  // A tap on the map closes a spot's card the same way its ✕ does (it
  // shrinks into the small card); a new number asks the card to fold.
  const [fold, setFold] = useState(0);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      // Android back: out of the search first (if typing), then the map.
      onRequestClose={() => (typing ? Keyboard.dismiss() : onClose())}
      statusBarTranslucent
    >
      <View style={styles.screen}>
        {visible && (
          <DayMapBackground
            stops={stops}
            extras={extras}
            area={area}
            found={search.results}
            spot={search.spot}
            topInset={mapTop}
            // Room for a row of cards above the panel (kept the same when
            // cards come and go, so the map doesn't jump).
            bottomInset={(panel ? insets.bottom + SIZES.spacing_sm + PANEL_H + SIZES.spacing_sm : insets.bottom + SIZES.spacing_sm)
              + (stops.length || panel ? CARD_H + 16 : 30)}
            selectedId={pin?.data.id || null}
            onPressStop={(st) => setPin({ type: 'stop', data: st })}
            onPressExtra={(x) => setPin({ type: 'extra', data: x })}
            onPressFound={(r) => setPin({ type: 'found', data: r })}
            onPressMap={() => {
              Keyboard.dismiss();
              if (card) setFold((n) => n + 1);
              else setPin(null);
            }}
            onRegionChange={search.onRegion}
            onLongPress={search.enabled ? (c) => { setPin(null); search.openAt(c); } : undefined}
          />
        )}

        {/* Typing: the first touch anywhere on the map closes the keyboard at
            once (the map itself reports a tap only after its double-tap wait). */}
        {typing && (
          <View
            style={styles.typingShield}
            onStartShouldSetResponder={() => true}
            onResponderGrant={() => Keyboard.dismiss()}
            accessible={false}
          />
        )}

        <View style={[styles.topBar, { top }]} pointerEvents="box-none">
          <TouchableOpacity
            style={styles.round}
            onPress={onClose}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Close map"
            hitSlop={8}
          >
            <Ionicons name="close" size={22} color={COLORS.primary} />
          </TouchableOpacity>
          <View style={styles.titlePill}>
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            <Text style={styles.sub} numberOfLines={1}>
              {daySummary(stops)}
            </Text>
          </View>
          {stops.length > 0 ? (
            <TouchableOpacity
              style={styles.round}
              onPress={() => openDirections(stops)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Open the day's route in Google Maps"
              hitSlop={8}
            >
              <Ionicons name="navigate" size={19} color={COLORS.primary} />
            </TouchableOpacity>
          ) : <View style={styles.roundSpace} />}
        </View>

        {showDays && (
          <DayStrip days={days} currentDay={currentDay} onDay={onDay} top={top + 44 + SIZES.spacing_sm} />
        )}

        {/* Cards: a tapped stop (swipe through the day), a tapped spot, or
            what a search found. Nothing until one of those. */}
        {!typing && pin?.type === 'stop' && stops.length > 0 && (
          <StopCarousel
            stops={stops}
            selectedId={pin.data.id}
            bottom={cardsBottom}
            onSelect={(st) => setPin({ type: 'stop', data: st })}
            onOpen={(id) => { setPin(null); onShowStop(id); }}
          />
        )}

        {!typing && card && (
          <PinCard
            key={pin.data.id}
            pin={pin}
            bottom={cardsBottom}
            onPlan={pin.type === 'extra'
              ? (onPlan ? (place, slot) => { onPlan(place, slot); setPin(null); } : null)
              : (onAddFound ? async (r, slot) => {
                const ok = await onAddFound(r, slot);
                if (ok) { search.remove(r.id); setPin(null); }
              } : null)}
            onClose={() => setPin(null)}
            onOpen={openPlace}
            fold={fold}
          />
        )}

        {!typing && !pin && search.results.length > 0 && (
          <FoundCarousel
            results={search.results}
            focusId={lastFound.current}
            bottom={cardsBottom}
            onSelect={(r) => setPin({ type: 'found', data: r })}
          />
        )}

        {panel && (
          <SearchPanel
            search={search}
            restBottom={insets.bottom + SIZES.spacing_sm}
            onLayout={(h) => setPanelH(h)}
            onTyping={setTyping}
            onPick={() => setPin(null)}
            onFound={(r) => setPin({ type: 'found', data: r })}
          />
        )}

        {/* Alerts (e.g. "Already saved") show over the map, not behind it */}
        {visible && <AppDialogHost />}
      </View>
    </Modal>
  );
}

// ── Search this area ─────────────────────────────────────────────────────
// Kinds of place to look for (Google types the backend's nearby search takes).
const AREA_KINDS = [
  { type: 'tourist_attraction', label: 'Sights', icon: 'camera', category: 'activity', color: '#8E7CF0' },
  { type: 'restaurant', label: 'Food', icon: 'restaurant', category: 'food', color: '#F2B33D' },
  { type: 'cafe', label: 'Cafés', icon: 'cafe', category: 'food', color: '#B98355' },
  { type: 'park', label: 'Parks', icon: 'leaf', category: 'activity', color: '#3FA66B' },
  { type: 'museum', label: 'Museums', icon: 'business', category: 'activity', color: '#5B8DEF' },
  { type: 'bar', label: 'Bars', icon: 'wine', category: 'food', color: '#E0607E' },
  { type: 'shopping_mall', label: 'Shopping', icon: 'bag-handle', category: 'activity', color: '#2BB3B1' },
];
const SPOT_RADIUS = 1500; // a long-pressed spot: what's within ~1.5 km
// Each search costs a Google call: the same one again (same kind, same
// spot) is answered from memory while the app is open. Never saved.
const searchMemo = new Map();

/** Metres from the middle of the view to its top edge (the search circle). */
const viewRadius = (r) => Math.round(Math.min(50000, Math.max(500, (r.latitudeDelta * 111000) / 2)));

/**
 * "Search this area": searches only when a kind is tapped (never on its
 * own while panning), around the middle of the view or a long-pressed spot.
 * Places already saved to the trip are left out.
 */
function useAreaSearch({ stops, extras, enabled }) {
  const region = useRef(null);
  const [kind, setKind] = useState(null);
  const [spot, setSpot] = useState(null); // long-pressed point, else the view
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [moved, setMoved] = useState(false); // panned since the last search
  const [empty, setEmpty] = useState(false);
  const runId = useRef(0);

  const saved = new Set([...stops, ...extras].map((x) => x.place?.placeId).filter(Boolean));

  // Where to look: a long-pressed spot (~1.5 km round it), else the view.
  const areaOf = (point) => (point
    ? { center: point, radius: SPOT_RADIUS }
    : region.current && { center: region.current, radius: viewRadius(region.current) });

  const run = async (k, where) => {
    if (!k || !where) return;
    const { center, radius } = where;
    const key = `${k.type}:${center.latitude.toFixed(3)},${center.longitude.toFixed(3)}:${radius}`;
    const id = ++runId.current;
    setKind(k);
    setBusy(true);
    setMoved(false);
    setEmpty(false);
    let list = searchMemo.get(key);
    if (!list) {
      list = await getNearbyPlaces(center.latitude, center.longitude, radius, { type: k.type, limit: 10 });
      if (list.length) searchMemo.set(key, list);
    }
    if (id !== runId.current) return; // a newer search took over
    const next = list
      .filter((r) => r.placeId && Number.isFinite(r.lat) && Number.isFinite(r.lng) && !saved.has(r.placeId))
      .map((r) => ({
        id: `g-${r.placeId}`,
        title: r.name,
        icon: k.icon,
        latitude: r.lat,
        longitude: r.lng,
        placeId: r.placeId,
        category: k.category,
        place: { placeId: r.placeId, rating: r.rating, vicinity: r.vicinity, photoUrl: r.photoUrl, category: k.category },
      }));
    setResults(next);
    setEmpty(!next.length);
    setBusy(false);
  };

  return {
    enabled,
    kind,
    spot,
    results,
    busy,
    moved,
    empty,
    onRegion: (r, byUser) => {
      region.current = r;
      if (byUser && (kind || results.length)) setMoved(true);
    },
    openAt: (c) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setSpot(c);
      setResults([]);
      if (kind) run(kind, areaOf(c));
    },
    pick: (k) => run(k, areaOf(spot)),
    // Where typed searches look: around the middle of the view.
    near: () => (region.current
      ? { lat: region.current.latitude, lng: region.current.longitude, radius: viewRadius(region.current) }
      : null),
    // A place picked from the typed search: shown on its own.
    showPlace: (r) => {
      runId.current += 1;
      setKind(null); setSpot(null); setResults([r]);
      setBusy(false); setMoved(false); setEmpty(false);
    },
    // After a pan: search the new view (a long-pressed spot is let go).
    again: () => { setSpot(null); run(kind, areaOf(null)); },
    remove: (id) => setResults((prev) => prev.filter((r) => r.id !== id)),
    close: () => {
      runId.current += 1;
      setKind(null); setSpot(null); setResults([]);
      setBusy(false); setMoved(false); setEmpty(false);
    },
  };
}

/**
 * Floating along the bottom, always there (like a maps app): a field to
 * search any place by name (suggestions open above it, near the view), and
 * a row of kinds (Sights, Food, ...) to search the area. A line on top says
 * what's going on: "Looking for food…", "8 food nearby", or "Search here
 * again" after the map was moved.
 */
function SearchPanel({ search, restBottom, onLayout, onTyping, onPick, onFound }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [focused, setFocused] = useState(false);
  const timer = useRef(null);
  const latest = useRef('');
  const input = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Rides on the keyboard frame by frame (both ways), from its resting spot
  // at the bottom: it glides down as the keyboard goes, never jumps.
  const kb = useAnimatedKeyboard();
  const liftStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, kb.height.value + SIZES.spacing_sm - restBottom) }],
  }));
  // The keyboard went (Android back, a map tap): out of typing too, so the
  // kinds come back (Android keeps the field focused otherwise).
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => input.current?.blur());
    return () => sub.remove();
  }, []);

  const onChange = (text) => {
    setQuery(text);
    clearTimeout(timer.current);
    const q = text.trim();
    latest.current = q;
    if (q.length < 2) { setSuggestions([]); setLoading(false); return; }
    setLoading(true);
    timer.current = setTimeout(async () => {
      const found = await searchAnyPlace(q, { near: search.near() });
      if (latest.current !== q) return; // a newer query is on its way
      // Places only: a city or area isn't something to add to the day.
      setSuggestions(found.filter((r) => !isRegionResult(r)).slice(0, 5));
      setLoading(false);
    }, 300);
  };

  const clearText = () => {
    clearTimeout(timer.current);
    latest.current = '';
    setQuery(''); setSuggestions([]); setLoading(false);
  };
  // Cancel: out of typing, back to the kinds row (text and suggestions go).
  const cancel = () => {
    clearText();
    input.current?.blur();
    Keyboard.dismiss();
  };

  // A suggestion: where it is (place details), then onto the map with its card.
  const choose = async (r) => {
    latest.current = '';
    setSuggestions([]);
    setQuery(r.name);
    setLoading(true);
    Keyboard.dismiss();
    const details = await getPlaceDetails(r.placeId);
    setLoading(false);
    const at = placeCoords(details);
    if (!at) return;
    const category = tripCategoryForPlace(r.types || [], r.name);
    const found = {
      id: `g-${r.placeId}`,
      title: details?.name || r.name,
      icon: category === 'food' ? 'restaurant' : category === 'stay' ? 'bed' : 'location',
      latitude: at.lat,
      longitude: at.lng,
      placeId: r.placeId,
      category,
      place: {
        placeId: r.placeId,
        rating: details?.rating,
        vicinity: details?.vicinity || details?.formattedAddress || r.secondary,
        photoUrl: details?.photoUrl,
        category,
      },
    };
    search.showPlace(found);
    onFound(found);
  };

  const label = search.kind?.label.toLowerCase();
  let line = null;
  if (search.kind && search.busy) line = `Looking for ${label}…`;
  else if (search.kind && search.empty) line = `No new ${label} here. Try zooming out.`;
  else if (search.kind) line = `${search.results.length} ${label} nearby`;
  else if (search.spot) line = 'Near this spot: pick what to look for';
  const active = !!(search.kind || search.spot);
  const again = search.kind && search.moved && !search.busy;

  return (
    <Animated.View
      style={[styles.panel, { bottom: restBottom }, liftStyle]}
      onLayout={(e) => onLayout(Math.round(e.nativeEvent.layout.height))}
    >
      {/* Only while typing: closing the keyboard (map tap, Cancel, back) closes them too. */}
      {focused && suggestions.length > 0 && (
        <View style={styles.suggestions}>
          {suggestions.map((r) => (
            <TouchableOpacity key={r.placeId} style={styles.suggestion} onPress={() => choose(r)} activeOpacity={0.8}>
              <Ionicons name="location-outline" size={17} color={COLORS.textMuted} />
              <View style={styles.flex}>
                <Text style={styles.suggestionName} numberOfLines={1}>{r.name}</Text>
                {!!r.secondary && <Text style={styles.suggestionSub} numberOfLines={1}>{r.secondary}</Text>}
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {(again || line) && !focused && (
        <View style={styles.panelHead}>
          {again ? (
            <TouchableOpacity
              style={styles.againButton}
              onPress={() => { onPick(); search.again(); }}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Ionicons name="refresh" size={15} color={COLORS.white} />
              <Text style={styles.againText}>Search here again</Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.panelTitle} numberOfLines={1}>{line}</Text>
          )}
          {active && (
            <TouchableOpacity
              style={styles.panelClose}
              onPress={() => { onPick(); search.close(); }}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
            >
              <Ionicons name="close" size={16} color={COLORS.primary} />
            </TouchableOpacity>
          )}
        </View>
      )}

      <View style={styles.field}>
        <Ionicons name="search" size={19} color={COLORS.primary} />
        <TextInput
          ref={input}
          style={styles.fieldInput}
          value={query}
          onChangeText={onChange}
          placeholder="Search a place in this area"
          placeholderTextColor={COLORS.textMuted}
          returnKeyType="search"
          autoCorrect={false}
          onFocus={() => { setFocused(true); onTyping(true); onPick(); }}
          onBlur={() => { setFocused(false); onTyping(false); }}
          onSubmitEditing={() => Keyboard.dismiss()}
        />
        {loading ? (
          <ActivityIndicator size="small" color={COLORS.textMuted} />
        ) : query.length > 0 ? (
          <TouchableOpacity onPress={clearText} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear">
            <Ionicons name="close-circle" size={19} color={COLORS.textMuted} />
          </TouchableOpacity>
        ) : null}
        {focused && (
          <TouchableOpacity onPress={cancel} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel search">
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        )}
      </View>

      {!focused && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.kindRow}
          keyboardShouldPersistTaps="handled"
        >
          {AREA_KINDS.map((k) => {
            const on = search.kind?.type === k.type;
            return (
              <TouchableOpacity
                key={k.type}
                style={[styles.kindChip, on && styles.kindChipOn]}
                onPress={() => { onPick(); clearText(); search.pick(k); }}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <View style={[styles.kindIcon, { backgroundColor: k.color }]}>
                  {on && search.busy
                    ? <ActivityIndicator size="small" color={COLORS.white} />
                    : <Ionicons name={k.icon} size={15} color={COLORS.white} />}
                </View>
                <Text style={styles.kindText}>{k.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </Animated.View>
  );
}

/** What a search found, as swipeable cards; tapping one opens its card (add to the day). */
/**
 * A found spot's small card face: photo, "Found nearby", name, rating and
 * area, and a round + on the right. The big card's top is this same face, so
 * shrinking into the small card ends on exactly what the small card shows.
 */
function FoundFace({ d, label = 'Found nearby', right }) {
  const styles = useStyles();
  const place = d.place;
  const cat = ITINERARY_CATEGORY[placeToItineraryCategory(place?.category)] || ITINERARY_CATEGORY.custom;
  const photo = place ? (placePhotoUrl(place.placeId) || normalizePhotoUrl(place.photoUrl)) : null;
  const sub = [ratingText(place?.rating) || null, areaFromAddress(place?.vicinity) || null].filter(Boolean).join(' · ');
  return (
    <>
      {photo ? (
        <Image source={{ uri: photo }} style={styles.stopPhoto} contentFit="cover" cachePolicy="memory-disk" />
      ) : (
        <View style={[styles.stopPhoto, styles.iconTile, { backgroundColor: cat.tint }]}>
          <Ionicons name={d.icon || cat.icon} size={26} color={cat.color} />
        </View>
      )}
      <View style={styles.flex}>
        <Text style={styles.cardLabel} numberOfLines={1}>{label}</Text>
        <Text style={styles.cardTitle} numberOfLines={2}>{d.title}</Text>
        {!!sub && <Text style={styles.cardSub} numberOfLines={1}>{sub}</Text>}
      </View>
      {right}
    </>
  );
}

function FoundCarousel({ results, bottom, focusId, onSelect }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { width } = useWindowDimensions();
  const cardW = Math.min(width - 56, 380);
  const step = cardW + CARD_GAP;
  const side = (width - cardW) / 2;
  const start = Math.max(0, results.findIndex((r) => r.id === focusId));
  return (
    <View style={[styles.carousel, { bottom }]}>
    <FlatList
      data={results}
      initialScrollIndex={start}
      getItemLayout={(_, i) => ({ length: step, offset: step * i, index: i })}
      keyExtractor={(x) => String(x.id)}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={cardW + CARD_GAP}
      decelerationRate="fast"
      disableIntervalMomentum
      contentContainerStyle={{ paddingHorizontal: side, gap: CARD_GAP }}
      renderItem={({ item: r }) => (
        <TouchableOpacity
          style={[styles.stopCard, { width: cardW }]}
          onPress={() => onSelect(r)}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel={`${r.title}. Tap to add it to this day`}
        >
          <FoundFace d={r} right={<Ionicons name="add-circle" size={28} color={COLORS.accent} />} />
        </TouchableOpacity>
      )}
    />
    </View>
  );
}

// A spot's card grows out of the small card (taller, a little wider) and
// shrinks back into it on ✕: only its size moves, nothing fades.
const MORPH = { duration: 260, easing: Easing.out(Easing.cubic) };

const PILL_W = 48;
const PILL_GAP = 2;
const BAR_PAD = 5;
const STRIP_H = 60 + SIZES.spacing_sm;

/**
 * The trip's dates under the title, in one white bar (one control, not a row
 * of floating chips). Tap one and the map moves to that day.
 */
function DayStrip({ days, currentDay, onDay, top }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  const index = Math.max(0, days.findIndex((d) => d.day === currentDay));

  // Keep the chosen day in view (centred when it can be).
  useEffect(() => {
    if (!width || !ref.current) return;
    const x = BAR_PAD + index * (PILL_W + PILL_GAP) - (width - PILL_W) / 2;
    ref.current.scrollTo({ x: Math.max(0, x), animated: true });
  }, [index, width]);

  return (
    // Shadow outside, clipping inside (iOS drops a shadow on a clipped view).
    <View style={[styles.strip, { top }]}>
      <View style={styles.stripClip}>
        <ScrollView
          ref={ref}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.stripContent}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        >
          {days.map((d) => {
            const active = d.day === currentDay;
            const today = d.day === todayDay();
            return (
              <TouchableOpacity
                key={d.day}
                style={[styles.dayPill, active && styles.dayPillActive]}
                onPress={() => onDay(d.day)}
                activeOpacity={0.85}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Day ${d.index + 1}, ${today ? 'today, ' : ''}${dayLabel(d.day)}${d.planned ? ', has plans' : ''}`}
              >
                {/* Today: "TODAY" in orange (as on the plan's dates), not a ring. */}
                <Text style={[styles.dayPillWeek, today && styles.dayPillWeekToday, active && styles.dayPillTextActive]}>
                  {today ? 'TODAY' : weekdayOf(d.day).toUpperCase()}
                </Text>
                <Text style={[styles.dayPillDate, active && styles.dayPillTextActive]}>{dateOf(d.day)}</Text>
                <View
                  style={[
                    styles.dayPillMark,
                    { backgroundColor: d.planned ? (active ? COLORS.white : COLORS.accent) : 'transparent' },
                  ]}
                />
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

const CARD_H = 112;
// The search panel's usual height (field + row of kinds); measured once shown.
const PANEL_H = 140;
const CARD_GAP = 10;

/** "25 min drive from Toit", "Same spot as stop 1", or nothing for stop 1. */
function fromPrev(stops, st) {
  const prev = st.n > 1 ? stops[st.n - 2] : null;
  const t = prev ? travelBetween(prev, st) : null;
  if (!t) return null;
  if (t.mode === 'here') return { icon: 'location-outline', text: `Same spot as stop ${prev.n}` };
  return {
    icon: t.mode === 'walk' ? 'walk-outline' : 'car-outline',
    text: `${formatDuration(t.minutes)} ${t.mode === 'walk' ? 'walk' : 'drive'} from ${shortName(prev.title, 16)}`,
  };
}

/**
 * The day's stops as swipeable cards along the bottom (like browsing stays on
 * a map). Swiping picks the stop and the map glides to it; tapping a pin
 * brings its card into view. Tapping a card opens the stop in the plan.
 */
function StopCarousel({ stops, selectedId, bottom, onSelect, onOpen }) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const ref = useRef(null);
  const cardW = Math.min(width - 56, 380);
  const step = cardW + CARD_GAP;
  const side = (width - cardW) / 2;
  const index = Math.max(0, stops.findIndex((x) => x.id === selectedId));
  const lastSwiped = useRef(null);

  // A tapped pin brings its card into view (but not when the swipe chose it).
  useEffect(() => {
    if (!selectedId || lastSwiped.current === selectedId) return;
    ref.current?.scrollToOffset({ offset: index * step, animated: true });
  }, [selectedId, index, step]);
  // A new day starts at its first card.
  const sig = stops.map((x) => x.id).join(',');
  useEffect(() => { ref.current?.scrollToOffset({ offset: 0, animated: false }); }, [sig]);

  return (
    <FlatList
      ref={ref}
      style={[styles.carousel, { bottom }]}
      data={stops}
      keyExtractor={(x) => String(x.id)}
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={step}
      decelerationRate="fast"
      disableIntervalMomentum
      contentContainerStyle={{ paddingHorizontal: side, gap: CARD_GAP }}
      getItemLayout={(_, i) => ({ length: step, offset: step * i, index: i })}
      onMomentumScrollEnd={(e) => {
        const i = Math.round(e.nativeEvent.contentOffset.x / step);
        const st = stops[Math.min(Math.max(i, 0), stops.length - 1)];
        if (st && st.id !== selectedId) {
          lastSwiped.current = st.id;
          onSelect(st);
        }
      }}
      renderItem={({ item: st }) => (
        <StopCard
          st={st}
          width={cardW}
          on={st.id === selectedId}
          from={fromPrev(stops, st)}
          onPress={() => (st.id === selectedId ? onOpen(st.id) : onSelect(st))}
        />
      )}
    />
  );
}

function StopCard({ st, width, on, from, onPress }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { item, place } = st;
  const cat = ITINERARY_CATEGORY[item?.category] || ITINERARY_CATEGORY.custom;
  const photo = place ? (placePhotoUrl(place.placeId) || normalizePhotoUrl(place.photoUrl)) : null;
  const when = [`Stop ${st.n}`, SLOT_LABEL[slotOf(item)], hasTime(item?.startTime) ? timeLabel(item.startTime) : null]
    .filter(Boolean).join(' · ');
  const sub = [ratingText(place?.rating) || null, cat.label, areaFromAddress(place?.vicinity, place?.destName) || null]
    .filter(Boolean).join(' · ');
  const directions = () => {
    const q = `${st.latitude},${st.longitude}`;
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${q}`
      + `${place?.placeId ? `&destination_place_id=${encodeURIComponent(place.placeId)}` : ''}`).catch(() => {});
  };
  return (
    <TouchableOpacity
      style={[styles.stopCard, { width }]}
      onPress={onPress}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`${when}, ${st.title}${on ? '. Tap to open in the plan' : ''}`}
    >
      {photo ? (
        <Image source={{ uri: photo }} style={styles.stopPhoto} contentFit="cover" cachePolicy="memory-disk" />
      ) : (
        <View style={[styles.stopPhoto, styles.iconTile, { backgroundColor: cat.tint }]}>
          <Ionicons name={cat.icon} size={26} color={cat.color} />
        </View>
      )}
      <View style={styles.flex}>
        <Text style={[styles.cardLabel, { color: cat.color }]} numberOfLines={1}>{when}</Text>
        <Text style={styles.cardTitle} numberOfLines={1}>{st.title}</Text>
        {!!sub && <Text style={styles.cardSub} numberOfLines={1}>{sub}</Text>}
        {from && (
          <View style={styles.fromRow}>
            <Ionicons name={from.icon} size={13} color={COLORS.textMuted} />
            <Text style={styles.fromText} numberOfLines={1}>{from.text}</Text>
          </View>
        )}
      </View>
      <TouchableOpacity
        style={styles.go}
        onPress={directions}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Directions to ${st.title}`}
      >
        <Ionicons name="navigate" size={16} color={COLORS.primary} />
      </TouchableOpacity>
    </TouchableOpacity>
  );
}

/**
 * Card for a saved spot or a search result: photo, rating and area, and
 * "Add to this day" (a part of the day) for editors.
 */
function PinCard({ pin, bottom, onPlan, onClose, onOpen, fold }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  // The small card's size and place: as wide as a card in the row, and 8
  // higher (the row's padding). The big card starts there and grows to fit;
  // on ✕ it shrinks back to exactly that, its + turning back from a ✕.
  const { width } = useWindowDimensions();
  const inset = Math.max(0, (width - Math.min(width - 56, 380)) / 2 - SIZES.spacing_base);
  const h = useSharedValue(CARD_H);
  const side = useSharedValue(inset);
  const lift = useSharedValue(8);
  const turn = useSharedValue(0); // 0: a +, 1: turned into a ✕
  const closing = useRef(false);
  const shell = useAnimatedStyle(() => ({
    height: h.value,
    marginHorizontal: side.value,
    transform: [{ translateY: -lift.value }],
  }));
  // Open: an ✕ in the top right corner. Shrinking, it slides down to the
  // middle of the right edge and turns back into the small card's +.
  const plusStyle = useAnimatedStyle(() => ({
    top: (CARD_H - 28) / 2 - turn.value * ((CARD_H - 28) / 2 - 10),
    transform: [{ rotate: `${turn.value * 45}deg` }],
  }));
  const grow = (e) => {
    if (closing.current) return;
    h.value = withTiming(e.nativeEvent.layout.height, MORPH);
    side.value = withTiming(0, MORPH);
    lift.value = withTiming(0, MORPH);
    turn.value = withTiming(1, MORPH);
  };
  const shrink = () => {
    if (closing.current) return;
    closing.current = true;
    side.value = withTiming(inset, MORPH);
    lift.value = withTiming(8, MORPH);
    turn.value = withTiming(0, MORPH);
    h.value = withTiming(CARD_H, MORPH, (done) => { if (done) runOnJS(onClose)(); });
  };
  // Asked to fold from outside (a tap on the map): same as the ✕.
  const foldSeen = useRef(fold);
  useEffect(() => {
    if (fold === foldSeen.current) return;
    foldSeen.current = fold;
    shrink();
  }, [fold]); // eslint-disable-line react-hooks/exhaustive-deps
  const isFound = pin.type === 'found';
  const d = pin.data;
  const place = d.place;
  const [adding, setAdding] = useState(null); // the part of the day being added to
  const plan = async (slot) => {
    if (adding) return;
    setAdding(slot);
    try {
      await onPlan(isFound ? d : place, slot);
    } finally {
      setAdding(null);
    }
  };
  const directionsTo = () => {
    const q = `${d.latitude},${d.longitude}`;
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${q}`
      + `${place?.placeId ? `&destination_place_id=${encodeURIComponent(place.placeId)}` : ''}`).catch(() => {});
  };
  const canOpen = !!onOpen && !!place?.placeId;
  return (
    <Animated.View style={[styles.card, { bottom }, shell]}>
      <View style={styles.cardClip}>
        <View onLayout={grow}>
          <TouchableOpacity
            style={styles.cardFace}
            onPress={canOpen ? () => onOpen(d) : undefined}
            disabled={!canOpen}
            activeOpacity={0.8}
            accessibilityRole={canOpen ? 'button' : undefined}
            accessibilityLabel={canOpen ? `${d.title}. Open the place page` : undefined}
          >
            <FoundFace
              d={d}
              label={isFound ? 'Found nearby' : 'Saved, not planned yet'}
              right={<View style={styles.plusSpace} />}
            />
          </TouchableOpacity>
          <Animated.View style={[styles.plus, plusStyle]}>
            <TouchableOpacity onPress={shrink} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="add-circle" size={28} color={COLORS.accent} />
            </TouchableOpacity>
          </Animated.View>

          <View style={styles.cardBody}>
            {onPlan && (
              <>
                <Text style={styles.planLabel}>Add to this day</Text>
                <View style={styles.planChips}>
                  {DAY_SLOTS.map((sl) => (
                    <TouchableOpacity
                      key={sl.key}
                      style={[styles.planChip, adding && adding !== sl.key && styles.planChipIdle]}
                      onPress={() => plan(sl.key)}
                      disabled={!!adding}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityLabel={`Plan in the ${sl.label.toLowerCase()}`}
                    >
                      {adding === sl.key
                        ? <ActivityIndicator size="small" color={COLORS.primary} />
                        : <Ionicons name={sl.icon} size={15} color={COLORS.primary} />}
                      <Text style={styles.planChipText}>{sl.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
            <View style={styles.actions}>
              <TouchableOpacity style={styles.button} onPress={directionsTo} activeOpacity={0.85} accessibilityRole="button">
                <Ionicons name="navigate-outline" size={17} color={COLORS.primary} />
                <Text style={styles.buttonText}>Directions</Text>
              </TouchableOpacity>
              {canOpen && (
                <TouchableOpacity style={styles.button} onPress={() => onOpen(d)} activeOpacity={0.85} accessibilityRole="button">
                  <Ionicons name="information-circle-outline" size={18} color={COLORS.primary} />
                  <Text style={styles.buttonText}>See details</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

const shadow = {
  shadowColor: '#2B3F51',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.18,
  shadowRadius: 10,
  elevation: 8,
};

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: isDark ? '#1F2B36' : '#EDF0F2',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  topBar: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    ...shadow,
  },
  roundSpace: {
    width: 44,
  },
  titlePill: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: 22,
    backgroundColor: COLORS.surface,
    ...shadow,
  },
  title: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  sub: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  strip: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    borderRadius: 22,
    backgroundColor: COLORS.surface,
    ...shadow,
  },
  stripClip: {
    borderRadius: 22,
    overflow: 'hidden',
  },
  stripContent: {
    gap: PILL_GAP,
    padding: BAR_PAD,
  },
  dayPill: {
    width: PILL_W,
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 5,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  dayPillWeekToday: {
    color: COLORS.accentText,
    fontFamily: 'Poppins_700Bold',
    letterSpacing: 0,
  },
  dayPillActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  dayPillWeek: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    letterSpacing: 0.4,
    includeFontPadding: false,
  },
  dayPillDate: {
    marginTop: 1,
    fontSize: 18,
    lineHeight: 23,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  dayPillMark: {
    width: 5,
    height: 5,
    borderRadius: 3,
    marginTop: 2,
  },
  dayPillTextActive: {
    color: COLORS.white,
  },
  panel: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
    gap: SIZES.spacing_sm,
    borderRadius: 26,
    backgroundColor: COLORS.surface,
    ...shadow,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    height: 50,
    marginHorizontal: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: 25,
    backgroundColor: isDark ? '#1F2B36' : '#F2F5F7',
  },
  typingShield: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  cancelText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  fieldInput: {
    flex: 1,
    height: '100%',
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
    paddingVertical: 0,
  },
  suggestions: {
    marginHorizontal: SIZES.spacing_sm,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 10,
  },
  suggestionName: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  suggestionSub: {
    marginTop: 1,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  panelHead: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_base,
  },
  panelTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  panelClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#1F2B36' : '#F2F5F7',
  },
  againButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: 18,
    backgroundColor: COLORS.primaryFill,
  },
  againText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  kindRow: {
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
  },
  kindChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    height: 48,
    paddingLeft: 6,
    paddingRight: 16,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: isDark ? '#283541' : '#E8ECEF',
    backgroundColor: COLORS.surface,
  },
  kindChipOn: {
    borderColor: COLORS.primary,
    backgroundColor: isDark ? '#1F2B36' : '#F2F5F7',
  },
  kindIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  kindText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  planChipIdle: {
    opacity: 0.5,
  },
  carousel: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: CARD_H + 16,
    paddingVertical: 8,
    flexGrow: 0,
  },
  stopCard: {
    height: CARD_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: 10,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    ...shadow,
  },
  stopPhoto: {
    width: 88,
    height: 88,
    borderRadius: 14,
  },
  fromRow: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  fromText: {
    flexShrink: 1,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  go: {
    alignSelf: 'flex-start',
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#1F2B36' : '#F2F5F7',
  },
  // Shadow on the outside, clipping inside (iOS drops a clipped view's shadow).
  card: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    ...shadow,
  },
  cardClip: {
    flex: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  // The top of the big card: the small card's face, same size and spacing.
  cardFace: {
    height: CARD_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: 10,
  },
  plusSpace: {
    width: 28,
  },
  // The + / ✕: the same spot as the small card's + (right: its padding).
  plus: {
    position: 'absolute',
    right: 10,
    zIndex: 2,
  },
  cardBody: {
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: 4,
    paddingBottom: SIZES.spacing_base,
  },
  iconTile: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardLabel: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  cardTitle: {
    marginTop: 2,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  cardSub: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  note: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
    borderRadius: 12,
    backgroundColor: isDark ? '#1F2B36' : '#F2F5F7',
    includeFontPadding: false,
  },
  planLabel: {
    marginBottom: -4,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  planChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
  },
  planChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: isDark ? '#4A2A1F' : '#F9D3C8',
  },
  planChipText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
  },
  button: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    borderRadius: SIZES.radius_full,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
  },
  buttonText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
}));
