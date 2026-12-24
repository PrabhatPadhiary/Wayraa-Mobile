import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { formatMoney } from '../utils/money';
import { timeLabel } from '../utils/itinerary';

/** "per person", "per couple", "per group". */
export const PRICE_UNITS = [
  { key: 'person', label: 'per person' },
  { key: 'couple', label: 'per couple' },
  { key: 'group', label: 'per group' },
];
const unitLabel = (key) => PRICE_UNITS.find((u) => u.key === key)?.label || 'per person';

/** Anything in it worth showing. */
export function hasPackage(pkg) {
  return !!pkg && !!(pkg.price || pkg.included?.length || pkg.excluded?.length || pkg.pickupPoint
    || pkg.pickupTime || pkg.contacts?.length || pkg.terms);
}

const telLink = (phone) => `tel:${String(phone).replace(/[^\d+]/g, '')}`;
// wa.me wants the number with its country code and no "+"; a 10-digit Indian
// number gets 91 in front.
function waLink(phone) {
  let d = String(phone).replace(/\D/g, '');
  if (d.length === 10) d = `91${d}`;
  return `https://wa.me/${d}`;
}

const LIST_SHOWN = 5;

/**
 * An agency trip's package (price, what's included and not, pickup, who to
 * call, terms), on the trip's Overview. Customers see it as the agency's
 * PDF would have it, with call and WhatsApp buttons; the agency edits it
 * (onEdit), and sees a prompt to fill it in while it's empty.
 */
