import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants';
import { PressScale } from './Motion';
import { initialsOf, VerifiedTick } from './AgencyPreview';

/**
 * On Profile. A personal account: "Run a travel agency?", the way in to
 * registering. An agency: its logo and name, to edit it.
 */
export default function AgencyProfileCard({ agency, onPress }) {
  if (agency) {
    return (
      <PressScale
        style={styles.mine}
        onPress={onPress}
        haptic
        accessibilityRole="button"
        accessibilityLabel={`Your agency, ${agency.name}. Edit`}
      >
        <View style={styles.logo}>
          {agency.logoUrl
            ? <Image source={{ uri: agency.logoUrl }} style={styles.logoImage} contentFit="cover" />
            : <Text style={styles.initials}>{initialsOf(agency.name)}</Text>}
        </View>
        <View style={styles.text}>
          <Text style={styles.kicker}>YOUR AGENCY</Text>
          <View style={styles.nameRow}>
            <Text style={styles.mineName} numberOfLines={1}>{agency.name}</Text>
            {!!agency.verified && <VerifiedTick size={15} />}
          </View>
          <Text style={styles.mineSub} numberOfLines={1}>{agency.city ? `${agency.city} · ` : ''}On every trip you send</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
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

const styles = StyleSheet.create({
  text: { flex: 1, minWidth: 0 },
  // Personal account: the invitation
  invite: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_base,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.primary,
  },
  art: { width: 56, height: 56 },
  sheet: {
    position: 'absolute',
    width: 40,
    height: 48,
    borderRadius: 8,
    backgroundColor: COLORS.white,
  },
  sheetBack: { left: 12, top: 0, opacity: 0.35, transform: [{ rotate: '8deg' }] },
  sheetFront: {
    left: 4,
    top: 6,
    padding: 6,
    gap: 4,
    transform: [{ rotate: '-6deg' }],
  },
  sheetLineWide: { height: 4, width: 24, borderRadius: 2, backgroundColor: COLORS.border },
  sheetLine: { height: 4, width: 16, borderRadius: 2, backgroundColor: COLORS.border },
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
    borderColor: COLORS.primary,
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
  // Agency: your agency
  mine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
  },
  // The logo fills its rounded square.
  logoImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  initials: { fontSize: SIZES.base, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  kicker: { fontSize: 10, letterSpacing: 0.6, fontFamily: 'Poppins_700Bold', color: COLORS.accentDeep, includeFontPadding: false },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  mineName: { flexShrink: 1, fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  mineSub: { fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
});
