import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, Easing } from 'react-native-reanimated';
import SheetModal from './SheetModal';
import { StepPager } from './SheetPager';
import { LazyPhoto, LazyPhotoArea } from './LazyPhotos';
import { ratingText } from './RatingRow';
import { StayForm } from './StaySheet';
import WhyDisabled from './WhyDisabled';
import PlaceSearchField from './PlaceSearchField';
import { tripCategoryForPlace } from '../services';
import { SaveLabel, useSaveConfirm } from './Motion';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import { areaFromAddress } from '../utils/address';
import {
  ITINERARY_CATEGORY,
  DAY_SLOTS,
  placeToItineraryCategory,
  slotForTime,
  timeLabel,
  timeToMinutes,
  minutesToTime,
} from '../utils/itinerary';

// Suggestions under a custom plan's title, one tap to fill it in.
const QUICK = [
  // Meals also pick their own part of the day.
  { title: 'Breakfast', category: 'food', slot: 'morning', icon: 'cafe' },
  { title: 'Lunch', category: 'food', slot: 'afternoon', icon: 'restaurant' },
  { title: 'Dinner', category: 'food', slot: 'evening', icon: 'wine' },
  { title: 'Flight', category: 'transport', icon: 'airplane' },
  { title: 'Train', category: 'transport', icon: 'train' },
  { title: 'Free time', category: 'custom', icon: 'sunny' },
];

// Stars on the "Tonight's stay" tile.
const NIGHT_STARS = [
  { top: 12, right: 18, size: 3, o: 0.9 },
  { top: 28, right: 46, size: 2, o: 0.6 },
  { top: 52, right: 14, size: 2, o: 0.7 },
  { top: 18, right: 78, size: 2, o: 0.5 },
  { top: 44, right: 62, size: 3, o: 0.4 },
];

const isStay = (p) => placeToItineraryCategory(p.category) === 'stay';

// Where the time picker starts for each part of the day.
export const SLOT_START = { morning: '09:00', afternoon: '14:00', evening: '19:00', anytime: '09:00' };

/** "19:30" -> a Date today at 19:30 (for the time picker). */
function timeToDate(time) {
  const d = new Date();
  const m = timeToMinutes(time) ?? 9 * 60;
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return d;
}

const dateToTime = (d) => minutesToTime(d.getHours() * 60 + d.getMinutes());

/** A typed entry's likely type ("Flight to Osaka" → transport). */
function guessCategory(text) {
  const t = (text || '').toLowerCase();
  if (/check.?in|check.?out|hotel|hostel|airbnb|stay/.test(t)) return 'stay';
  if (/flight|fly|airport|train|bus|taxi|cab|ferry|drive|transfer|metro|station/.test(t)) return 'transport';
  if (/breakfast|brunch|lunch|dinner|cafe|café|coffee|drinks|bar|eat|food|restaurant/.test(t)) return 'food';
  if (/tour|museum|visit|walk|hike|beach|temple|park|show|market/.test(t)) return 'activity';
  return 'custom';
}

/**
 * "Add to Day N", as steps in one sheet that slide in and back. Nothing is
 * added until the button on the details step is tapped.
 *
 *  1. Start: a Google search (any place, not only saved ones), two tiles,
 *     "Custom plan" and "Tonight's stay" (only when tonight has no stay),
 *     then your saved places. A searched place is saved to the day's stop
 *     when it's added, so it doesn't have to be saved there first.
 *  2. Details: what was picked (a custom plan's title is typed here, or
 *     filled from a suggestion: Breakfast, Train…), When
 *     (preset from the + you tapped, or the meal's own part of the day), an
 *     optional time (it picks the part of the day too), an optional note,
 *     then "Add to Day N".
 *  Stays: the saved stays without nights (if any), then the stay form.
 *
 * @param {boolean} visible
 * @param {string} title             "Add to Day 2" (also the add button)
 * @param {string} subtitle          "Tue 4 Dec · Kyoto"
 * @param {string} initialSlot
 * @param {object[]} places          unplanned saved spots ({ ...place, destId, destName })
 * @param {boolean} multiStop        show which stop each spot is from
 * @param {(place, { slot, notes, startTime }) => void} onAddPlace
 * @param {({ title, category, slot, notes, startTime }) => Promise<boolean>} onAddCustom
 * @param {(place, { slot, notes, startTime }) => Promise<boolean>} [onAddFound]
 *     add a searched place: save it to `searchDest`, then plan it. Leave out: no search.
 * @param {{ id, name }} [searchDest]     the stop a searched place is saved to
 * @param {{ lat, lng }} [searchNear]     keep search results around here
 * @param {object} [stayFlow]   stays, as steps of this sheet (leave out: no stays here)
 *   { trip, sortedDests, canEdit, onSaved,   for the stay form
 *     stays, unbookedStays,                  all saved stays / those without nights
 *     askTonight, day, destId }              tonight has no stay: the card on the start step
 * @param {boolean} [startAtStay]  open straight at "where are you staying tonight?"
 * @param {() => void} onClose
 */
