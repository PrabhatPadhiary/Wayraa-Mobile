import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, Linking, ScrollView, FlatList, useWindowDimensions, ActivityIndicator } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Image from './PlaceImage';
import { ratingText } from './RatingRow';
import { COLORS, SIZES } from '../constants';
import { DayMapBackground, openDirections, shortName } from './DayMap';
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import { areaFromAddress } from '../utils/address';
import { getNearbyPlaces } from '../services';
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
 * @param {() => void} onClose
 * @param {object[]} [days]          { day, index, planned } for the date strip
 * @param {number} [currentDay]      the day shown
 * @param {(day) => void} [onDay]    switch the day (the map follows)
 */
export default function ItineraryMapModal({
  visible, title, stops, extras, area, onPlan, onAddFound, onShowStop, onClose, days, currentDay, onDay,
}) {
  const insets = useSafeAreaInsets();
  const [pin, setPin] = useState(null); // { type: 'stop' | 'extra' | 'found', data }
  const search = useAreaSearch({ stops, extras, enabled: !!onAddFound });
  useEffect(() => {
    if (!visible) { setPin(null); search.close(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  // A pin belongs to one day: close its card when the day changes.
  useEffect(() => { setPin(null); }, [currentDay]);

  const top = insets.top + SIZES.spacing_sm;
  const showDays = !!onDay && (days?.length || 0) > 1;
  const searchTop = top + 44 + SIZES.spacing_sm + (showDays ? STRIP_H : 0);
  const card = pin && pin.type !== 'stop';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.screen}>
        {visible && (
          <DayMapBackground
            stops={stops}
            extras={extras}
            area={area}
            found={search.results}
            spot={search.spot}
            topInset={searchTop + (search.enabled ? 44 : 0)}
            bottomInset={stops.length ? insets.bottom + SIZES.spacing_base + CARD_H : insets.bottom + 40}
            selectedId={pin?.data.id || null}
            onPressStop={(st) => setPin({ type: 'stop', data: st })}
            onPressExtra={(x) => setPin({ type: 'extra', data: x })}
            onPressFound={(r) => setPin({ type: 'found', data: r })}
            onRegionChange={search.onRegion}
            onLongPress={search.enabled ? (c) => { setPin(null); search.openAt(c); } : undefined}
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

        {search.enabled && <AreaSearchBar search={search} top={searchTop} onPick={() => setPin(null)} />}

        {stops.length > 0 && !card && (
          <StopCarousel
            stops={stops}
            selectedId={pin?.type === 'stop' ? pin.data.id : null}
            bottom={insets.bottom + SIZES.spacing_sm}
            onSelect={(st) => setPin({ type: 'stop', data: st })}
            onOpen={(id) => { setPin(null); onShowStop(id); }}
          />
        )}

        {card && (
          <PinCard
            key={pin.data.id}
            pin={pin}
            bottom={insets.bottom + SIZES.spacing_base}
            onPlan={pin.type === 'extra'
              ? (onPlan ? (place, slot) => { onPlan(place, slot); setPin(null); } : null)
              : (onAddFound ? async (r, slot) => {
                const ok = await onAddFound(r, slot);
                if (ok) { search.remove(r.id); setPin(null); }
              } : null)}
            onClose={() => setPin(null)}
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
  { type: 'tourist_attraction', label: 'Sights', icon: 'camera', category: 'activity' },
  { type: 'restaurant', label: 'Food', icon: 'restaurant', category: 'food' },
  { type: 'cafe', label: 'Cafés', icon: 'cafe', category: 'food' },
  { type: 'park', label: 'Parks', icon: 'leaf', category: 'activity' },
  { type: 'museum', label: 'Museums', icon: 'business', category: 'activity' },
  { type: 'bar', label: 'Bars', icon: 'wine', category: 'food' },
  { type: 'shopping_mall', label: 'Shopping', icon: 'bag-handle', category: 'activity' },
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
  const [open, setOpen] = useState(false);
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
    open,
    kind,
    spot,
    results,
    busy,
    moved,
    empty,
    onRegion: (r, byUser) => {
      region.current = r;
      if (byUser && (open || results.length)) setMoved(true);
    },
    start: () => { setSpot(null); setOpen(true); },
    openAt: (c) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setSpot(c);
      setOpen(true);
      setResults([]);
      if (kind) run(kind, areaOf(c));
    },
    pick: (k) => run(k, areaOf(spot)),
    // After a pan: search the new view (a long-pressed spot is let go).
    again: () => { setSpot(null); run(kind, areaOf(null)); },
    remove: (id) => setResults((prev) => prev.filter((r) => r.id !== id)),
    close: () => {
      runId.current += 1;
      setOpen(false); setKind(null); setSpot(null); setResults([]);
      setBusy(false); setMoved(false); setEmpty(false);
    },
  };
}

/**
 * The search control under the dates: a "Search this area" pill; tapped, a
 * row of kinds (Sights, Food, ...). After a pan, "Search this area" offers
 * the same kind again where the map is now.
 */
function AreaSearchBar({ search, top, onPick }) {
  if (!search.open) {
    return (
      <View style={[styles.searchWrap, { top }]} pointerEvents="box-none">
        <TouchableOpacity
          style={styles.searchPill}
          onPress={search.start}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityHint="Or long-press anywhere on the map"
        >
          <Ionicons name="search" size={15} color={COLORS.primary} />
          <Text style={styles.searchPillText}>Search this area</Text>
        </TouchableOpacity>
      </View>
    );
  }
  return (
    <View style={[styles.searchWrap, { top }]} pointerEvents="box-none">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.kindRow}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity
          style={[styles.kindChip, styles.kindClose]}
          onPress={() => { onPick(); search.close(); }}
          accessibilityRole="button"
          accessibilityLabel="Close search"
          hitSlop={6}
        >
          <Ionicons name="close" size={17} color={COLORS.primary} />
        </TouchableOpacity>
        {search.spot && (
          <View style={[styles.kindChip, styles.kindHint]}>
            <Ionicons name="location" size={14} color={COLORS.accentDeep} />
            <Text style={styles.kindHintText}>Near this spot</Text>
          </View>
        )}
        {AREA_KINDS.map((k) => {
          const on = search.kind?.type === k.type;
          return (
            <TouchableOpacity
              key={k.type}
              style={[styles.kindChip, on && styles.kindChipOn]}
              onPress={() => { onPick(); search.pick(k); }}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
            >
              {on && search.busy
                ? <ActivityIndicator size="small" color={COLORS.white} />
                : <Ionicons name={k.icon} size={14} color={on ? COLORS.white : COLORS.primary} />}
              <Text style={[styles.kindText, on && styles.kindTextOn]}>{k.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {search.kind && !search.busy && (search.moved || search.empty) && (
        search.moved ? (
          <TouchableOpacity style={[styles.searchPill, styles.againPill]} onPress={() => { onPick(); search.again(); }} activeOpacity={0.85}>
            <Ionicons name="refresh" size={15} color={COLORS.primary} />
            <Text style={styles.searchPillText}>Search this area</Text>
          </TouchableOpacity>
        ) : (
          <View style={[styles.searchPill, styles.againPill]}>
            <Text style={styles.searchPillText}>No new {search.kind.label.toLowerCase()} here. Try zooming out.</Text>
          </View>
        )
      )}
    </View>
  );
}

const PILL_W = 48;
const PILL_GAP = 2;
const BAR_PAD = 5;
const STRIP_H = 60 + SIZES.spacing_sm;

/**
 * The trip's dates under the title, in one white bar (one control, not a row
 * of floating chips). Tap one and the map moves to that day.
 */
function DayStrip({ days, currentDay, onDay, top }) {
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
                style={[styles.dayPill, today && styles.dayPillToday, active && styles.dayPillActive]}
                onPress={() => onDay(d.day)}
                activeOpacity={0.85}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Day ${d.index + 1}, ${dayLabel(d.day)}${d.planned ? ', has plans' : ''}`}
              >
                <Text style={[styles.dayPillWeek, active && styles.dayPillTextActive]}>
                  {weekdayOf(d.day).toUpperCase()}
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
function PinCard({ pin, bottom, onPlan, onClose }) {
  const isFound = pin.type === 'found';
  const d = pin.data;
  const place = d.place;
  const cat = ITINERARY_CATEGORY[placeToItineraryCategory(place?.category)] || ITINERARY_CATEGORY.custom;
  const photo = place ? (placePhotoUrl(place.placeId) || normalizePhotoUrl(place.photoUrl)) : null;
  const label = isFound ? 'Found nearby' : 'Saved, not planned yet';
  const area = areaFromAddress(place?.vicinity, place?.destName);
  const sub = [ratingText(place?.rating) || null, cat.label, area || null].filter(Boolean).join(' · ');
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
  return (
    <View style={[styles.card, { bottom }]}>
      <View style={styles.cardTop}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <View style={[styles.photo, styles.iconTile, { backgroundColor: cat.tint }]}>
            <Ionicons name={d.icon || cat.icon} size={24} color={cat.color} />
          </View>
        )}
        <View style={styles.flex}>
          <Text style={styles.cardLabel} numberOfLines={1}>{label}</Text>
          <Text style={styles.cardTitle} numberOfLines={2}>{d.title}</Text>
          {!!sub && <Text style={styles.cardSub} numberOfLines={1}>{sub}</Text>}
        </View>
        <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={COLORS.textMuted} />
        </TouchableOpacity>
      </View>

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
      </View>
    </View>
  );
}

const shadow = {
  shadowColor: '#2B3F51',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.18,
  shadowRadius: 10,
  elevation: 8,
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#EDF0F2',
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
    backgroundColor: COLORS.white,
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
    backgroundColor: COLORS.white,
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
    backgroundColor: COLORS.white,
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
  dayPillToday: {
    borderColor: COLORS.accent,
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
  searchWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: 18,
    backgroundColor: COLORS.white,
    ...shadow,
  },
  searchPillText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  againPill: {
    height: 32,
  },
  kindRow: {
    gap: 6,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: 6,
  },
  kindChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 18,
    backgroundColor: COLORS.white,
    ...shadow,
  },
  kindClose: {
    width: 36,
    paddingHorizontal: 0,
    justifyContent: 'center',
  },
  kindChipOn: {
    backgroundColor: COLORS.primary,
  },
  kindText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  kindTextOn: {
    color: COLORS.white,
  },
  kindHint: {
    backgroundColor: '#FFF4EF',
  },
  kindHintText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentDeep,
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
    backgroundColor: COLORS.white,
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
    backgroundColor: '#F2F5F7',
  },
  card: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    padding: SIZES.spacing_base,
    gap: SIZES.spacing_md,
    borderRadius: 22,
    backgroundColor: COLORS.white,
    ...shadow,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SIZES.spacing_md,
  },
  photo: {
    width: 68,
    height: 68,
    borderRadius: 14,
  },
  iconTile: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardLabel: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentDeep,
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
    backgroundColor: '#F2F5F7',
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
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: '#F9D3C8',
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
});
