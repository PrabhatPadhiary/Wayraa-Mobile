import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, Linking, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Image from './PlaceImage';
import { ratingText } from './RatingRow';
import { COLORS, SIZES } from '../constants';
import { DayMapBackground, openDirections } from './DayMap';
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import { areaFromAddress } from '../utils/address';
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
  travelLabel,
} from '../utils/itinerary';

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
 * @param {(itemId) => void} onShowStop      "Open" on a stop's card
 * @param {() => void} onClose
 * @param {object[]} [days]          { day, index, planned } for the date strip
 * @param {number} [currentDay]      the day shown
 * @param {(day) => void} [onDay]    switch the day (the map follows)
 */
export default function ItineraryMapModal({
  visible, title, stops, extras, area, onPlan, onShowStop, onClose, days, currentDay, onDay,
}) {
  const insets = useSafeAreaInsets();
  const [pin, setPin] = useState(null); // { type: 'stop' | 'extra', data }
  useEffect(() => { if (!visible) setPin(null); }, [visible]);
  // A pin belongs to one day: close its card when the day changes.
  useEffect(() => { setPin(null); }, [currentDay]);

  const top = insets.top + SIZES.spacing_sm;
  const showDays = !!onDay && (days?.length || 0) > 1;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.screen}>
        {visible && (
          <DayMapBackground
            stops={stops}
            extras={extras}
            area={area}
            topInset={top + 48 + (showDays ? STRIP_H : 0)}
            bottomInset={insets.bottom + 40}
            selectedId={pin?.data.id || null}
            onPressStop={(st) => setPin({ type: 'stop', data: st })}
            onPressExtra={(x) => setPin({ type: 'extra', data: x })}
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
              {stops.length ? `${stops.length} ${stops.length === 1 ? 'stop' : 'stops'} on the map` : 'Nothing on the map yet'}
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

        {pin && (
          <PinCard
            pin={pin}
            stops={stops}
            bottom={insets.bottom + SIZES.spacing_base}
            onPlan={onPlan ? (place, slot) => { onPlan(place, slot); setPin(null); } : null}
            onShow={(id) => { setPin(null); onShowStop(id); }}
            onClose={() => setPin(null)}
          />
        )}
      </View>
    </Modal>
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

/** Card for a tapped pin: photo, what/when, rating and area, actions. */
function PinCard({ pin, stops, bottom, onPlan, onShow, onClose }) {
  const isStop = pin.type === 'stop';
  const d = pin.data;
  const place = d.place;
  const item = isStop ? d.item : null;
  const cat = ITINERARY_CATEGORY[isStop ? item?.category : placeToItineraryCategory(place?.category)]
    || ITINERARY_CATEGORY.custom;
  const photo = place ? (placePhotoUrl(place.placeId) || normalizePhotoUrl(place.photoUrl)) : null;
  const prev = isStop && d.n > 1 ? stops[d.n - 2] : null;
  const travel = prev ? travelBetween(prev, d) : null;
  const label = isStop
    ? [`Stop ${d.n}`, SLOT_LABEL[slotOf(item)], hasTime(item?.startTime) ? timeLabel(item.startTime) : null]
      .filter(Boolean).join(' · ')
    : 'Saved, not planned yet';
  const area = areaFromAddress(place?.vicinity, place?.destName);
  const sub = [ratingText(place?.rating) || null, cat.label, area || null].filter(Boolean).join(' · ');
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
            <Ionicons name={cat.icon} size={24} color={cat.color} />
          </View>
        )}
        <View style={styles.flex}>
          <Text style={[styles.cardLabel, isStop && { color: cat.color }]} numberOfLines={1}>{label}</Text>
          <Text style={styles.cardTitle} numberOfLines={2}>{d.title}</Text>
          {!!sub && <Text style={styles.cardSub} numberOfLines={1}>{sub}</Text>}
          {travel && (
            <Text style={styles.cardSub} numberOfLines={1}>{travelLabel(travel)} from stop {prev.n}</Text>
          )}
        </View>
        <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close">
          <Ionicons name="close" size={22} color={COLORS.textMuted} />
        </TouchableOpacity>
      </View>
      {!!item?.notes && <Text style={styles.note} numberOfLines={2}>{item.notes}</Text>}

      {!isStop && onPlan && (
        <>
          <Text style={styles.planLabel}>Add to this day</Text>
          <View style={styles.planChips}>
            {DAY_SLOTS.map((sl) => (
              <TouchableOpacity
                key={sl.key}
                style={styles.planChip}
                onPress={() => onPlan(place, sl.key)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Plan in the ${sl.label.toLowerCase()}`}
              >
                <Ionicons name={sl.icon} size={15} color={COLORS.primary} />
                <Text style={styles.planChipText}>{sl.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}
      <View style={styles.actions}>
        {isStop && (
          <TouchableOpacity style={styles.button} onPress={() => onShow(d.id)} activeOpacity={0.85} accessibilityRole="button">
            <Ionicons name="create-outline" size={17} color={COLORS.primary} />
            <Text style={styles.buttonText}>Edit stop</Text>
          </TouchableOpacity>
        )}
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