export default function ItineraryAddSheet({
  visible,
  title,
  subtitle,
  initialSlot = 'morning',
  places,
  multiStop,
  onAddPlace,
  onAddCustom,
  onAddFound,
  searchDest,
  searchNear,
  stayFlow,
  startAtStay = false,
  onClose,
}) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Android draws edge to edge: its window isn't resized for the keyboard.
  const keyboardHeight = useKeyboardHeight();
  const androidKeyboard = Platform.OS === 'android' ? keyboardHeight : 0;
  // Steps, the last one showing:
  //   { key: 'details', place } | { key: 'details', own: { title, category } }
  //   { key: 'stays' } | { key: 'stay', stay, draft }
  const [stack, setStack] = useState([]);
  const step = stack[stack.length - 1] || { key: 'start' };
  const direction = useSharedValue(1); // 1 forward, -1 back (for the slide)
  // The stay form is short: the sheet glides down to fit it, and back up
  // when one of its parts (address, booking…) is opened.
  const [stayExpanded, setStayExpanded] = useState(false);
  const fullHeight = Math.round(height * 0.86);
  const sheetHeight = useSharedValue(fullHeight);
  const sheetStyle = useAnimatedStyle(() => ({ height: sheetHeight.value }));
  useEffect(() => {
    const target = step.key === 'stay' && !stayExpanded ? Math.min(fullHeight, Math.max(460, Math.round(height * 0.62))) : fullHeight;
    sheetHeight.value = withTiming(target, { duration: 340, easing: Easing.bezier(0.32, 0.72, 0, 1) });
  }, [step.key, stayExpanded, fullHeight]); // eslint-disable-line react-hooks/exhaustive-deps
  const [ownTitle, setOwnTitle] = useState('');
  const [ownCat, setOwnCat] = useState(null); // from a suggestion; null: guessed from the title
  const [slot, setSlot] = useState(initialSlot);
  const [time, setTime] = useState(null); // "HH:mm", or null: no set time
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftTime, setDraftTime] = useState(() => timeToDate(null));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const photos = useRef(null);

  // Fresh each time it opens.
  useEffect(() => {
    if (!visible) return;
    setBusy(false);
    setStayExpanded(false);
    // From the day's "No stay added for tonight": its stay step first (back
    // goes to the start, like any other step).
    if (startAtStay && stayFlow) {
      setStack(stayFlow.unbookedStays?.length
        ? [{ key: 'stays' }]
        : [{ key: 'stay', stay: null, draft: { checkIn: stayFlow.day, destId: stayFlow.destId } }]);
    } else {
      setStack([]);
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const push = (next) => {
    direction.value = 1;
    setStack((s) => [...s, next]);
  };
  const back = () => {
    direction.value = -1;
    setStack((s) => s.slice(0, -1));
  };

  // Stays last: they go in by their nights, not into a part of the day.
  const sortedPlaces = places.slice().sort((a, b) => Number(isStay(a)) - Number(isStay(b)));

  const openDetails = (next, presetSlot) => {
    Haptics.selectionAsync().catch(() => {});
    setOwnTitle('');
    setOwnCat(null);
    setSlot(presetSlot || initialSlot || 'morning');
    setTime(null);
    setPickerOpen(false);
    setNotes('');
    push({ key: 'details', ...next });
  };
  const pickPlace = (p) => openDetails({ place: p });
  // A search result: a saved place opens as itself; anything else opens as
  // a new place, saved to the day's stop when "Add" is tapped.
  const pickFound = (r) => {
    const saved = places.find((p) => p.placeId === r.placeId);
    if (saved) {
      if (isStay(saved) && stayFlow) openStay(stayFlow.stays?.find((x) => x.id === saved.id) || saved);
      else pickPlace(saved);
      return;
    }
    pickPlace({
      id: `found-${r.placeId}`,
      found: true,
      placeId: r.placeId,
      placeName: r.name,
      vicinity: r.secondary || '',
      category: tripCategoryForPlace(r.types || [], r.name),
      destId: searchDest.id,
      destName: searchDest.name,
    });
  };
  const customPlan = () => openDetails({ own: true });
  const pickSuggestion = (qk) => {
    Haptics.selectionAsync().catch(() => {});
    setOwnTitle(qk.title);
    setOwnCat(qk.category);
    if (qk.slot) { setSlot(qk.slot); setTime(null); }
  };

  const openStay = (stay) => {
    setStayExpanded(false);
    openStayStep(stay);
  };
  const openStayStep = (stay) => push({
    key: 'stay',
    stay,
    draft: { checkIn: stayFlow.day, destId: stayFlow.destId },
  });
  const askStay = () => {
    if (stayFlow.unbookedStays?.length) push({ key: 'stays' });
    else openStay(null);
  };

  const ownCategory = ownCat || guessCategory(ownTitle);

  // Added: "✓ Added" on the button for a moment, then the sheet closes.
  const [added, confirmAdded] = useSaveConfirm();
  const finish = () => confirmAdded(() => { setBusy(false); onClose(); });

  const confirm = async () => {
    if (step.key !== 'details' || busy) return;
    const note = notes.trim() || null;
    if (step.place?.found) {
      setBusy(true);
      const ok = await onAddFound(step.place, { slot, notes: note, startTime: time });
      if (ok) finish();
      else setBusy(false);
      return;
    }
    if (step.place) {
      onAddPlace(step.place, { slot, notes: note, startTime: time });
      setBusy(true);
      finish();
      return;
    }
    const t = ownTitle.trim();
    if (!t) return;
    setBusy(true);
    const ok = await onAddCustom({ title: t, category: ownCategory, slot, notes: note, startTime: time });
    if (ok) finish();
    else setBusy(false);
  };

  // A time decides the part of the day; picking another part drops it.
  const pickSlot = (key) => {
    setSlot(key);
    if (time && slotForTime(time) !== key) setTime(null);
    setPickerOpen(false);
  };
  const applyTime = (t) => {
    setTime(t);
    setSlot(slotForTime(t));
  };
  // The time chip opens the wheel, and closes it again (no Done button).
  const openPicker = () => {
    if (pickerOpen) { setPickerOpen(false); return; }
    const start = timeToDate(time || SLOT_START[slot]);
    setDraftTime(start);
    setPickerOpen(true);
    // "Set a time": the time the wheel opens on counts, even if it's not turned.
    if (!time && Platform.OS === 'ios') applyTime(dateToTime(start));
  };

  const placeSub = (p) => {
    const area = areaFromAddress(p.vicinity, p.destName);
    return [
      multiStop ? p.destName : null,
      ratingText(p.rating) || null,
      area && area !== p.destName ? area : null,
    ].filter(Boolean).join(' · ');
  };

  const placeThumb = (p, cat) => {
    const thumb = placePhotoUrl(p.placeId) || normalizePhotoUrl(p.photoUrl);
    return thumb ? (
      <LazyPhoto uri={thumb} style={[styles.placePhoto, { backgroundColor: cat.tint }]} />
    ) : (
      <View style={[styles.placePhoto, styles.iconTile, { backgroundColor: cat.tint }]}>
        <Ionicons name={cat.icon} size={22} color={cat.color} />
      </View>
    );
  };

  const header = (heading, sub, { canGoBack = false } = {}) => (
    <View style={styles.header}>
      {canGoBack && (
        <TouchableOpacity style={styles.close} onPress={back} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}>
          <Ionicons name="chevron-back" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
      )}
      <View style={styles.flex}>
        <Text style={styles.title} numberOfLines={1}>{heading}</Text>
        {!!sub && <Text style={styles.subtitle} numberOfLines={1}>{sub}</Text>}
      </View>
      <TouchableOpacity style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}>
        <Ionicons name="close" size={20} color={COLORS.textPrimary} />
      </TouchableOpacity>
    </View>
  );

  const actionRow = ({ icon, iconColor, tone, heading, sub, onPress, label }) => (
    <TouchableOpacity
      style={[styles.actionRow, tone === 'stay' && styles.actionRowStay]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.actionIcon}>
        <Ionicons name={icon} size={20} color={iconColor} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.actionTitle}>{heading}</Text>
        <Text style={styles.actionSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
    </TouchableOpacity>
  );

  const renderPlace = (p) => {
    const cat = ITINERARY_CATEGORY[placeToItineraryCategory(p.category)] || ITINERARY_CATEGORY.custom;
    const sub = placeSub(p);
    const isStayPlace = cat.key === 'stay' && !!stayFlow;
    return (
      <TouchableOpacity
        key={p.id}
        style={styles.placeRow}
        onPress={() => (isStayPlace
          ? openStay(stayFlow.stays?.find((x) => x.id === p.id) || p)
          : pickPlace(p))}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={isStayPlace ? `Stay at ${p.placeName}: pick the nights` : p.placeName}
      >
        {placeThumb(p, cat)}
        <View style={styles.placeInfo}>
          <Text style={styles.placeName} numberOfLines={1}>{p.placeName}</Text>
          {!!sub && <Text style={styles.placeSub} numberOfLines={1}>{sub}</Text>}
        </View>
        {isStayPlace ? (
          <View style={styles.nightsPill}>
            <Ionicons name="moon" size={13} color={COLORS.accentText} />
            <Text style={styles.nightsPillText}>Nights</Text>
          </View>
        ) : (
          <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
        )}
      </TouchableOpacity>
    );
  };

  // 1. Start: custom on top, then tonight's stay, then saved places.
  const startStep = (
    <>
      {header(title, subtitle)}
      <LazyPhotoArea ref={photos} clip style={styles.flex}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + SIZES.spacing_lg }]}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={32}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onScroll={() => photos.current?.check()}
          onMomentumScrollEnd={() => photos.current?.check()}
        >
          {!!onAddFound && !!searchDest && (
            <View style={styles.search}>
              <PlaceSearchField
                key={visible ? 'open' : 'closed'}
                placeholder={`Search any place in ${searchDest.name}`}
                near={searchNear}
                onSelect={pickFound}
              />
            </View>
          )}
          <View style={styles.tiles}>
            <TouchableOpacity style={styles.tile} onPress={customPlan} activeOpacity={0.85} accessibilityRole="button">
              <View style={styles.tileIcon}>
                <Ionicons name="create-outline" size={20} color={COLORS.primary} />
              </View>
              <Text style={styles.tileTitle}>Custom plan</Text>
              <Text style={styles.tileSub} numberOfLines={1}>Train, dinner, anything</Text>
            </TouchableOpacity>
            {stayFlow?.askTonight && (
              <TouchableOpacity style={[styles.tile, styles.tileNight]} onPress={askStay} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Tonight's stay: where are you staying tonight?">
                {/* A night sky: deep blue, a big faint moon, a few stars. */}
                <LinearGradient
                  colors={['#1B2340', '#2E3A68']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.nightSky}
                  pointerEvents="none"
                />
                <Ionicons name="moon" size={74} color="rgba(255,255,255,0.08)" style={styles.nightMoon} pointerEvents="none" />
                {NIGHT_STARS.map((st, i) => (
                  <View key={i} pointerEvents="none" style={[styles.star, { top: st.top, right: st.right, width: st.size, height: st.size, borderRadius: st.size / 2, opacity: st.o }]} />
                ))}
                <View style={[styles.tileIcon, styles.tileIconNight]}>
                  <Ionicons name="bed" size={20} color="#FFD98A" />
                </View>
                <Text style={[styles.tileTitle, styles.tileTitleNight]}>Tonight's stay</Text>
                <Text style={[styles.tileSub, styles.tileSubNight]} numberOfLines={1}>Not added yet</Text>
              </TouchableOpacity>
            )}
          </View>

          <Text style={styles.label}>Your saved places{places.length ? ` · ${places.length}` : ''}</Text>
          {places.length ? sortedPlaces.map(renderPlace) : (
            <Text style={styles.noMatch}>Everything you saved is already in the plan.</Text>
          )}
        </ScrollView>
      </LazyPhotoArea>
    </>
  );

  // 2. Details, then add.
  let summary = null;
  if (step.key === 'details' && step.place) {
    const p = step.place;
    const cat = ITINERARY_CATEGORY[placeToItineraryCategory(p.category)] || ITINERARY_CATEGORY.custom;
    const sub = placeSub(p);
    summary = (
      <LazyPhotoArea style={styles.summary}>
        {placeThumb(p, cat)}
        <View style={styles.placeInfo}>
          <Text style={styles.placeName} numberOfLines={2}>{p.placeName}</Text>
          {!!sub && <Text style={styles.placeSub} numberOfLines={1}>{sub}</Text>}
          {p.found && (
            <View style={styles.savesTo}>
              <Ionicons name="bookmark-outline" size={12} color={COLORS.accentText} />
              <Text style={styles.savesToText} numberOfLines={1}>Also saved to {p.destName}'s places</Text>
            </View>
          )}
        </View>
      </LazyPhotoArea>
    );
  } else if (step.key === 'details' && step.own) {
    const cat = ITINERARY_CATEGORY[ownCategory] || ITINERARY_CATEGORY.custom;
    summary = (
      <View style={styles.summary}>
        <View style={[styles.ownIcon, { backgroundColor: cat.tint }]}>
          <Ionicons name={cat.icon} size={20} color={cat.color} />
        </View>
        <TextInput
          style={[styles.input, styles.titleInput]}
          value={ownTitle}
          onChangeText={(t) => { setOwnTitle(t); setOwnCat(null); }}
          placeholder="What is it? e.g. Train to Osaka"
          placeholderTextColor={COLORS.textMuted}
          maxLength={120}
          returnKeyType="done"
          accessibilityLabel="Title"
        />
      </View>
    );
    summary = (
      <>
        {summary}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.suggestions} keyboardShouldPersistTaps="handled">
          {QUICK.map((qk) => {
            const c = ITINERARY_CATEGORY[qk.category];
            const on = ownTitle === qk.title;
            return (
              <TouchableOpacity
                key={qk.title}
                style={[styles.chip, on && styles.chipOn]}
                onPress={() => pickSuggestion(qk)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <Ionicons name={qk.icon || c.icon} size={15} color={on ? COLORS.white : c.color} />
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{qk.title}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </>
    );
  }

  const canAdd = step.key === 'details' && (!!step.place || !!ownTitle.trim()) && !busy;

  const detailsStep = (
    <>
      {header(title, subtitle, { canGoBack: true })}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {summary}

        <Text style={styles.label}>When</Text>
        <View style={styles.slots}>
          {DAY_SLOTS.map((s) => {
            const on = s.key === slot;
            return (
              <TouchableOpacity
                key={s.key}
                style={[styles.slot, on && styles.slotOn]}
                onPress={() => pickSlot(s.key)}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={s.label}
              >
                <Ionicons name={s.icon} size={18} color={on ? COLORS.white : COLORS.primaryLight} />
                <Text style={[styles.slotText, on && styles.slotTextOn]} numberOfLines={1}>{s.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.label}>Time · optional</Text>
        <View style={styles.quickWrap}>
          {time ? (
            <>
              <TouchableOpacity style={[styles.chip, styles.chipOn]} onPress={openPicker} activeOpacity={0.85} accessibilityLabel={`Time ${timeLabel(time)}. Tap to change.`}>
                <Ionicons name="time" size={16} color={COLORS.white} />
                <Text style={[styles.chipText, styles.chipTextOn]}>{timeLabel(time)}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.chip} onPress={() => { setTime(null); setPickerOpen(false); }} activeOpacity={0.85} accessibilityLabel="Clear time">
                <Ionicons name="close" size={16} color={COLORS.textSecondary} />
                <Text style={styles.chipText}>No set time</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity style={styles.chip} onPress={openPicker} activeOpacity={0.85}>
              <Ionicons name="time-outline" size={16} color={COLORS.textSecondary} />
              <Text style={styles.chipText}>Set a time</Text>
            </TouchableOpacity>
          )}
        </View>
        {pickerOpen && Platform.OS === 'ios' && (
          <View style={styles.pickerBox}>
            <DateTimePicker
              value={draftTime}
              mode="time"
              display="spinner"
              minuteInterval={5}
              is24Hour
              locale="en_GB"
              // The time is taken as you turn the wheel: nothing to confirm,
              // and tapping Add with the wheel still open keeps it.
              onChange={(_, date) => { if (date) { setDraftTime(date); applyTime(dateToTime(date)); } }}
              style={styles.picker}
            />
            <TouchableOpacity
              style={styles.pickerDone}
              onPress={() => setPickerOpen(false)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Done, ${timeLabel(dateToTime(draftTime))}`}
            >
              <Ionicons name="checkmark" size={17} color={COLORS.white} />
              <Text style={styles.pickerDoneText}>Done</Text>
            </TouchableOpacity>
          </View>
        )}
        {pickerOpen && Platform.OS === 'android' && (
          <DateTimePicker
            value={draftTime}
            mode="time"
            display="default"
            minuteInterval={5}
            is24Hour
            onChange={(event, date) => {
              setPickerOpen(false);
              if (event.type === 'set' && date) applyTime(dateToTime(date));
            }}
          />
        )}

        <Text style={styles.label}>Note</Text>
        <TextInput
          style={[styles.input, styles.noteInput]}
          value={notes}
          onChangeText={setNotes}
          placeholder="Optional, e.g. booking ref, meeting point"
          placeholderTextColor={COLORS.textMuted}
          multiline
          maxLength={500}
          accessibilityLabel="Note"
        />
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: (keyboardHeight ? 0 : insets.bottom) + SIZES.spacing_base }]}>
        <WhyDisabled reason={!busy && !step.place && !ownTitle.trim() ? 'Say what it is first, e.g. Train to Osaka' : null} label={title}>
          <TouchableOpacity
            style={[styles.addButton, !canAdd && !added && styles.addButtonOff, added && styles.addButtonDone]}
            onPress={confirm}
            disabled={!canAdd}
            activeOpacity={0.9}
            accessibilityRole="button"
          >
            <SaveLabel saving={busy} saved={added} label={title} savedLabel="Added" textStyle={styles.addButtonText} />
          </TouchableOpacity>
        </WhyDisabled>
      </View>
    </>
  );

  // Stays: the saved ones without nights, or a new one.
  const staysStep = stayFlow ? (
    <>
      {header('Staying tonight', subtitle, { canGoBack: true })}
      <ScrollView style={styles.flex} contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + SIZES.spacing_lg }]}>
        <Text style={styles.label}>Your saved stays</Text>
        {(stayFlow.unbookedStays || []).map((st) => (
          <TouchableOpacity
            key={st.id}
            style={styles.placeRow}
            onPress={() => openStay(st)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Stay at ${st.placeName}: pick the nights`}
          >
            <View style={[styles.placePhoto, styles.iconTile, { backgroundColor: '#FDEFEA' }]}>
              <Ionicons name="bed" size={22} color={COLORS.accentText} />
            </View>
            <View style={styles.placeInfo}>
              <Text style={styles.placeName} numberOfLines={1}>{st.placeName}</Text>
              {!!st.destName && <Text style={styles.placeSub} numberOfLines={1}>{st.destName}</Text>}
            </View>
            <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
          </TouchableOpacity>
        ))}
        <Text style={styles.label}>Somewhere else</Text>
        {actionRow({
          icon: 'add',
          iconColor: COLORS.primary,
          heading: 'New stay',
          sub: 'A hotel, Airbnb, a friend’s place…',
          onPress: () => openStay(null),
          label: 'New stay',
        })}
      </ScrollView>
    </>
  ) : null;

  const stayStep = step.key === 'stay' ? (
    <StayForm
      active
      embedded
      trip={stayFlow.trip}
      sortedDests={stayFlow.sortedDests}
      stay={step.stay}
      draft={step.draft}
      canEdit={stayFlow.canEdit}
      onSaved={stayFlow.onSaved}
      onClose={onClose}
      onBack={back}
      onExpandedChange={setStayExpanded}
    />
  ) : null;

  const pages = { start: startStep, details: detailsStep, stays: staysStep, stay: stayStep };

  return (
    <SheetModal
      visible={visible}
      onRequestClose={stack.length ? back : onClose}
      style={styles.backdrop}
      keyboardBehavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TouchableOpacity style={[styles.flex, { minHeight: insets.top + SIZES.spacing_sm }]} activeOpacity={1} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View style={[styles.sheet, sheetStyle, { marginBottom: androidKeyboard }]}>
        <View style={styles.grabber} />
        <StepPager stepKey={`${stack.length}-${step.key}`} direction={direction}>
          {pages[step.key]}
        </StepPager>
      </Animated.View>
    </SheetModal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(16, 24, 32, 0.45)',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  sheet: {
    flexShrink: 1, // the keyboard up: shorter, never past the top
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: SIZES.spacing_sm,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    marginBottom: SIZES.spacing_md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_md,
  },
  title: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  subtitle: {
    marginTop: 2,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.cardBackground,
  },
  slots: {
    flexDirection: 'row',
    gap: 6,
  },
  slot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 58,
    borderRadius: 16,
    backgroundColor: COLORS.cardBackground,
  },
  slotOn: {
    backgroundColor: COLORS.primaryLight,
  },
  slotText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  slotTextOn: {
    color: COLORS.white,
  },
  listContent: {
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_sm,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 72,
    paddingVertical: SIZES.spacing_sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  placePhoto: {
    width: 56,
    height: 56,
    borderRadius: 14,
  },
  iconTile: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeInfo: {
    flex: 1,
    minWidth: 0,
  },
  placeName: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  placeSub: {
    marginTop: 3,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  nightsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 34,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  nightsPillText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  noMatch: {
    marginTop: SIZES.spacing_lg,
    textAlign: 'center',
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  input: {
    flex: 1,
    paddingVertical: SIZES.spacing_sm,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  label: {
    marginTop: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  chipText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  quickWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
  },
  ownIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_sm,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.cardBackground,
  },
  titleInput: {
    minHeight: 46,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.surface,
    fontFamily: 'Poppins_600SemiBold',
  },
  noteInput: {
    flex: 0,
    minHeight: 72,
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    textAlignVertical: 'top',
  },
  footer: {
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_md,
  },
  addButtonDone: {
    backgroundColor: COLORS.success,
  },
  addButton: {
    minHeight: 52,
    borderRadius: SIZES.radius_full,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.accentDeep,
  },
  addButtonOff: {
    opacity: 0.5,
  },
  addButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  chipOn: {
    backgroundColor: COLORS.primaryFill,
    borderColor: COLORS.primary,
  },
  chipTextOn: {
    color: COLORS.white,
  },
  // Under the wheel: folds it away (the time is already set as it turns).
  pickerDone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: SIZES.spacing_lg,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.primaryFill,
  },
  pickerDoneText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  pickerBox: {
    marginTop: SIZES.spacing_sm,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.cardBackground,
    paddingBottom: SIZES.spacing_sm,
    alignItems: 'center',
  },
  picker: {
    height: 160,
    alignSelf: 'stretch',
  },

  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    borderWidth: 1.5,
    borderColor: COLORS.primaryLight,
    backgroundColor: COLORS.surface,
  },
  actionRowStay: {
    borderColor: 'transparent',
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  actionIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.cardBackground,
  },
  actionTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  actionSub: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  tiles: {
    flexDirection: 'row',
    gap: SIZES.spacing_md,
  },
  search: {
    marginBottom: SIZES.spacing_md,
  },
  savesTo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  savesToText: {
    flexShrink: 1,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  tile: {
    flex: 1,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  tileNight: {
    overflow: 'hidden',
    borderColor: 'transparent',
    backgroundColor: '#1B2340',
  },
  nightSky: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  nightMoon: {
    position: 'absolute',
    right: -14,
    bottom: -18,
  },
  star: {
    position: 'absolute',
    backgroundColor: COLORS.surface,
  },
  tileIconNight: {
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  tileTitleNight: {
    color: COLORS.white,
  },
  tileSubNight: {
    color: 'rgba(255,255,255,0.7)',
  },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SIZES.spacing_sm,
    backgroundColor: COLORS.cardBackground,
  },
  tileTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  tileSub: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  suggestions: {
    gap: SIZES.spacing_sm,
    paddingTop: SIZES.spacing_md,
  },
}));
