import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants';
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
      <View style={styles.row}>
        <View style={[styles.logo, !!agency.logoUrl && styles.logoFramed]}>
          {agency.logoUrl
            ? <Image source={{ uri: agency.logoUrl }} style={styles.logoImage} contentFit="contain" />
            : <Text style={styles.initials}>{initialsOf(agency.name)}</Text>}
        </View>
        <View style={styles.text}>
          <Text style={styles.kicker}>{isOwner ? 'YOUR AGENCY' : 'YOUR TRAVEL AGENCY'}</Text>
          <Text style={styles.name} numberOfLines={1}>{agency.name}</Text>
          {!!agency.city && <Text style={styles.city} numberOfLines={1}>{agency.city}</Text>}
        </View>
      </View>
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
  );
}

const styles = StyleSheet.create({
  // Like the Overview's other cards (Announcements).
  card: {
    marginBottom: SIZES.spacing_md,
    padding: SIZES.spacing_base,
    borderRadius: SIZES.radius_xl,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E9EDF1',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
  },
  // A logo sits inside a clear rounded square (pale, thin border), whatever its shape.
  logoFramed: { backgroundColor: '#F6F8F9', borderWidth: 1, borderColor: '#E3E9ED' },
  logoImage: { position: 'absolute', top: 5, left: 5, right: 5, bottom: 5 },
  initials: { fontSize: SIZES.base, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  text: { flex: 1, minWidth: 0 },
  kicker: { fontSize: 10, letterSpacing: 0.6, fontFamily: 'Poppins_700Bold', color: COLORS.textMuted, includeFontPadding: false },
  name: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  city: { fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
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
