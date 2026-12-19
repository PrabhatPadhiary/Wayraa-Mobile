import React from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS, SIZES, PALETTE } from '../constants';

export const initialsOf = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

const CHIPS = [
  { key: 'whatsApp', label: 'WhatsApp', icon: 'logo-whatsapp', wa: true },
  { key: 'phone', label: 'Call', icon: 'call-outline' },
  { key: 'email', label: 'Email', icon: 'mail-outline' },
  { key: 'website', label: 'Website', icon: 'globe-outline' },
];
const chipIn = FadeIn.duration(200);
const chipOut = FadeOut.duration(120);
const move = LinearTransition.duration(220);

/**
 * The agency as customers see it on a trip (logo, name, city, contact
 * buttons), drawn from what's typed so far. Used live above the agency form
 * and in the "You're an agency now" moment.
 *
 * @param {{ whatsApp?, phone?, email?, website? }} contacts  truthy = filled
 * @param {() => void} [onPickLogo]  makes the logo a button (with a camera badge)
 */
export default function AgencyPreview({ name, city, logoUri, contacts = {}, onPickLogo, logoBusy, style }) {
  const shown = CHIPS.filter((c) => !!contacts[c.key]);
  const logo = (
    <View style={styles.logo}>
      {logoUri ? (
        <Image source={{ uri: logoUri }} style={styles.logoImage} contentFit="cover" transition={150} />
      ) : name?.trim() ? (
        <Text style={styles.initials}>{initialsOf(name)}</Text>
      ) : (
        <Ionicons name="briefcase" size={24} color="rgba(255,255,255,0.85)" />
      )}
      {logoBusy && (
        <View style={styles.logoBusy}>
          <ActivityIndicator color={COLORS.white} />
        </View>
      )}
    </View>
  );

  return (
    <View style={[styles.card, style]}>
      {/* A business card: a slate band on top, the logo over its edge */}
      <LinearGradient colors={[PALETTE.slateDark, PALETTE.slate]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.band}>
        <View style={[styles.bandRing, styles.bandRingA]} />
        <View style={[styles.bandRing, styles.bandRingB]} />
        <Text style={styles.bandKicker}>YOUR TRAVEL AGENCY</Text>
      </LinearGradient>
      <View style={styles.body}>
        <View style={styles.logoWrap}>
          {onPickLogo ? (
            <Pressable
              onPress={onPickLogo}
              disabled={logoBusy}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={logoUri ? 'Change your logo' : 'Add your logo'}
              style={({ pressed }) => [pressed && styles.pressed]}
            >
              {logo}
              <View style={styles.cameraBadge}>
                <Ionicons name={logoUri ? 'pencil' : 'camera'} size={12} color={COLORS.white} />
              </View>
            </Pressable>
          ) : logo}
        </View>
        <Text style={[styles.name, !name?.trim() && styles.placeholder]} numberOfLines={2}>
          {name?.trim() || 'Your agency name'}
        </Text>
        {!!city?.trim() && (
          <View style={styles.cityRow}>
            <Ionicons name="location-sharp" size={13} color={COLORS.accent} />
            <Text style={styles.city} numberOfLines={1}>{city.trim()}</Text>
          </View>
        )}
      <Animated.View style={styles.chips} layout={move}>
        {shown.length ? shown.map((c) => (
          <Animated.View
            key={c.key}
            entering={chipIn}
            exiting={chipOut}
            layout={move}
            style={[styles.chip, c.wa && styles.chipWa]}
          >
            <Ionicons name={c.icon} size={14} color={c.wa ? COLORS.white : COLORS.textPrimary} />
            <Text style={[styles.chipText, c.wa && styles.chipTextWa]}>{c.label}</Text>
          </Animated.View>
        )) : (
          <Animated.View key="empty" entering={chipIn} exiting={chipOut} style={styles.chipEmpty}>
            <Text style={styles.chipEmptyText}>Your contact buttons show here</Text>
          </Animated.View>
        )}
      </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.white,
    shadowColor: '#2B3F51',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 24,
    elevation: 4,
  },
  band: { height: 64, paddingHorizontal: SIZES.spacing_base, paddingTop: 14, overflow: 'hidden' },
  bandKicker: { alignSelf: 'flex-end', fontSize: 10, letterSpacing: 0.8, fontFamily: 'Poppins_700Bold', color: 'rgba(255,255,255,0.75)', includeFontPadding: false },
  bandRing: { position: 'absolute', borderRadius: 999, borderWidth: 18, borderColor: 'rgba(255,255,255,0.05)' },
  bandRingA: { width: 160, height: 160, right: -50, top: -70 },
  bandRingB: { width: 90, height: 90, right: 70, top: 20, borderColor: 'rgba(217,72,28,0.18)', borderWidth: 12 },
  body: { paddingHorizontal: SIZES.spacing_base, paddingBottom: SIZES.spacing_base },
  logoWrap: { alignSelf: 'flex-start', marginTop: -32 },
  cityRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.96 }] },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: COLORS.white,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
  },
  // The logo fills its rounded square.
  logoImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  logoBusy: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(28,40,51,0.45)',
  },
  cameraBadge: {
    position: 'absolute',
    right: -5,
    bottom: -5,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  initials: { fontSize: 20, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  name: { marginTop: SIZES.spacing_sm, fontSize: SIZES.lg + 2, lineHeight: 26, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  placeholder: { color: COLORS.textLight },
  city: { flexShrink: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.spacing_sm, marginTop: SIZES.spacing_md, minHeight: 34 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: COLORS.backgroundWarm,
  },
  chipWa: { backgroundColor: '#1FA855' },
  chipText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  chipTextWa: { color: COLORS.white },
  chipEmpty: {
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 999,
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.border,
  },
  chipEmptyText: { fontSize: SIZES.xs, fontFamily: 'Poppins_500Medium', color: COLORS.textMuted, includeFontPadding: false },
});
