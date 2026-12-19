import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Pressable, Dimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SheetModal from './SheetModal';
import { SaveLabel, useSaveConfirm } from './Motion';
import DateRangeCalendar, { PLANNED_COLORS, isoToDay, dayToIso } from './DateRangeCalendar';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

const SHEET_HEIGHT = Dimensions.get('window').height * 0.88;
const DAY_MS = 24 * 60 * 60 * 1000;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "8 Dec", or "8 Dec 2027" when it isn't this year. */
function dayText(day, withYear) {
  const d = new Date(day * DAY_MS);
  const y = withYear ? ` ${d.getUTCFullYear()}` : '';
  return `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}${y}`;
}

/** "8 – 15 Dec", "28 Dec – 3 Jan", or "8 Dec" for one day. */
function rangeText(s, e) {
  if (s == null) return 'No dates';
  const end = e ?? s;
  if (end === s) return dayText(s);
  const a = new Date(s * DAY_MS);
  const b = new Date(end * DAY_MS);
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  return sameMonth ? `${a.getUTCDate()} – ${dayText(end)}` : `${dayText(s)} – ${dayText(end)}`;
}

/**
 * The whole trip's dates in one place. Every stop is on the same calendar:
 * the others as soft coloured fills behind their days, the one you're
 * changing as an orange outline over them (so a side trip inside a longer
 * stay still shows).
 * Pick a stop at the top, then tap its first and last day.
 *
 * Opened from the ticket's DATES, a stop's menu, and the Itinerary tab, with
 * the stop it came from already picked.
 *
 * @param {boolean} visible
 * @param {Array<{ id, name, startDate, endDate }>} stops  in route order
 * @param {string|null} [initialStopId]  the stop to start on
 * @param {{ startDate, endDate }} [tripDates]  a lone undated stop starts on these
 * @param {Array<{ scheduledDate }>} [plans]  the itinerary, to warn about plans
 *   on days the trip no longer covers
 * @param {() => void} onClose
 * @param {(updates: Array<{ destinationId, startDate, endDate }>) => Promise<void>} onSave
 *   only the stops that changed; may throw (the error shows in the sheet)
 */
