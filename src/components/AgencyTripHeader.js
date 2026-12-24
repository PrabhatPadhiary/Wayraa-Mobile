import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { getPublicLink } from '../services';
import { formatDateRange, dayCount } from '../utils/tripDates';

/**
 * The top of an agency trip, for the agency's own people (in place of the
 * traveller's ticket): what the trip is, where it stands, and Send.
 *
 *   Trip name
 *   12 – 18 Jan · 7 days ›            (or "Add dates", tappable)
 *   ───────────────────────
 *   ● Ready to send / ● 3 customers joined / ● Add dates before you send it
 *   avatars · names ›                  (the travellers sheet)
 *   [ Send to customers ]
 *   See what customers see ↗           (once the link is on)
 *
 * @param {number} refreshKey  changes when the send sheet closes, to re-check the link
 */
export default function AgencyTripHeader({
  trip,
  customersJoined = 0,
  onPressDates,
  travellers,
  travellersLabel,
  onTravellers,
  onSend,
  refreshKey,
  onSendLayout, // (bottom) => void: the Send button's bottom edge, in the card
}) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  // undefined = checking, null = off (not sent), { link } = on
  const [link, setLink] = useState(undefined);

  useEffect(() => {
    if (!trip?.id) return undefined;
    let alive = true;
    getPublicLink(trip.id)
      .then((l) => { if (alive) setLink(l); })
      .catch(() => { if (alive) setLink((prev) => (prev === undefined ? null : prev)); });
    return () => { alive = false; };
  }, [trip?.id, refreshKey]);

  const hasDates = !!trip?.startDate;
  const days = hasDates ? dayCount(trip.startDate, trip.endDate) : 0;
  const datesText = hasDates
    ? [formatDateRange(trip.startDate, trip.endDate), days ? `${days} ${days === 1 ? 'day' : 'days'}` : null].filter(Boolean).join(' · ')
    : 'Add dates';

  // Where it stands, in one line. The customer link is on from the moment
  // an agency trip is made, so "on" doesn't mean sent: what counts is who
  // has joined (the app can't see a WhatsApp send).
  const status = !hasDates
    ? { tone: 'warn', text: 'Add dates before you send it' }
    : customersJoined > 0
      ? { tone: 'live', text: `${customersJoined} ${customersJoined === 1 ? 'customer' : 'customers'} joined` }
      : link === undefined
        ? { tone: 'muted', text: 'Checking…' }
        : !link
          ? { tone: 'muted', text: 'Customer link is off' }
          : { tone: 'muted', text: 'Ready to send · no one joined yet' };
  const dotColor = status.tone === 'live' ? COLORS.success : status.tone === 'warn' ? COLORS.accent : COLORS.textMuted;

  const DatesWrap = onPressDates ? TouchableOpacity : View;

  return (
    <View style={styles.card}>
      <Text style={styles.name} numberOfLines={2}>{trip?.name}</Text>
      <DatesWrap
        style={styles.datesRow}
        {...(onPressDates ? {
          onPress: onPressDates,
          activeOpacity: 0.7,
          hitSlop: 6,
          accessibilityRole: 'button',
          accessibilityLabel: hasDates ? `Dates, ${datesText}. Change` : 'Add dates',
        } : {})}
      >
        <Ionicons
          name={hasDates ? 'calendar-outline' : 'calendar-clear-outline'}
          size={15}
          color={hasDates ? COLORS.textSecondary : COLORS.accentText}
        />
        <Text style={[styles.dates, !hasDates && styles.datesMissing]} numberOfLines={1}>{datesText}</Text>
        {!!onPressDates && <Ionicons name="chevron-forward" size={14} color={COLORS.textMuted} />}
      </DatesWrap>

      <View style={styles.divider} />

      <View style={[styles.statusPill, styles[`pill_${status.tone}`]]} accessible accessibilityLabel={status.text}>
        <View style={[styles.statusDot, { backgroundColor: dotColor }]} />
        <Text style={[styles.statusText, styles[`text_${status.tone}`]]} numberOfLines={1}>{status.text}</Text>
      </View>

      {!!travellers && (
        <TouchableOpacity
          style={styles.travellers}
          onPress={onTravellers}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={travellersLabel}
        >
          {travellers}
          <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
        </TouchableOpacity>
      )}

      {!!onSend && (
        <TouchableOpacity
          style={styles.send}
          onLayout={onSendLayout ? (e) => onSendLayout(e.nativeEvent.layout.y + e.nativeEvent.layout.height) : undefined}
          onPress={onSend}
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel="Send to customers"
        >
          <Ionicons name="paper-plane" size={17} color={COLORS.white} />
          <Text style={styles.sendText}>Send to customers</Text>
        </TouchableOpacity>
      )}

      {!!link?.link && (
        <TouchableOpacity
          style={styles.preview}
          onPress={() => Linking.openURL(link.link).catch(() => {})}
          hitSlop={8}
          accessibilityRole="link"
          accessibilityLabel="See what customers see"
        >
          <Text style={styles.previewText}>See what customers see</Text>
          <Ionicons name="open-outline" size={13} color={COLORS.textSecondary} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  card: {
    padding: SIZES.spacing_base,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    borderWidth: isDark ? 1 : 0,
    borderColor: 'rgba(255,255,255,0.08)',
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: isDark ? 0 : 0.08,
    shadowRadius: 10,
    elevation: isDark ? 0 : 2,
  },
  name: {
    fontSize: SIZES.xl,
    lineHeight: 28,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  datesRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, alignSelf: 'flex-start' },
  dates: { fontSize: SIZES.sm + 1, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },
  datesMissing: { color: COLORS.accentText, fontFamily: 'Poppins_600SemiBold' },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: SIZES.spacing_md,
    backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : COLORS.border,
  },
  // Where it stands: a small tinted pill (green live, soft orange to do, grey).
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 7,
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pill_live: { backgroundColor: isDark ? 'rgba(93,181,133,0.16)' : '#E6F4EC' },
  pill_warn: { backgroundColor: isDark ? 'rgba(232,88,43,0.16)' : '#FBEDE6' },
  pill_muted: { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : COLORS.backgroundWarm },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { flexShrink: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', includeFontPadding: false },
  text_live: { color: isDark ? '#6FD29A' : '#237A4B' },
  text_warn: { color: COLORS.accentText },
  text_muted: { color: COLORS.textSecondary },
  travellers: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md, marginTop: SIZES.spacing_md },
  send: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: SIZES.spacing_base,
    borderRadius: 999,
    // Light: the app's slate ink (bright orange shouts on white). Dark: a
    // deeper orange.
    backgroundColor: isDark ? COLORS.accentDeep : COLORS.inkFill,
  },
  sendText: { fontSize: SIZES.md + 1, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  preview: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: SIZES.spacing_md, alignSelf: 'center' },
  previewText: { fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },
}));
