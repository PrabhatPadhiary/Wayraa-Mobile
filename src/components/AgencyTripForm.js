import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { formatDateRange, dayCount } from '../utils/tripDates';

const MAX_TRAVELLERS = 50;

/**
 * New trip, in agency mode: a plain form in place of the ticket. Where,
 * the trip's name, dates and how many travellers, one row each.
 *
 * Same props as CreateTripTicket's fields (see CreateTripScreen's ticketProps);
 * the ref has focusName(), like the ticket's.
 */
const AgencyTripForm = forwardRef(function AgencyTripForm({
  name,
  secondary,
  tripName,
  onChangeTripName,
  nameMissing,
  startDate,
  endDate,
  onPressDates,
  travelers,
  onChangeTravelers,
  onChangeDestination,
}, ref) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const nameInput = useRef(null);
  useImperativeHandle(ref, () => ({ focusName: () => nameInput.current?.focus() }), []);

  const hasDates = !!startDate;
  const days = hasDates ? dayCount(startDate, endDate) : 0;
  const datesText = hasDates
    ? [formatDateRange(startDate, endDate), days ? `${days} ${days === 1 ? 'day' : 'days'}` : null].filter(Boolean).join(' · ')
    : 'Add dates';

  return (
    <View style={styles.card}>
      {/* Where */}
      <View style={styles.row}>
        <Ionicons name="location-outline" size={18} color={COLORS.textSecondary} />
        <View style={styles.rowText}>
          <Text style={styles.label}>DESTINATION</Text>
          <Text style={styles.value} numberOfLines={1}>{name}</Text>
          {!!secondary && <Text style={styles.sub} numberOfLines={1}>{secondary}</Text>}
        </View>
        <TouchableOpacity onPress={onChangeDestination} hitSlop={8} accessibilityRole="button" accessibilityLabel="Change destination">
          <Text style={styles.link}>Change</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.divider} />

      {/* Name */}
      <View style={styles.row}>
        <Ionicons name="create-outline" size={18} color={COLORS.textSecondary} />
        <View style={styles.rowText}>
          <Text style={[styles.label, nameMissing && styles.labelError]}>TRIP NAME</Text>
          <TextInput
            ref={nameInput}
            style={styles.input}
            value={tripName}
            onChangeText={onChangeTripName}
            placeholder="e.g. Goa for the Shah family"
            placeholderTextColor={COLORS.textLight}
            returnKeyType="done"
            maxLength={80}
            accessibilityLabel="Trip name"
          />
          {nameMissing && <Text style={styles.error}>Give the trip a name</Text>}
        </View>
      </View>

      <View style={styles.divider} />

      {/* When */}
      <TouchableOpacity style={styles.row} onPress={onPressDates} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={hasDates ? `Dates, ${datesText}. Change` : 'Add dates'}>
        <Ionicons name="calendar-outline" size={18} color={COLORS.textSecondary} />
        <View style={styles.rowText}>
          <Text style={styles.label}>DATES</Text>
          <Text style={[styles.value, !hasDates && styles.valueEmpty]} numberOfLines={1}>{datesText}</Text>
          {!hasDates && <Text style={styles.sub}>You can add them later</Text>}
        </View>
        <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
      </TouchableOpacity>

      <View style={styles.divider} />

      {/* Who */}
      <View style={styles.row}>
        <Ionicons name="people-outline" size={18} color={COLORS.textSecondary} />
        <View style={styles.rowText}>
          <Text style={styles.label}>TRAVELLERS</Text>
          <Text style={styles.value}>{travelers} {travelers === 1 ? 'person' : 'people'}</Text>
        </View>
        <View style={styles.stepper}>
          <TouchableOpacity
            style={[styles.step, travelers <= 1 && styles.stepOff]}
            onPress={() => onChangeTravelers(Math.max(1, travelers - 1))}
            disabled={travelers <= 1}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="One fewer traveller"
          >
            <Ionicons name="remove" size={18} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.step, travelers >= MAX_TRAVELLERS && styles.stepOff]}
            onPress={() => onChangeTravelers(Math.min(MAX_TRAVELLERS, travelers + 1))}
            disabled={travelers >= MAX_TRAVELLERS}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="One more traveller"
          >
            <Ionicons name="add" size={18} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
});

export default AgencyTripForm;

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  card: {
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    borderWidth: isDark ? 1 : 0,
    borderColor: 'rgba(255,255,255,0.08)',
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0 : 0.06,
    shadowRadius: 10,
    elevation: isDark ? 0 : 2,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md, paddingVertical: SIZES.spacing_base },
  rowText: { flex: 1, minWidth: 0 },
  label: { fontSize: 10, letterSpacing: 1, fontFamily: 'Poppins_600SemiBold', color: COLORS.textMuted, includeFontPadding: false },
  labelError: { color: COLORS.error },
  value: { marginTop: 3, fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  valueEmpty: { color: COLORS.accentText },
  sub: { marginTop: 2, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  input: {
    marginTop: 1,
    paddingVertical: 2,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  error: { marginTop: 3, fontSize: SIZES.xs, fontFamily: 'Poppins_500Medium', color: COLORS.error, includeFontPadding: false },
  link: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.primary, includeFontPadding: false },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 18 + SIZES.spacing_md, backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : COLORS.border },
  stepper: { flexDirection: 'row', gap: SIZES.spacing_sm },
  step: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? COLORS.field : COLORS.backgroundWarm,
  },
  stepOff: { opacity: 0.4 },
}));
