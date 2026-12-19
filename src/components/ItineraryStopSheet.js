import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Platform,
  Linking,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import SheetModal from './SheetModal';
import Image from './PlaceImage';
import BookTicketsChip from './BookTicketsChip';
import { SaveLabel, useSaveConfirm } from './Motion';
import { SLOT_START } from './ItineraryAddSheet';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import {
  ITINERARY_CATEGORIES,
  ITINERARY_CATEGORY,
  DAY_SLOTS,
  slotOf,
  timeLabel,
  timeToMinutes,
  minutesToTime,
  dayLabel,
  dateOf,
  weekdayOf,
} from '../utils/itinerary';

const hasTime = (t) => timeToMinutes(t) != null;

/** "19:30" -> a Date today at 19:30 (for the time picker). */
function timeToDate(time) {
  const d = new Date();
  const m = timeToMinutes(time) ?? 9 * 60;
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return d;
}

/**
 * A stop, opened from the plan: part of the day, an optional fixed time, a
 * note, title and type (own entries only), another day, remove.
 *
 * Every change saves as it's made; a note or title being typed saves when the
 * sheet closes.
 *
 * @param {object|null} item     the stop (null: closed)
 * @param {number|null} number   its number on the map
 * @param {string|null} photo    the saved place's photo
 * @param {{ latitude, longitude, placeId?, name }|null} place  for directions / tickets
 * @param {object[]} days        the trip's days ({ day, index })
 * @param {number} currentDay
 */
