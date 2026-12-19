import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Platform,
  Linking,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import SheetModal from './SheetModal';
import { SaveLabel, useSaveConfirm, useShake } from './Motion';
import Reanimated from 'react-native-reanimated';
import GoogleMapsLogo from './GoogleMapsLogo';
import { SIZES, PALETTE } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { addCustomStay, updateStay, removeTripPlace, AuthRequiredError } from '../services';
import { searchAnyPlace } from '../services/placesService';
import { tripDays, stopForDay, isoToDay, dayToIso, dayLabel } from '../utils/itinerary';
import { stayNights } from '../utils/stays';


function errorText(e) {
  if (e instanceof AuthRequiredError) return 'Sign in to edit this trip.';
  return e?.message || 'Something went wrong. Please try again.';
}

/**
 * A stay: where you sleep, which nights, and the booking. Short by default:
 * a name and the nights (filled in from the night you came from); the
 * address open only when tapped. (Booking details aren't asked for now.)
 *
 *  - New ("Add a stay"): made by hand, for anything Google doesn't list (an
 *    Airbnb, a friend's flat). Its stop follows from the check-in day.
 *    Pasting a booking link into the name moves it to the booking.
 *  - A saved hotel: its nights and booking (name and address are Google's).
 *  - With nights, the itinerary gets "Check in" / "Check out" entries and
 *    "Tonight" on the nights in between (the server keeps those in step).
 *  - Viewers see what's filled in, without editing.
 *
 * @param {boolean} visible
 * @param {object} trip
 * @param {object[]} sortedDests
 * @param {object|null} stay     a saved stay ({ ...place, destId }) to edit; null: new
 * @param {{ checkIn?: number, destId?: string }} [draft]  a new one's starting night / stop
 * @param {boolean} canEdit
 * @param {(saved) => void} onSaved    after a save or removal (reload the trip)
 * @param {() => void} onClose
 */
export default function StaySheet({ visible, trip, sortedDests, stay = null, draft = null, canEdit, onSaved, onClose }) {
  const styles = useStyles();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return (
    <SheetModal
      visible={visible}
      onRequestClose={onClose}
      style={styles.backdrop}
      keyboardBehavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TouchableOpacity style={[styles.flex, { minHeight: insets.top + SIZES.spacing_sm }]} activeOpacity={1} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { maxHeight: Math.round(height * 0.92) }]}>
        <View style={styles.grabber} />
        <StayForm
          active={visible}
          trip={trip}
          sortedDests={sortedDests}
          stay={stay}
          draft={draft}
          canEdit={canEdit}
          onSaved={onSaved}
          onClose={onClose}
        />
      </View>
    </SheetModal>
  );
}

/**
 * The stay form itself (header, fields, save), without a sheet around it:
 * StaySheet wraps it, and the itinerary's add sheet shows it as a step.
 *
 * @param {boolean} active      fills in when this turns true
 * @param {() => void} [onBack] shows a back arrow in the header
 * @param {(open: boolean) => void} [onExpandedChange]  a folded part (nights,
 *   address, booking) opened or closed: the sheet around it can make room
 * @param {boolean} [embedded]  inside a sheet of fixed height: scroll fills it;
 *   the keyboard doesn't open by itself (it would cut into the step's slide)
 * (the rest as StaySheet)
 */
