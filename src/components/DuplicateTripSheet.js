import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  TextInput,
  Dimensions,
  Platform,
} from 'react-native';
import SheetModal from './SheetModal';
import WhyDisabled from './WhyDisabled';
import { SaveLabel, useSaveConfirm } from './Motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import DateRangeCalendar from './DateRangeCalendar';
import { dayCount, formatDateRange } from '../utils/tripDates';
import { duplicateTrip } from '../services';

const SHEET_HEIGHT = Dimensions.get('window').height * 0.86;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * "Use this plan again": copy a trip under a new name, starting on a new day.
 * The copy keeps the trip's length, so picking a start date fills in the end;
 * the stops, saved places, checklist and day plans all move with it. A trip
 * without dates is copied without dates.
 *
 * @param {boolean} visible
 * @param {object|null} trip     a trip from the list (name, startDate, endDate)
 * @param {() => void} onClose
 * @param {(created: { id, name }) => void} onDone
 * @param {(fields: { name, startDate }) => Promise<{ id, name }>} [copy]
 *   Trip ideas: makes the copy instead of duplicateTrip (a start date is then
 *   required, and the sheet reads "Use this plan").
 */
export default function DuplicateTripSheet({ visible, trip, onClose, onDone, copy }) {
  const idea = !!copy;
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [start, setStart] = useState(null);
  const [saving, setSaving] = useState(false);
  const [copied, confirmCopied] = useSaveConfirm();
  const [error, setError] = useState(null);

  // Reset each time it opens (during render, so the calendar's first render sees it).
  const [openedFor, setOpenedFor] = useState(null);
  const key = visible && trip ? (trip.id || trip.shareId) : null;
  if (key !== openedFor) {
    setOpenedFor(key);
    if (key) {
      setName(idea ? trip.name : `${trip.name} (copy)`);
      setStart(null);
      setError(null);
      setSaving(false);
    }
  }
  if (!trip) return null;

  const length = dayCount(trip.startDate, trip.endDate);
  const dated = !!trip.startDate;
  const end = start && length ? new Date(new Date(start).getTime() + (length - 1) * DAY_MS).toISOString() : null;

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const fields = { name: name.trim(), startDate: start };
      const created = idea ? await copy(fields) : await duplicateTrip(trip.id, fields);
      confirmCopied(() => onDone?.(created)); // "✓ Copied", then the new trip

    } catch (e) {
      setError(e?.message || 'Please try again.');
      setSaving(false);
    }
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} style={styles.backdrop} keyboardBehavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, dated && { height: SHEET_HEIGHT }, { paddingBottom: insets.bottom + SIZES.spacing_base }]}>
        <View style={styles.grabber} />
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>{idea ? 'Use this plan' : 'Use this plan again'}</Text>
            <Text style={styles.subtitle}>
              {idea
                ? 'Every day comes planned, on your dates. Change anything after: it\'s your trip.'
                : `Copies the stops, saved places, checklist${dated ? ' and day plans' : ''}. Expenses and people stay with the original.`}
            </Text>
          </View>
          <TouchableOpacity style={styles.close} onPress={onClose} accessibilityLabel="Close" hitSlop={8}>
            <Ionicons name="close" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>

        <Text style={styles.label}>NAME</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="Trip name"
          placeholderTextColor={COLORS.textLight}
          maxLength={120}
          returnKeyType="done"
          accessibilityLabel="Name of the new trip"
        />

        {dated && (
          <>
            <View style={styles.dateHead}>
              <Text style={styles.label}>{idea ? 'START DATE' : 'NEW START DATE'}</Text>
              <Text style={styles.dateValue} numberOfLines={1}>
                {start ? formatDateRange(start, end) : `Pick a day · ${length || 1} ${length === 1 ? 'day' : 'days'}${idea ? '' : ', like before'}`}
              </Text>
            </View>
            <View style={styles.calendar}>
              <DateRangeCalendar
                startDate={start}
                endDate={end}
                onChange={(r) => setStart(r.startDate)}
              />
            </View>
            {!start && !idea && <Text style={styles.note}>Without a start date, the copy has no dates and its day plans aren't copied.</Text>}
          </>
        )}

        {!!error && <Text style={styles.error}>{error}</Text>}

        <WhyDisabled
          reason={saving ? null : !name.trim() ? 'Give the trip a name first' : idea && !start ? 'Pick a start date first' : null}
          label={idea ? 'Add to my trips' : 'Create the copy'}
        >
          <TouchableOpacity
            style={[styles.primary, (!name.trim() || saving || (idea && !start)) && !copied && styles.primaryOff, copied && styles.primaryDone]}
            onPress={save}
            disabled={!name.trim() || saving || copied || (idea && !start)}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel={idea ? 'Add to my trips' : 'Create the copy'}
          >
            <SaveLabel saving={saving} saved={copied} label={idea ? 'Add to my trips' : 'Create copy'} savedLabel={idea ? 'Added' : 'Copied'} textStyle={styles.primaryText} />
          </TouchableOpacity>
        </WhyDisabled>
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
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: SIZES.spacing_lg,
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
    alignItems: 'flex-start',
    gap: SIZES.spacing_md,
    marginBottom: SIZES.spacing_base,
  },
  headerText: { flex: 1 },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  subtitle: {
    fontSize: SIZES.sm,
    lineHeight: 17,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    marginTop: 2,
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
  label: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    letterSpacing: 1,
    marginBottom: 6,
    includeFontPadding: false,
  },
  input: {
    height: 48,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: SIZES.radius_md + 2,
    backgroundColor: COLORS.backgroundWarm,
    fontSize: SIZES.base - 1,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  dateHead: {
    marginTop: SIZES.spacing_base,
  },
  dateValue: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    marginBottom: SIZES.spacing_xs,
    includeFontPadding: false,
  },
  calendar: {
    flex: 1,
    marginHorizontal: -SIZES.spacing_lg,
    paddingHorizontal: SIZES.spacing_lg,
  },
  note: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    marginTop: SIZES.spacing_sm,
    includeFontPadding: false,
  },
  error: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    marginTop: SIZES.spacing_sm,
    includeFontPadding: false,
  },
  primary: {
    marginTop: SIZES.spacing_md,
    minHeight: 50,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accentDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryOff: { opacity: 0.5 },
  primaryDone: { backgroundColor: COLORS.success },
  primaryText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
}));