export default function ItineraryStopSheet({
  item,
  number,
  photo,
  place,
  days,
  currentDay,
  onSlot,
  onTime,
  onClearTime,
  onSave,
  onMoveDay,
  onRemove,
  onClose,
}) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const visible = !!item;
  const [notes, setNotes] = useState('');
  const [title, setTitle] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftTime, setDraftTime] = useState(() => timeToDate(null));
  // A time turned on the wheel saves itself a moment after it stops (or on
  // closing the sheet): nothing to press.
  const pendingTime = useRef(null);
  const timeTimer = useRef(null);
  useEffect(() => () => clearTimeout(timeTimer.current), []);
  const shownId = useRef(null);
  // Something changed since it opened: the ✕ becomes Save (with a tick).
  const [touched, setTouched] = useState(false);
  const [saved, confirmSaved] = useSaveConfirm();

  // Fill the boxes when a different stop opens.
  useEffect(() => {
    if (!item || shownId.current === item.id) return;
    shownId.current = item.id;
    setNotes(item.notes || '');
    setTitle(item.title || '');
    setPickerOpen(false);
    // No time yet: the wheel opens at the start of its part of the day.
    setDraftTime(timeToDate(item.startTime || SLOT_START[slotOf(item)]));
    setTouched(false);
  }, [item]);
  useEffect(() => { if (!visible) shownId.current = null; }, [visible]);

  if (!item) {
    return <SheetModal visible={false} onRequestClose={onClose} style={styles.backdrop}>{null}</SheetModal>;
  }

  const cat = ITINERARY_CATEGORY[item.category] || ITINERARY_CATEGORY.custom;
  const isCustom = !item.tripPlaceId;
  const slot = slotOf(item);
  const toTime = (date) => minutesToTime(date.getHours() * 60 + date.getMinutes());

  // Typed text is saved on the way out.
  const flush = () => {
    if ((item.notes || '') !== notes.trim()) onSave(item, { notes: notes.trim() });
    const t = title.trim();
    if (isCustom && t && t !== item.title) onSave(item, { title: t });
  };
  const saveTime = () => {
    clearTimeout(timeTimer.current);
    const t = pendingTime.current;
    pendingTime.current = null;
    if (t && t !== item.startTime) onTime(item, t);
  };
  const close = () => { saveTime(); flush(); onClose(); };
  const changed = touched
    || (item.notes || '') !== notes.trim()
    || (isCustom && !!title.trim() && title.trim() !== item.title);
  // Save: everything is kept as you go; this says so, then closes.
  const saveAndClose = () => {
    if (saved) return;
    saveTime();
    flush();
    confirmSaved(onClose);
  };

  const directions = () => {
    if (!place) return;
    const q = `${place.latitude},${place.longitude}`;
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${q}`
      + `${place.placeId ? `&destination_place_id=${encodeURIComponent(place.placeId)}` : ''}`).catch(() => {});
  };

  return (
    <SheetModal
      visible={visible}
      onRequestClose={close}
      style={styles.backdrop}
      keyboardBehavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TouchableOpacity style={[styles.flex, { minHeight: insets.top + SIZES.spacing_sm }]} activeOpacity={1} onPress={close} accessibilityLabel="Close" />
      <View style={[styles.sheet, { maxHeight: Math.round(height * 0.9) }]}>
        <View style={styles.grabber} />
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + SIZES.spacing_lg }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* What it is */}
          <View style={styles.head}>
            {photo ? (
              <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" cachePolicy="memory-disk" />
            ) : (
              <View style={[styles.photo, styles.iconTile, { backgroundColor: cat.tint }]}>
                <Ionicons name={cat.icon} size={26} color={cat.color} />
              </View>
            )}
            <View style={styles.flex}>
              <Text style={[styles.kicker, { color: cat.color }]} numberOfLines={1}>
                {[number ? `Stop ${number}` : null, cat.label].filter(Boolean).join(' · ')}
              </Text>
              {isCustom ? (
                <TextInput
                  style={styles.titleInput}
                  value={title}
                  onChangeText={setTitle}
                  onEndEditing={() => {
                    const t = title.trim();
                    if (t && t !== item.title) onSave(item, { title: t });
                    else setTitle(item.title);
                  }}
                  returnKeyType="done"
                  maxLength={120}
                  accessibilityLabel="Title"
                />
              ) : (
                <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
              )}
            </View>
            {changed || saved ? (
              <TouchableOpacity
                style={[styles.saveButton, saved && styles.saveButtonDone]}
                onPress={saveAndClose}
                activeOpacity={0.9}
                accessibilityRole="button"
                accessibilityLabel="Save and close"
              >
                <SaveLabel saving={false} saved={saved} label="Save" textStyle={styles.saveText} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.close} onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={20} color={COLORS.textPrimary} />
              </TouchableOpacity>
            )}
          </View>

          {place && (
            <View style={styles.quickRow}>
              <TouchableOpacity style={styles.quickButton} onPress={directions} activeOpacity={0.85} accessibilityRole="button">
                <Ionicons name="navigate-outline" size={17} color={COLORS.primary} />
                <Text style={styles.quickText}>Directions</Text>
              </TouchableOpacity>
              {item.category === 'activity' && (
                <BookTicketsChip name={place.name || item.title} lat={place.latitude} lng={place.longitude} />
              )}
            </View>
          )}

          {/* When */}
          <Text style={styles.label}>Part of the day</Text>
          <View style={styles.slots}>
            {DAY_SLOTS.map((sl) => {
              const on = sl.key === slot;
              return (
                <TouchableOpacity
                  key={sl.key}
                  style={[styles.slot, on && styles.slotOn]}
                  onPress={() => { if (!on) { setTouched(true); onSlot(item, sl.key); } }}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={sl.label}
                >
                  <Ionicons name={sl.icon} size={18} color={on ? COLORS.white : COLORS.primaryLight} />
                  <Text style={[styles.slotText, on && styles.slotTextOn]} numberOfLines={1}>{sl.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.label}>Time · only if it's fixed</Text>
          <View style={styles.chips}>
            {hasTime(item.startTime) ? (
              <>
                <TouchableOpacity style={[styles.chip, styles.chipOn]} onPress={() => setPickerOpen((o) => !o)} activeOpacity={0.85} accessibilityLabel={`Time ${timeLabel(item.startTime)}. Tap to ${pickerOpen ? 'close' : 'change'}.`}>
                  <Ionicons name="time" size={16} color={COLORS.white} />
                  <Text style={[styles.chipText, styles.chipTextOn]}>{timeLabel(item.startTime)}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.chip} onPress={() => { setTouched(true); setPickerOpen(false); onClearTime(item); }} activeOpacity={0.85} accessibilityLabel="Clear time">
                  <Ionicons name="close" size={16} color={COLORS.textSecondary} />
                  <Text style={styles.chipText}>No set time</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={styles.chip}
                onPress={() => {
                  if (pickerOpen) { setPickerOpen(false); return; }
                  setPickerOpen(true);
                  // "Set a time": the time the wheel opens on counts, even unturned.
                  if (Platform.OS === 'ios') {
                    setTouched(true);
                    pendingTime.current = toTime(draftTime);
                    clearTimeout(timeTimer.current);
                    timeTimer.current = setTimeout(saveTime, 900);
                  }
                }}
                activeOpacity={0.85}
              >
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
                onChange={(_, date) => {
                  if (!date) return;
                  setTouched(true);
                  setDraftTime(date);
                  pendingTime.current = toTime(date);
                  clearTimeout(timeTimer.current);
                  timeTimer.current = setTimeout(saveTime, 900);
                }}
                style={styles.picker}
              />
              <TouchableOpacity
                style={styles.pickerDone}
                onPress={() => { setPickerOpen(false); saveTime(); }}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Done, ${timeLabel(toTime(draftTime))}`}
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
                if (event.type === 'set' && date) { setTouched(true); onTime(item, toTime(date)); }
              }}
            />
          )}

          {isCustom && (
            <>
              <Text style={styles.label}>Type</Text>
              <View style={styles.chips}>
                {ITINERARY_CATEGORIES.map((c) => {
                  const on = c.key === item.category;
                  return (
                    <TouchableOpacity
                      key={c.key}
                      style={[styles.chip, on && { backgroundColor: c.color, borderColor: c.color }]}
                      onPress={() => { if (!on) { setTouched(true); onSave(item, { category: c.key }); } }}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                    >
                      <Ionicons name={c.icon} size={15} color={on ? COLORS.white : c.color} />
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          )}

          <Text style={styles.label}>Note</Text>
          <TextInput
            style={styles.notes}
            value={notes}
            onChangeText={setNotes}
            onEndEditing={() => { if ((item.notes || '') !== notes.trim()) onSave(item, { notes: notes.trim() }); }}
            placeholder="Tickets, booking number, who's going…"
            placeholderTextColor={COLORS.textMuted}
            multiline
            maxLength={500}
            accessibilityLabel="Note"
          />

          {days.length > 1 && (
            <>
              <Text style={styles.label}>Move to another day</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.dayRow}
                keyboardShouldPersistTaps="handled"
              >
                {days.filter((d) => d.day !== currentDay).map((d) => (
                  <TouchableOpacity
                    key={d.day}
                    style={styles.dayChip}
                    onPress={() => { flush(); onMoveDay(item, d.day); }}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`Move to day ${d.index + 1}, ${dayLabel(d.day)}`}
                  >
                    <Text style={styles.dayChipNo}>Day {d.index + 1}</Text>
                    <Text style={styles.dayChipDate}>{weekdayOf(d.day)} {dateOf(d.day)}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </>
          )}

          <TouchableOpacity style={styles.remove} onPress={() => onRemove(item)} activeOpacity={0.8} accessibilityRole="button">
            <Ionicons name="trash-outline" size={18} color={COLORS.error} />
            <Text style={styles.removeText}>Remove from plan</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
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
  content: {
    paddingHorizontal: SIZES.spacing_lg,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
  },
  photo: {
    width: 64,
    height: 64,
    borderRadius: 16,
  },
  iconTile: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  kicker: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
  },
  title: {
    marginTop: 2,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  titleInput: {
    marginTop: 4,
    paddingVertical: 8,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: 12,
    backgroundColor: COLORS.cardBackground,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  saveButton: {
    alignSelf: 'flex-start',
    height: 36,
    // Wide enough for "✓ Saved" too (it sits over the same button).
    width: 104,
    borderRadius: 18,
    backgroundColor: COLORS.accentDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDone: {
    backgroundColor: COLORS.success,
  },
  saveText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  close: {
    alignSelf: 'flex-start',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.backgroundWarm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_md,
  },
  quickButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
  },
  quickText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
    textAlignVertical: 'center',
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
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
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
  chipOn: {
    backgroundColor: COLORS.primaryFill,
    borderColor: COLORS.primary,
  },
  chipText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
    textAlignVertical: 'center',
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

  notes: {
    minHeight: 80,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.cardBackground,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    textAlignVertical: 'top',
    includeFontPadding: false,
  },
  dayRow: {
    gap: SIZES.spacing_sm,
  },
  dayChip: {
    minWidth: 76,
    alignItems: 'center',
    paddingVertical: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  dayChipNo: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  dayChipDate: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  remove: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
    marginTop: SIZES.spacing_xl,
    borderRadius: SIZES.radius_full,
    backgroundColor: isDark ? '#3A2119' : '#FDF1F0',
  },
  removeText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.error,
    includeFontPadding: false,
  },
}));