export function StayForm({ active, trip, sortedDests, stay = null, draft = null, canEdit, onSaved, onClose, onBack, onExpandedChange, embedded = false }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const visible = active;
  const days = useMemo(() => tripDays(trip, sortedDests), [trip, sortedDests]);
  const isNew = !stay;
  const isCustom = isNew || !!stay?.isCustom;
  const readOnly = !canEdit;

  const [name, setName] = useState('');
  const [destId, setDestId] = useState(null);
  const [placeId, setPlaceId] = useState('');
  const [placeLabel, setPlaceLabel] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [hasNights, setHasNights] = useState(true);
  const [checkIn, setCheckIn] = useState(null);
  const [checkOut, setCheckOut] = useState(null);
  const [checkInTime, setCheckInTime] = useState(null);
  const [checkOutTime, setCheckOutTime] = useState(null);
  const [bookingUrl, setBookingUrl] = useState('');
  const [code, setCode] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, confirmDone] = useSaveConfirm(); // "✓ Saved", then close
  const [nameShake, shakeName] = useShake();
  const [errorShake, shakeError] = useShake();
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  // Folded parts: open only when tapped (or already filled in).
  const [nightsOpen, setNightsOpen] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  const searchTimer = useRef(null);

  const expanded = nightsOpen || addressOpen;
  useEffect(() => { onExpandedChange?.(expanded); }, [expanded]); // eslint-disable-line react-hooks/exhaustive-deps

  // An opened part's title row: tap to fold it away again.
  const foldHead = (label, onHide) => (
    <TouchableOpacity style={styles.foldHead} onPress={onHide} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`Hide ${label}`}>
      <Text style={styles.foldTitle}>{label}</Text>
      <Text style={styles.hideText}>Hide</Text>
      <Ionicons name="chevron-up" size={16} color={COLORS.textMuted} />
    </TouchableOpacity>
  );

  const firstDay = days[0]?.day ?? null;
  const lastDay = days[days.length - 1]?.day ?? null;

  /** Leaving day for nights from `day`: the end of that stop, else the next day. */
  const defaultCheckOut = (day) => {
    const stop = stopForDay(day, sortedDests);
    const end = isoToDay(stop?.endDate);
    if (end != null && end > day) return end;
    if (lastDay != null && lastDay > day) return lastDay;
    return day + 1;
  };

  // Fill in when it opens.
  useEffect(() => {
    if (!visible) return;
    const nights = stay ? stayNights(stay) : null;
    const start = nights?.from ?? draft?.checkIn ?? firstDay;
    setName(stay?.placeName || '');
    setDestId(stay?.destId || draft?.destId || (start != null ? stopForDay(start, sortedDests)?.id : null) || sortedDests[0]?.id || null);
    setPlaceId(stay?.placeId || '');
    setPlaceLabel('');
    setQuery('');
    setResults([]);
    setHasNights(stay ? !!nights : start != null);
    setCheckIn(start);
    setCheckOut(nights?.to ?? (start != null ? defaultCheckOut(start) : null));
    setCheckInTime(stay?.checkInTime || null);
    setCheckOutTime(stay?.checkOutTime || null);
    setBookingUrl(stay?.bookingUrl || '');
    setCode(stay?.confirmationCode || '');
    setNotes(stay?.notes || '');
    setSaving(false);
    setError('');
    setConfirmRemove(false);
    setNightsOpen(false);
    setAddressOpen(false);
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // Address search, near the stop (as you type, a moment after you stop).
  // A new stay belongs to the stop of its first night.
  const stopId = isNew
    ? ((hasNights && checkIn != null ? stopForDay(checkIn, sortedDests)?.id : null) || destId)
    : destId;
  const dest = sortedDests.find((d) => d.id === stopId);
  useEffect(() => {
    clearTimeout(searchTimer.current);
    const q = query.trim();
    if (q.length < 3) { setResults([]); setSearching(false); return undefined; }
    setSearching(true);
    searchTimer.current = setTimeout(async () => {
      const near = Number.isFinite(dest?.latitude) && Number.isFinite(dest?.longitude)
        ? { lat: dest.latitude, lng: dest.longitude, radius: 80000 }
        : null;
      const list = await searchAnyPlace(q, { near });
      setResults(list.slice(0, 5));
      setSearching(false);
    }, 400);
    return () => clearTimeout(searchTimer.current);
  }, [query, stopId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Days to leave on: after check-in, up to the day after the trip.
  const checkOutDays = useMemo(() => {
    if (checkIn == null || lastDay == null) return [];
    const out = [];
    for (let d = checkIn + 1; d <= Math.max(lastDay, checkIn + 1); d += 1) out.push(d);
    return out;
  }, [checkIn, lastDay]);
  const nights = hasNights && checkIn != null && checkOut != null ? checkOut - checkIn : 0;
  const validLink = /^https?:\/\/\S+$/i.test(bookingUrl.trim());

  // A pasted booking link goes to the booking, with a name to start from.
  const changeName = (text) => {
    const link = text.trim();
    if (/^https?:\/\/\S+$/i.test(link)) {
      setBookingUrl(link);
      setName(/airbnb\./i.test(link) ? 'Airbnb stay' : /booking\.com/i.test(link) ? 'Booking.com stay' : '');
      return;
    }
    setName(text);
  };

  const pickCheckIn = (day) => {
    setCheckIn(day);
    if (checkOut == null || checkOut <= day) setCheckOut(defaultCheckOut(day));
  };

  const save = async () => {
    if (saving) return;
    if (isCustom && !name.trim()) { setError('Give the stay a name, like "Airbnb in Shibuya".'); shakeName(); return; }
    if (bookingUrl.trim() && !validLink) { setError('The booking link should start with https://'); shakeError(); return; }
    setSaving(true);
    setError('');
    const body = {
      placeName: name,
      placeId,
      checkIn: hasNights && checkIn != null ? dayToIso(checkIn) : null,
      checkOut: hasNights && checkOut != null ? dayToIso(checkOut) : null,
      checkInTime: hasNights ? checkInTime : null,
      checkOutTime: hasNights ? checkOutTime : null,
      bookingUrl,
      confirmationCode: code,
      notes,
    };
    try {
      const saved = isNew
        ? await addCustomStay(trip.id, stopId, body)
        : await updateStay(stay.id, body);
      onSaved?.(saved);
      confirmDone(() => { setSaving(false); onClose(); });
    } catch (e) {
      setError(errorText(e));
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirmRemove) { setConfirmRemove(true); return; }
    setSaving(true);
    try {
      await removeTripPlace(stay.id);
      onSaved?.(null);
      onClose();
    } catch (e) {
      setError(errorText(e));
      setSaving(false);
    }
  };

  const title = isNew ? 'Add a stay' : (isCustom && !readOnly ? 'Your stay' : stay?.placeName);

  const dayChips = (list, value, onPick) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayRow} keyboardShouldPersistTaps="handled">
      {list.map((day) => {
        const on = day === value;
        const after = lastDay != null && day > lastDay;
        return (
          <TouchableOpacity
            key={day}
            style={[styles.dayChip, on && styles.dayChipOn]}
            onPress={() => onPick(day)}
            disabled={readOnly}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={dayLabel(day)}
          >
            <Text style={[styles.dayChipTop, on && styles.chipTextOn]}>{after ? 'After trip' : `Day ${day - firstDay + 1}`}</Text>
            <Text style={[styles.dayChipDate, on && styles.chipTextOn]}>{dayLabel(day)}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );

  const saveButton = readOnly ? null : (
    <TouchableOpacity
      style={[styles.save, embedded && styles.saveDocked, saving && !done && styles.saveBusy, done && styles.saveDone]}
      onPress={save}
      disabled={saving || done}
      activeOpacity={0.9}
      accessibilityRole="button"
    >
      <SaveLabel
        saving={saving}
        saved={done}
        label={isNew ? 'Add stay' : 'Save'}
        savedLabel={isNew ? 'Added' : 'Saved'}
        textStyle={styles.saveText}
      />
    </TouchableOpacity>
  );

  return (
      <>
        <View style={styles.header}>
          {onBack && (
            <TouchableOpacity style={styles.close} onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={20} color={COLORS.textPrimary} />
            </TouchableOpacity>
          )}
          {!embedded && (
            <View style={styles.headIcon}>
              <Ionicons name="bed" size={20} color={PALETTE.orangeDeep} />
            </View>
          )}
          <View style={styles.flex}>
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            {/* Embedded: the nights line just below says it. */}
            {!embedded && (
              <Text style={styles.subtitle} numberOfLines={1}>
                {nights ? `${nights} ${nights === 1 ? 'night' : 'nights'} · ${dayLabel(checkIn)} → ${dayLabel(checkOut)}` : 'No nights set'}
              </Text>
            )}
          </View>
          <TouchableOpacity style={styles.close} onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={embedded ? styles.flex : undefined}
          contentContainerStyle={[styles.content, embedded && styles.contentEmbedded, { paddingBottom: (embedded ? 0 : insets.bottom) + SIZES.spacing_lg }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Name (stays made by hand) */}
          {isCustom && !readOnly && (
            <Reanimated.View style={nameShake}>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={changeName}
                placeholder="Name, e.g. Airbnb in Shibuya"
                placeholderTextColor={COLORS.textMuted}
                maxLength={1000}
                autoFocus={isNew && !embedded}
                returnKeyType="done"
              />
            </Reanimated.View>
          )}

          {/* Nights: one line, the day pickers when tapped */}
          {days.length > 0 && (hasNights || !readOnly) && (
            <TouchableOpacity
              style={styles.nightsLine}
              onPress={() => { if (!readOnly) setNightsOpen((o) => !o); }}
              disabled={readOnly}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityState={{ expanded: nightsOpen }}
            >
              <Ionicons name="moon" size={18} color={COLORS.accentText} />
              <View style={styles.flex}>
                {hasNights && checkIn != null && checkOut != null ? (
                  <>
                    <Text style={styles.nightsDates} numberOfLines={1}>
                      {dayLabel(checkIn)}  →  {dayLabel(checkOut)}
                    </Text>
                    <Text style={styles.nightsCount}>
                      {nights} {nights === 1 ? 'night' : 'nights'}
                      {checkInTime || checkOutTime ? `  ·  in ${checkInTime || '–'}, out ${checkOutTime || '–'}` : ''}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.nightsDates}>No dates yet · pick the nights</Text>
                )}
              </View>
              {!readOnly && (
                <Text style={styles.link}>{nightsOpen ? 'Done' : 'Change'}</Text>
              )}
            </TouchableOpacity>
          )}
          {!days.length && <Text style={styles.help}>Set the trip's dates to pick nights.</Text>}
          {nightsOpen && !readOnly && (
            <View style={styles.fold}>
              <Text style={styles.subLabel}>Check in</Text>
              {dayChips(days.map((d) => d.day), hasNights ? checkIn : null, (d) => { setHasNights(true); pickCheckIn(d); })}
              <Text style={styles.subLabel}>Check out</Text>
              {dayChips(checkOutDays, hasNights ? checkOut : null, (d) => { setHasNights(true); setCheckOut(d); })}
              {hasNights && (
                <TouchableOpacity onPress={() => { setHasNights(false); setNightsOpen(false); }} hitSlop={8} style={styles.noDates}>
                  <Text style={styles.linkMuted}>I don't know the dates yet</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Address (stays made by hand): for the map and directions */}
          {isCustom && !readOnly && (placeId ? (
            <View style={styles.picked}>
              <Ionicons name="location" size={18} color={COLORS.accent} />
              <Text style={styles.pickedText} numberOfLines={2}>{placeLabel || 'Address saved'}</Text>
              <TouchableOpacity onPress={() => { setPlaceId(''); setPlaceLabel(''); setAddressOpen(true); }} hitSlop={8} accessibilityRole="button">
                <Text style={styles.link}>Change</Text>
              </TouchableOpacity>
            </View>
          ) : !addressOpen ? (
            <TouchableOpacity style={styles.moreRow} onPress={() => setAddressOpen(true)} activeOpacity={0.8} accessibilityRole="button">
              <Ionicons name="add-circle-outline" size={20} color={COLORS.primaryLight} />
              <Text style={styles.moreText}>Address</Text>
              <Text style={styles.moreHint}>for the map and directions</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.fold}>
              {foldHead('Address', () => { setAddressOpen(false); setQuery(''); setResults([]); })}
              <View style={styles.searchBox}>
                <Ionicons name="search" size={18} color={COLORS.textMuted} />
                <TextInput
                  style={styles.searchInput}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search the street or building"
                  placeholderTextColor={COLORS.textMuted}
                  autoCorrect={false}
                  autoFocus
                  returnKeyType="search"
                />
                {searching && <ActivityIndicator size="small" color={COLORS.textMuted} />}
              </View>
              {results.length > 0 && (
                <View style={styles.results}>
                  {results.map((r) => (
                    <TouchableOpacity
                      key={r.placeId}
                      style={styles.result}
                      onPress={() => {
                        setPlaceId(r.placeId);
                        setPlaceLabel(r.description || r.name);
                        setQuery('');
                        setResults([]);
                        setAddressOpen(false);
                      }}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                    >
                      <Ionicons name="location-outline" size={18} color={COLORS.textSecondary} />
                      <View style={styles.flex}>
                        <Text style={styles.resultName} numberOfLines={1}>{r.name}</Text>
                        {!!r.secondary && <Text style={styles.resultSub} numberOfLines={1}>{r.secondary}</Text>}
                      </View>
                    </TouchableOpacity>
                  ))}
                  <GoogleMapsLogo style={styles.google} />
                </View>
              )}
            </View>
          ))}

          {/* Booking (link, code, times, note): not asked for now; what a stay
              already has is kept, and shown to viewers. */}
          {readOnly ? (
            <>
              {!!code && <Text style={styles.readLine}>Confirmation: <Text style={styles.readStrong}>{code}</Text></Text>}
              {!!notes && <Text style={styles.readLine}>{notes}</Text>}
            </>
          ) : null}
          {validLink && (
            <TouchableOpacity
              style={styles.openLink}
              onPress={() => Linking.openURL(bookingUrl.trim()).catch(() => {})}
              activeOpacity={0.85}
              accessibilityRole="link"
            >
              <Ionicons name="open-outline" size={17} color={COLORS.primary} />
              <Text style={styles.openLinkText}>Open booking</Text>
            </TouchableOpacity>
          )}

          {!!error && <Reanimated.Text style={[styles.error, errorShake]}>{error}</Reanimated.Text>}

          {!embedded && saveButton}
          {!readOnly && !isNew && (
            <TouchableOpacity style={styles.remove} onPress={remove} disabled={saving} activeOpacity={0.8} accessibilityRole="button">
              <Ionicons name="trash-outline" size={17} color={COLORS.error} />
              <Text style={styles.removeText}>{confirmRemove ? 'Tap again to remove it from the trip' : 'Remove stay from trip'}</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
        {/* Embedded: the button stays at the bottom, like the sheet's other steps. */}
        {embedded && saveButton && (
          <View style={[styles.dock, { paddingBottom: insets.bottom + SIZES.spacing_base }]}>{saveButton}</View>
        )}
      </>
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
    flexShrink: 1,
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
    paddingBottom: SIZES.spacing_sm,
  },
  headIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: PALETTE.orangeTint,
  },
  title: {
    fontSize: SIZES.lg,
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
    backgroundColor: COLORS.backgroundWarm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: SIZES.spacing_lg,
  },
  foldHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    marginTop: SIZES.spacing_sm,
  },
  hideText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  foldTitle: {
    flex: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  contentEmbedded: {
    paddingTop: SIZES.spacing_md,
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
  subLabel: {
    marginTop: SIZES.spacing_md,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  help: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  input: {
    minHeight: 50,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_sm,
    borderRadius: SIZES.radius_md,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  inputGap: {
    marginTop: SIZES.spacing_sm,
  },
  notes: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    minHeight: 50,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.cardBackground,
  },
  searchInput: {
    flex: 1,
    paddingVertical: SIZES.spacing_sm,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  results: {
    marginTop: SIZES.spacing_sm,
    borderRadius: SIZES.radius_md,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 54,
    paddingHorizontal: SIZES.spacing_md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  resultName: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  resultSub: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  google: {
    alignSelf: 'flex-end',
    margin: SIZES.spacing_sm,
  },
  picked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    minHeight: 50,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: PALETTE.orangeTint,
  },
  pickedText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  link: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  nightsLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 58,
    marginTop: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: PALETTE.orangeTint,
  },
  nightsDates: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  nightsCount: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  fold: {
    marginTop: SIZES.spacing_sm,
  },
  noDates: {
    alignSelf: 'flex-start',
    marginTop: SIZES.spacing_md,
  },
  linkMuted: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    textDecorationLine: 'underline',
    includeFontPadding: false,
  },
  moreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    minHeight: 48,
    marginTop: SIZES.spacing_sm,
  },
  moreText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primaryLight,
    includeFontPadding: false,
  },
  moreHint: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  dayRow: {
    gap: SIZES.spacing_sm,
  },
  dayChip: {
    minWidth: 92,
    alignItems: 'center',
    paddingVertical: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  dayChipOn: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  dayChipTop: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  dayChipDate: {
    marginTop: 2,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_sm,
  },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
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
  readLine: {
    marginTop: 4,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  readStrong: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
  },
  openLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    marginTop: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
  },
  openLinkText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  error: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    includeFontPadding: false,
  },
  save: {
    minHeight: 52,
    marginTop: SIZES.spacing_lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accent,
  },
  saveDocked: {
    marginTop: 0,
  },
  dock: {
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_md,
  },
  saveDone: {
    backgroundColor: COLORS.success,
  },
  saveBusy: {
    opacity: 0.7,
  },
  saveText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  chooseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 60,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  chooseIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: PALETTE.orangeTint,
  },
  center: {
    textAlign: 'center',
  },
  remove: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    marginTop: SIZES.spacing_sm,
  },
  removeText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.error,
    includeFontPadding: false,
  },
}));

/**
 * "Where are you staying tonight?": the trip's saved stays without nights
 * (one tap: pick its nights), or a new one.
 *
 * @param {boolean} visible
 * @param {string} title         "Tonight · Tue 4 Dec"
 * @param {object[]} stays       saved stays without nights
 * @param {(stay) => void} onPick
 * @param {() => void} onNew
 * @param {() => void} onClose
 */
export function StayChooser({ visible, title, stays, onPick, onNew, onClose }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <SheetModal visible={visible} onRequestClose={onClose} style={styles.backdrop}>
      <TouchableOpacity style={styles.flex} activeOpacity={1} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + SIZES.spacing_base }]}>
        <View style={styles.grabber} />
        <View style={styles.content}>
          <Text style={styles.title}>Where are you staying?</Text>
          <Text style={styles.subtitle}>{title}</Text>
          {stays.length > 0 && <Text style={styles.label}>Saved stays</Text>}
          {stays.map((st) => (
            <TouchableOpacity
              key={st.id}
              style={styles.chooseRow}
              onPress={() => onPick(st)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Stay at ${st.placeName}`}
            >
              <View style={styles.chooseIcon}>
                <Ionicons name="bed" size={18} color={PALETTE.orangeDeep} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.resultName} numberOfLines={1}>{st.placeName}</Text>
                {!!st.destName && <Text style={styles.resultSub} numberOfLines={1}>{st.destName}</Text>}
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={styles.save} onPress={onNew} activeOpacity={0.9} accessibilityRole="button">
            <Text style={styles.saveText}>Add a stay</Text>
          </TouchableOpacity>
          <Text style={[styles.help, styles.center]}>Airbnb, a friend's place, anything not on the map</Text>
        </View>
      </View>
    </SheetModal>
  );
}
