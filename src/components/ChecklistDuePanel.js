import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Switch } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import DateRangeCalendar, { isoToDay, dayToIso } from './DateRangeCalendar';
import { usePanelStyles } from './ChecklistWhoPanel';
import { tripDays, shortDay, eveningBefore } from '../utils/checklistSmart';

/**
 * "When's it due?", in the trip's terms: no date, the day before you leave,
 * day 1, any trip day, or a date from the calendar. A line from today to
 * home shows where it falls. "Remind the person the evening before" sends a
 * push then (to whoever on it hasn't done it).
 *
 * @param {{day: number|null, remind: boolean}} value
 * @param {string|null} tripStartDate, tripEndDate  ISO
 * @param {(value) => void} onDone
 * @param {() => void} onBack
 * @param {boolean} [fill]  fill the height it's given (the options take the rest)
 */
export default function ChecklistDuePanel({ value, tripStartDate, tripEndDate, onDone, onBack, fill = false }) {
  const panelStyles = usePanelStyles();
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { today, start, end, days } = tripDays(tripStartDate, tripEndDate);
  const [day, setDay] = useState(value.day);
  const [remind, setRemind] = useState(value.remind);
  const [picking, setPicking] = useState(false);
  const [showTripDays, setShowTripDays] = useState(
    value.day != null && start != null && value.day >= start && value.day <= end && value.day !== start,
  );

  const hasTrip = start != null;
  const beforeLeave = hasTrip && start - 1 >= today ? start - 1 : null;
  const tripDay = hasTrip && day != null && day >= start && day <= end && day !== start;
  const reminderPossible = day != null && !!eveningBefore(day);

  const options = [
    { key: 'none', badge: '–', label: 'No date', text: 'Just keep it on the list', day: null },
    ...(beforeLeave != null ? [{ key: 'before', badge: '-1', label: 'Day before you leave', text: 'Good for packing and last checks', day: beforeLeave }] : []),
    ...(hasTrip ? [{ key: 'day1', badge: 'D1', label: 'On day 1', text: 'First day of the trip', day: start }] : []),
    ...(hasTrip && days > 1 ? [{ key: 'tripday', badge: 'D…', label: 'A trip day', text: `Day 1 to day ${days}`, day: 'trip' }] : []),
  ];
  const custom = day != null && !options.some((o) => o.day === day) && !tripDay;

  let subtitle = 'No trip dates yet';
  if (hasTrip) {
    const until = start - today;
    if (until > 1) subtitle = `Trip starts in ${until} days`;
    else if (until === 1) subtitle = 'Trip starts tomorrow';
    else if (until === 0) subtitle = 'Trip starts today';
    else if (today <= end) subtitle = `You're on day ${today - start + 1}`;
    else subtitle = 'Trip is over';
  }

  const choose = (d) => {
    Haptics.selectionAsync().catch(() => {});
    setDay(d);
    if (d == null) setRemind(false);
  };

  if (picking) {
    return (
      <View style={fill && styles.fill}>
        <View style={panelStyles.head}>
          <TouchableOpacity style={panelStyles.back} onPress={() => setPicking(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="chevron-back" size={20} color={COLORS.primary} />
          </TouchableOpacity>
          <Text style={panelStyles.title}>Pick a date</Text>
        </View>
        <View style={fill ? [styles.calendar, styles.fill, { height: undefined }] : styles.calendar}>
          <DateRangeCalendar
            startDate={day != null ? dayToIso(day) : null}
            endDate={null}
            minDate={dayToIso(Math.min(today, day ?? today))}
            onChange={(r) => {
              const picked = r.endDate || r.startDate;
              if (picked) choose(isoToDay(picked));
              setPicking(false);
            }}
          />
        </View>
      </View>
    );
  }

  // The line from today to home, and where the due day sits on it.
  const lineEnd = hasTrip ? Math.max(end, today + 1) : null;
  const at = (d) => (hasTrip ? Math.max(0, Math.min(1, (d - today) / Math.max(1, lineEnd - today))) : 0);

  return (
    <View style={fill && styles.fill}>
      <View style={panelStyles.head}>
        <TouchableOpacity style={panelStyles.back} onPress={onBack} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={20} color={COLORS.primary} />
        </TouchableOpacity>
        <View style={panelStyles.headText}>
          <Text style={panelStyles.title}>When's it due?</Text>
          <Text style={panelStyles.sub}>{subtitle}</Text>
        </View>
      </View>

      {hasTrip && start >= today && (
        <View style={styles.line} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={styles.lineLabels}>
            <Text style={styles.lineLabel}>Today</Text>
            <Text style={styles.lineLabel}>Leave</Text>
            <Text style={styles.lineLabel}>Trip</Text>
            <Text style={styles.lineLabel}>Home</Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.tripSpan, { left: `${at(start) * 100}%`, right: `${(1 - at(end)) * 100}%` }]} />
            {day != null && <View style={[styles.marker, { left: `${at(day) * 100}%` }]} />}
          </View>
        </View>
      )}

      <ScrollView style={fill ? styles.fill : styles.options} keyboardShouldPersistTaps="handled">
        {options.map((o) => {
          const active = o.day === 'trip' ? tripDay || showTripDays : o.day === day && !(o.key === 'day1' && showTripDays);
          return (
            <View key={o.key}>
              <TouchableOpacity
                style={[styles.option, active && styles.optionActive]}
                onPress={() => {
                  if (o.day === 'trip') {
                    setShowTripDays(true);
                    if (!tripDay) choose(Math.min(end, start + 1));
                  } else {
                    setShowTripDays(false);
                    choose(o.day);
                  }
                }}
                activeOpacity={0.8}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
              >
                <View style={[styles.badge, active && styles.badgeActive]}>
                  <Text style={[styles.badgeText, active && styles.badgeTextActive]}>{o.badge}</Text>
                </View>
                <View style={styles.optionText}>
                  <Text style={styles.optionLabel}>{o.label}</Text>
                  <Text style={styles.optionSub}>
                    {o.day != null && o.day !== 'trip' ? `${o.text} · ${shortDay(o.day, true)}` : o.text}
                  </Text>
                </View>
                <View style={[styles.radio, active && styles.radioOn]}>{active && <View style={styles.radioDot} />}</View>
              </TouchableOpacity>
              {o.day === 'trip' && active && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayChips} keyboardShouldPersistTaps="handled">
                  {Array.from({ length: days }, (_, i) => start + i).map((d, i) => {
                    const on = d === day;
                    return (
                      <TouchableOpacity
                        key={d}
                        style={[styles.dayChip, on && styles.dayChipOn]}
                        onPress={() => choose(d)}
                        activeOpacity={0.85}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[styles.dayChipTop, on && styles.dayChipTextOn]}>Day {i + 1}</Text>
                        <Text style={[styles.dayChipSub, on && styles.dayChipTextOn]}>{shortDay(d)}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          );
        })}
        <TouchableOpacity
          style={[styles.option, custom && styles.optionActive]}
          onPress={() => setPicking(true)}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <View style={[styles.badge, custom && styles.badgeActive]}>
            <Ionicons name="add" size={16} color={custom ? COLORS.white : COLORS.textSecondary} />
          </View>
          <View style={styles.optionText}>
            <Text style={styles.optionLabel}>{custom ? shortDay(day, true) : 'Pick a date'}</Text>
            <Text style={styles.optionSub}>{custom ? 'Tap to change' : 'Any date on the calendar'}</Text>
          </View>
          <View style={[styles.radio, custom && styles.radioOn]}>{custom && <View style={styles.radioDot} />}</View>
        </TouchableOpacity>
      </ScrollView>

      <View style={[styles.remind, !reminderPossible && styles.remindOff]}>
        <Ionicons name="notifications-outline" size={18} color={COLORS.textSecondary} />
        <Text style={styles.remindText}>
          {day != null && !reminderPossible ? 'Too late for an evening-before reminder' : 'Remind the person the evening before'}
        </Text>
        <Switch
          value={remind && reminderPossible}
          onValueChange={(v) => { Haptics.selectionAsync().catch(() => {}); setRemind(v); }}
          disabled={!reminderPossible}
          trackColor={{ true: COLORS.success, false: COLORS.border }}
          thumbColor={COLORS.white}
          accessibilityLabel="Remind the person the evening before"
        />
      </View>

      <TouchableOpacity
        style={panelStyles.button}
        onPress={() => onDone({ day, remind: remind && reminderPossible })}
        activeOpacity={0.9}
        accessibilityRole="button"
      >
        <Text style={panelStyles.buttonText}>{day == null ? 'No due date' : 'Set due date'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  fill: {
    flex: 1,
  },
  calendar: {
    height: 420,
    marginHorizontal: -SIZES.spacing_lg,
  },
  line: {
    marginBottom: SIZES.spacing_base,
  },
  lineLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  lineLabel: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.borderLight,
  },
  tripSpan: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 3,
    backgroundColor: isDark ? '#4A2A1F' : '#F6C9B6',
  },
  marker: {
    position: 'absolute',
    top: -4,
    width: 14,
    height: 14,
    marginLeft: -7,
    borderRadius: 7,
    borderWidth: 3,
    borderColor: COLORS.white,
    backgroundColor: COLORS.accentDeep,
  },
  options: {
    maxHeight: 320,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_md,
    marginBottom: SIZES.spacing_sm,
    borderRadius: SIZES.radius_lg,
    borderWidth: 1.5,
    borderColor: COLORS.borderLight,
  },
  optionActive: {
    borderColor: COLORS.accentDeep,
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  badge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeActive: {
    backgroundColor: COLORS.accentDeep,
  },
  badgeText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  badgeTextActive: {
    color: COLORS.white,
  },
  optionText: {
    flex: 1,
  },
  optionLabel: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  optionSub: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioOn: {
    borderColor: COLORS.accentDeep,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.accentDeep,
  },
  dayChips: {
    gap: SIZES.spacing_sm,
    paddingBottom: SIZES.spacing_md,
  },
  dayChip: {
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 6,
    borderRadius: SIZES.radius_md || 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  dayChipOn: {
    backgroundColor: COLORS.accentDeep,
    borderColor: COLORS.accentDeep,
  },
  dayChipTop: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  dayChipSub: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  dayChipTextOn: {
    color: COLORS.white,
  },
  remind: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_sm,
    paddingVertical: SIZES.spacing_sm,
  },
  remindOff: {
    opacity: 0.55,
  },
  remindText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
}));
