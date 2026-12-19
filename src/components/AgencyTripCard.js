import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS, SIZES, PALETTE } from '../constants';
import { agencyContactLinks } from '../services';

const initialsOf = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

/**
 * On an agency trip's Overview: the agency that made it. Customers get its
 * WhatsApp / Call / Email buttons; the agency (and its editors) get
 * "Send to customers" instead.
 */
export default function AgencyTripCard({ agency, tripName, isOwner, onSend }) {
  if (!agency) return null;
  const links = agencyContactLinks(agency, tripName);
  const open = (url) => url && Linking.openURL(url).catch(() => {});
  const staff = isOwner || !!onSend;

  return (
    <View style={styles.card}>
      {/* A business card: a slate band on top, the logo over its edge */}
      <LinearGradient colors={[PALETTE.slateDark, PALETTE.slate]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.band}>
        <View style={[styles.bandRing, styles.bandRingA]} />
        <View style={[styles.bandRing, styles.bandRingB]} />
        <Text style={styles.kicker}>{isOwner ? 'YOUR AGENCY' : 'YOUR TRAVEL AGENCY'}</Text>
      </LinearGradient>
      <View style={styles.body}>
      <View style={styles.logo}>
        {agency.logoUrl
          ? <Image source={{ uri: agency.logoUrl }} style={styles.logoImage} contentFit="cover" />
          : <Text style={styles.initials}>{initialsOf(agency.name)}</Text>}
      </View>
      <Text style={styles.name} numberOfLines={2}>{agency.name}</Text>
      {!!agency.city && (
        <View style={styles.cityRow}>
          <Ionicons name="location-sharp" size={13} color={COLORS.accent} />
          <Text style={styles.city} numberOfLines={1}>{agency.city}</Text>
        </View>
      )}
      <View style={styles.chips}>
        {staff && onSend ? (
          <TouchableOpacity style={[styles.chip, styles.chipDark]} onPress={onSend} accessibilityRole="button">
            <Ionicons name="paper-plane-outline" size={15} color={COLORS.white} />
            <Text style={[styles.chipText, styles.chipTextLight]}>Send to customers</Text>
          </TouchableOpacity>
        ) : (
          <>
            {!!links.whatsApp && (
              <TouchableOpacity style={[styles.chip, styles.chipWa]} onPress={() => open(links.whatsApp)} accessibilityRole="button">
                <Ionicons name="logo-whatsapp" size={16} color={COLORS.white} />
                <Text style={[styles.chipText, styles.chipTextLight]}>WhatsApp</Text>
              </TouchableOpacity>
            )}
            {!!links.call && (
              <TouchableOpacity style={styles.chip} onPress={() => open(links.call)} accessibilityRole="button">
                <Ionicons name="call-outline" size={15} color={COLORS.textPrimary} />
                <Text style={styles.chipText}>Call</Text>
              </TouchableOpacity>
            )}
            {!!links.email && (
              <TouchableOpacity style={styles.chip} onPress={() => open(links.email)} accessibilityRole="button">
                <Ionicons name="mail-outline" size={15} color={COLORS.textPrimary} />
                <Text style={styles.chipText}>Email</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Like the Overview's other cards (Announcements).
  card: {
    marginBottom: SIZES.spacing_md,
    overflow: 'hidden',
    borderRadius: SIZES.radius_xl,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E9EDF1',
  },
  band: { height: 60, paddingHorizontal: SIZES.spacing_base, paddingTop: 13, overflow: 'hidden' },
  bandRing: { position: 'absolute', borderRadius: 999, borderWidth: 18, borderColor: 'rgba(255,255,255,0.05)' },
  bandRingA: { width: 160, height: 160, right: -50, top: -70 },
  bandRingB: { width: 90, height: 90, right: 70, top: 18, borderColor: 'rgba(217,72,28,0.18)', borderWidth: 12 },
  body: { paddingHorizontal: SIZES.spacing_base, paddingBottom: SIZES.spacing_base },
  cityRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  logo: {
    marginTop: -28,
    width: 56,
    height: 56,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: COLORS.white,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
  },
  // The logo fills its rounded square.
  logoImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  initials: { fontSize: SIZES.base, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  kicker: { alignSelf: 'flex-end', fontSize: 10, letterSpacing: 0.8, fontFamily: 'Poppins_700Bold', color: 'rgba(255,255,255,0.75)', includeFontPadding: false },
  name: { marginTop: SIZES.spacing_sm, fontSize: SIZES.lg, lineHeight: 24, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  city: { flexShrink: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.spacing_sm, marginTop: SIZES.spacing_md },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#EEF2F4',
  },
  chipWa: { backgroundColor: '#1FA855' },
  chipDark: { backgroundColor: COLORS.textPrimary },
  chipText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  chipTextLight: { color: COLORS.white },
});