export default function PackageCard({ pkg, onEdit, style }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [showAll, setShowAll] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);

  if (!hasPackage(pkg)) {
    if (!onEdit) return null;
    return (
      <TouchableOpacity
        style={[styles.card, styles.empty, style]}
        onPress={onEdit}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Add package details"
      >
        <View style={styles.titleIcon}>
          <Ionicons name="pricetag" size={16} color={COLORS.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.emptyTitle}>Add package details</Text>
          <Text style={styles.emptySub}>Price, what's included, pickup and who to call. Customers see it on their link.</Text>
        </View>
        <Ionicons name="add-circle" size={26} color={COLORS.accent} />
      </TouchableOpacity>
    );
  }

  const included = pkg.included || [];
  const excluded = pkg.excluded || [];
  const long = included.length > LIST_SHOWN || excluded.length > LIST_SHOWN;
  const shownIn = showAll ? included : included.slice(0, LIST_SHOWN);
  const shownEx = showAll ? excluded : excluded.slice(0, LIST_SHOWN);
  const open = (url) => Linking.openURL(url).catch(() => {});
  const pickupTime = pkg.pickupTime ? timeLabel(pkg.pickupTime) : '';

  return (
    <View style={[styles.card, style]}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <View style={styles.titleIcon}>
            <Ionicons name="pricetag" size={16} color={COLORS.accent} />
          </View>
          <Text style={styles.title}>Package</Text>
        </View>
        {onEdit && (
          <TouchableOpacity onPress={onEdit} style={styles.editButton} accessibilityRole="button" accessibilityLabel="Edit package details" hitSlop={8}>
            <Ionicons name="create-outline" size={16} color={COLORS.accentText} />
            <Text style={styles.editText}>Edit</Text>
          </TouchableOpacity>
        )}
      </View>

      {!!pkg.price && (
        <View style={styles.priceRow}>
          <Text style={styles.price}>{formatMoney(pkg.price, pkg.currency)}</Text>
          <Text style={styles.priceUnit}>{unitLabel(pkg.priceUnit)}</Text>
        </View>
      )}

      {(included.length > 0 || excluded.length > 0) && (
        <View style={styles.lists}>
          {included.length > 0 && (
            <View style={styles.list}>
              <Text style={styles.listTitle}>Included</Text>
              {shownIn.map((item) => (
                <View key={item} style={styles.listRow}>
                  <Ionicons name="checkmark-circle" size={17} color={COLORS.success} />
                  <Text style={styles.listText}>{item}</Text>
                </View>
              ))}
            </View>
          )}
          {excluded.length > 0 && (
            <View style={styles.list}>
              <Text style={styles.listTitle}>Not included</Text>
              {shownEx.map((item) => (
                <View key={item} style={styles.listRow}>
                  <Ionicons name="close-circle" size={17} color={COLORS.textMuted} />
                  <Text style={[styles.listText, styles.listTextMuted]}>{item}</Text>
                </View>
              ))}
            </View>
          )}
          {long && (
            <TouchableOpacity onPress={() => setShowAll((v) => !v)} hitSlop={8} accessibilityRole="button">
              <Text style={styles.more}>{showAll ? 'Show less' : 'Show all'}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {(!!pkg.pickupPoint || !!pickupTime) && (
        <View style={styles.section}>
          <Ionicons name="location" size={18} color={COLORS.primaryLight} />
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionLabel}>Pickup</Text>
            <Text style={styles.sectionText}>
              {[pkg.pickupPoint, pickupTime && `at ${pickupTime}`].filter(Boolean).join(' ')}
            </Text>
          </View>
        </View>
      )}

      {(pkg.contacts || []).map((c, i) => (
        <View key={`${c.name}-${c.phone}-${i}`} style={styles.section}>
          <Ionicons name="person-circle" size={18} color={COLORS.primaryLight} />
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionLabel}>{c.role || 'Contact'}</Text>
            <Text style={styles.sectionText} numberOfLines={1}>{c.name || c.phone}</Text>
          </View>
          {!!c.phone && (
            <View style={styles.contactActions}>
              <TouchableOpacity style={styles.roundButton} onPress={() => open(waLink(c.phone))} accessibilityRole="button" accessibilityLabel={`WhatsApp ${c.name || c.role || ''}`}>
                <Ionicons name="logo-whatsapp" size={18} color={COLORS.success} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.roundButton} onPress={() => open(telLink(c.phone))} accessibilityRole="button" accessibilityLabel={`Call ${c.name || c.role || ''}`}>
                <Ionicons name="call" size={17} color={COLORS.primary} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      ))}

      {!!pkg.terms && (
        <TouchableOpacity style={styles.terms} onPress={() => setTermsOpen((v) => !v)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={termsOpen ? 'Hide terms' : 'Read terms'}>
          <Text style={styles.sectionLabel}>Terms</Text>
          <Text style={styles.termsText} numberOfLines={termsOpen ? undefined : 2}>{pkg.terms}</Text>
          {!termsOpen && pkg.terms.length > 90 && <Text style={styles.more}>Read more</Text>}
        </TouchableOpacity>
      )}
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_xl,
    padding: SIZES.spacing_base,
    marginBottom: SIZES.spacing_md,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    borderStyle: 'dashed',
    borderColor: isDark ? '#33414E' : '#D5DDE4',
  },
  emptyTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  emptySub: {
    marginTop: 2,
    fontSize: SIZES.sm,
    lineHeight: 18,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SIZES.spacing_md,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_sm },
  titleIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  editButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  editText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginBottom: SIZES.spacing_md,
  },
  price: {
    fontSize: 26,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  priceUnit: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  lists: { gap: SIZES.spacing_md, marginBottom: SIZES.spacing_sm },
  list: { gap: 6 },
  listTitle: {
    fontSize: SIZES.xs,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  listRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  listText: {
    flex: 1,
    fontSize: SIZES.md,
    lineHeight: 20,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  listTextMuted: { color: COLORS.textSecondary },
  more: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingTop: SIZES.spacing_md,
    marginTop: SIZES.spacing_sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  sectionLabel: {
    fontSize: SIZES.xs,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  sectionText: {
    marginTop: 2,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  contactActions: { flexDirection: 'row', gap: SIZES.spacing_sm },
  roundButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.cardBackground,
  },
  terms: {
    paddingTop: SIZES.spacing_md,
    marginTop: SIZES.spacing_sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  termsText: {
    marginTop: 4,
    fontSize: SIZES.md,
    lineHeight: 21,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
}));
