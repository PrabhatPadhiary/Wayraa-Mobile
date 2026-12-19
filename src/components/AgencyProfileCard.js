import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { PressScale } from './Motion';
import AgencyPreview from './AgencyPreview';

/**
 * On Profile. A personal account: "Run a travel agency?", the way in to
 * registering. An agency: its full card, as customers see it, to edit it.
 */
export default function AgencyProfileCard({ agency, onPress }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  if (agency) {
    // The whole card, as customers see it on a trip. Tap to edit.
    return (
      <PressScale
        onPress={onPress}
        haptic
        accessibilityRole="button"
        accessibilityLabel={`Your agency, ${agency.name}. Edit`}
      >
        <AgencyPreview
          name={agency.name}
          city={agency.city}
          logoUri={agency.logoUrl}
          verified={!!agency.verified}
          contacts={{ whatsApp: !!agency.whatsApp, phone: !!agency.phone, email: !!agency.email, website: !!agency.website }}
        />
        <View style={styles.edit} pointerEvents="none">
          <Ionicons name="pencil" size={12} color={COLORS.textPrimary} />
          <Text style={styles.editText}>Edit</Text>
        </View>
      </PressScale>
    );
  }

  return (
    <PressScale
      style={styles.invite}
      onPress={onPress}
      haptic
      accessibilityRole="button"
      accessibilityLabel="Run a travel agency? Register your agency"
    >
      {/* A little stack of trip "links" with an agency badge: what they'd send. */}
      <View style={styles.art} pointerEvents="none">
        <View style={[styles.sheet, styles.sheetBack]} />
        <View style={[styles.sheet, styles.sheetFront]}>
          <View style={styles.sheetLineWide} />
          <View style={styles.sheetLine} />
          <View style={styles.sheetChip}>
            <Ionicons name="logo-whatsapp" size={9} color={COLORS.white} />
          </View>
        </View>
        <View style={styles.badge}>
          <Ionicons name="briefcase" size={13} color={COLORS.white} />
        </View>
      </View>
      <View style={styles.text}>
        <Text style={styles.inviteTitle}>Run a travel agency?</Text>
        <Text style={styles.inviteSub}>Send customers a trip link instead of a PDF, with your logo on it.</Text>
      </View>
      <View style={styles.arrow}>
        <Ionicons name="arrow-forward" size={16} color={COLORS.white} />
      </View>
    </PressScale>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  text: { flex: 1, minWidth: 0 },
  // Personal account: the invitation
  invite: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_base,
    borderRadius: SIZES.radius_lg,
    // Dark: a deep navy card with a faint rim, not the muddy slate.
    backgroundColor: isDark ? '#1A2A3A' : COLORS.primaryFill,
    borderWidth: isDark ? 1 : 0,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  art: { width: 56, height: 56 },
  sheet: {
    position: 'absolute',
    width: 40,
    height: 48,
    borderRadius: 8,
    // The little trip links stay paper-light in both modes.
    backgroundColor: isDark ? '#E6ECF1' : COLORS.surface,
  },
  sheetBack: { left: 12, top: 0, opacity: 0.35, transform: [{ rotate: '8deg' }] },
  sheetFront: {
    left: 4,
    top: 6,
    padding: 6,
    gap: 4,
    transform: [{ rotate: '-6deg' }],
  },
  sheetLineWide: { height: 4, width: 24, borderRadius: 2, backgroundColor: isDark ? '#BAC6D1' : COLORS.border },
  sheetLine: { height: 4, width: 16, borderRadius: 2, backgroundColor: isDark ? '#BAC6D1' : COLORS.border },
  sheetChip: {
    marginTop: 4,
    width: 18,
    height: 12,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1FA855',
  },
  badge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: isDark ? '#1A2A3A' : COLORS.primary,
  },
  inviteTitle: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  inviteSub: {
    marginTop: 2,
    fontSize: SIZES.xs,
    lineHeight: 17,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.72)',
    includeFontPadding: false,
  },
  arrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
  },
  // Agency: Edit, on the card's corner
  edit: {
    position: 'absolute',
    top: SIZES.spacing_md,
    right: SIZES.spacing_md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: isDark ? COLORS.field : COLORS.backgroundWarm,
  },
  editText: { fontSize: SIZES.xs, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
}));