export default function TripDatesSheet({ visible, stops = [], initialStopId, tripDates, plans, onClose, onSave }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  // id -> { s, e } in whole days (e null while picking the last day).
  const [draft, setDraft] = useState({});
  const [selectedId, setSelectedId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, confirmSaved] = useSaveConfirm();
  const [error, setError] = useState('');

  // The stops as they are now (a lone undated stop covers the trip's dates).
  const original = useMemo(() => {
    const out = {};
    stops.forEach((d) => {
      let s = isoToDay(d.startDate);
      let e = isoToDay(d.endDate);
      if (s == null && e == null && stops.length === 1 && tripDates) {
        s = isoToDay(tripDates.startDate);
        e = isoToDay(tripDates.endDate);
      }
      out[d.id] = { s: s ?? e, e: e ?? s };
    });
    return out;
  }, [stops, tripDates]);

  useEffect(() => {
    if (!visible) return;
    setDraft(original);
    setSelectedId(stops.some((d) => d.id === initialStopId) ? initialStopId : stops[0]?.id ?? null);
    setError('');
    setSaving(false);
    // Only when it opens: a reload behind it mustn't undo what you picked.
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each stop keeps one colour in the sheet (its chip, its line).
  const colorOf = (id) => PLANNED_COLORS[Math.max(0, stops.findIndex((d) => d.id === id)) % PLANNED_COLORS.length];
  const selected = stops.find((d) => d.id === selectedId);
  const sel = draft[selectedId] || { s: null, e: null };

  // A stop left with only its first day picked is a day trip (first = last).
  const finished = (r) => (r?.s == null ? r : { s: r.s, e: r.e ?? r.s });

  // The whole trip, from the stops as they now stand.
  const span = useMemo(() => {
    let s = null;
    let e = null;
    Object.values(draft).forEach((r0) => {
      const r = finished(r0);
      if (r?.s == null) return;
      s = s == null ? r.s : Math.min(s, r.s);
      e = e == null ? r.e : Math.max(e, r.e);
    });
    return { s, e };
  }, [draft]);

  const changed = stops.filter((d) => {
    const a = finished(draft[d.id]) || {};
    const b = original[d.id] || {};
    return a.s !== b.s || a.e !== b.e;
  });

  // Plans on days the trip no longer covers.
  const stranded = useMemo(() => {
    if (!changed.length || span.s == null || !Array.isArray(plans)) return [];
    return plans
      .map((p) => isoToDay(p.scheduledDate))
      .filter((d) => d != null && (d < span.s || d > span.e));
  }, [plans, span, changed.length]);

  const pickStop = (id) => {
    if (id === selectedId) return;
    // Leaving a stop half-picked: it becomes a day trip.
    setDraft((cur) => ({ ...cur, [selectedId]: finished(cur[selectedId]) }));
    setSelectedId(id);
    setError('');
  };

  const onRange = ({ startDate, endDate }) => {
    setDraft((cur) => ({ ...cur, [selectedId]: { s: isoToDay(startDate), e: isoToDay(endDate) } }));
    setError('');
  };

  const save = async () => {
    if (!changed.length) { onClose(); return; }
    const updates = changed.map((d) => {
      const r = finished(draft[d.id]);
      return { destinationId: d.id, startDate: dayToIso(r.s), endDate: dayToIso(r.e) };
    });
    setSaving(true);
    setError('');
    try {
      await onSave(updates);
      setSaving(false);
      confirmSaved(onClose);
    } catch (e) {
      setSaving(false);
      setError(e?.message || 'Could not save the dates. Please try again.');
    }
  };

  // The other stops, as lines on the calendar.
  const others = stops
    .filter((d) => d.id !== selectedId)
    .map((d) => {
      const r = finished(draft[d.id]);
      return r?.s == null ? null : { startDate: dayToIso(r.s), endDate: dayToIso(r.e), name: d.name, color: colorOf(d.id) };
    })
    .filter(Boolean);

  const days = span.s == null ? null : span.e - span.s + 1;
  const selNights = sel.s != null && sel.e != null ? sel.e - sel.s : null;
  const hint = !selected ? ''
    : sel.s == null ? `Tap the day you arrive in ${selected.name}`
      : sel.e == null ? `Now tap the day you leave ${selected.name}`
        : `${selected.name}: ${rangeText(sel.s, sel.e)} · ${selNights === 0 ? 'day trip' : `${selNights} ${selNights === 1 ? 'night' : 'nights'}`}`;

  return (
    <SheetModal visible={visible} onRequestClose={onClose} style={styles.backdrop}>
      <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { height: SHEET_HEIGHT, paddingBottom: insets.bottom + SIZES.spacing_base }]}>
        <View style={styles.grabber} />
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} accessibilityRole="header">Trip dates</Text>
            <Text style={styles.span}>
              {span.s == null ? 'No dates yet' : `${rangeText(span.s, span.e)} · ${days} ${days === 1 ? 'day' : 'days'}`}
            </Text>
          </View>
          <TouchableOpacity style={styles.close} onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>

        {/* The stops: pick the one to change. */}
        {stops.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsScroll}
            contentContainerStyle={styles.chips}
          >
            {stops.map((d) => {
              const on = d.id === selectedId;
              const r = finished(draft[d.id]);
              const c = colorOf(d.id);
              return (
                <TouchableOpacity
                  key={d.id}
                  style={[styles.chip, on && styles.chipOn]}
                  onPress={() => pickStop(d.id)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${d.name}, ${rangeText(r?.s, r?.e)}`}
                >
                  <View style={[styles.dot, { backgroundColor: on ? COLORS.accent : c.ink }]} />
                  <View>
                    <Text style={[styles.chipName, on && styles.chipNameOn]} numberOfLines={1}>{d.name}</Text>
                    <Text style={styles.chipDates} numberOfLines={1}>{rangeText(r?.s, r?.e)}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        <Text style={styles.hint} accessibilityLiveRegion="polite" numberOfLines={1}>{hint}</Text>

        <View style={styles.calendar}>
          {/* A new key per stop: the calendar opens on that stop's month. */}
          <DateRangeCalendar
            key={selectedId || 'none'}
            startDate={dayToIso(sel.s)}
            endDate={dayToIso(sel.e)}
            plannedRanges={others}
            outlineSelection
            onChange={onRange}
          />
        </View>

        {stranded.length > 0 && (
          <View style={styles.note} accessibilityLiveRegion="polite">
            <Ionicons name="alert-circle-outline" size={16} color={COLORS.accentText} />
            <Text style={styles.noteText}>
              {stranded.length} {stranded.length === 1 ? 'plan is' : 'plans are'} on days outside the new dates.
            </Text>
          </View>
        )}
        {!!error && <Text style={styles.error}>{error}</Text>}

        <TouchableOpacity
          style={[styles.save, saved && styles.saveDone]}
          onPress={save}
          disabled={saving || saved}
          activeOpacity={0.9}
          accessibilityRole="button"
        >
          <SaveLabel
            saving={saving}
            saved={saved}
            label={changed.length ? 'Save' : 'Done'}
            savedLabel="Saved"
            textStyle={styles.saveText}
          />
        </TouchableOpacity>
      </View>
    </SheetModal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_sm,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    marginBottom: SIZES.spacing_base,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: SIZES.xxl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  span: {
    marginTop: 2,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? '#1F2B36' : '#F2F4F5',
  },
  chipsScroll: {
    flexGrow: 0,
    marginTop: SIZES.spacing_base,
    marginHorizontal: -SIZES.spacing_lg,
  },
  chips: {
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_lg,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    maxWidth: 220,
  },
  chipOn: {
    borderColor: COLORS.accent,
    backgroundColor: isDark ? '#3A2119' : '#FDF1EC',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  chipName: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  chipNameOn: {
    color: COLORS.accentText,
  },
  chipDates: {
    marginTop: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hint: {
    marginTop: SIZES.spacing_md,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  calendar: {
    flex: 1,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SIZES.spacing_sm,
  },
  noteText: {
    flex: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  error: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
  },
  save: {
    marginTop: SIZES.spacing_md,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accentDeep,
  },
  saveDone: {
    backgroundColor: COLORS.success,
  },
  saveText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
}));
