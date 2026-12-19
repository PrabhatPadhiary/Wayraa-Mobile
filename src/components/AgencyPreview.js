import React from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

export const initialsOf = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

// WhatsApp is the main button; the rest sit under it as equal tiles.
const TILES = [
  { key: 'phone', label: 'Call', icon: 'call-outline' },
  { key: 'email', label: 'Email', icon: 'mail-outline' },
  { key: 'website', label: 'Website', icon: 'globe-outline' },
];

/** "Verified" next to an agency's name (Wayraa checked it): a seal and the word. */
export function VerifiedTick({ size = 14 }) {
  const { isDark } = useTheme();
  const green = isDark ? '#6FD29A' : VERIFIED_GREEN;
  return (
    <View style={[badge.wrap, isDark && { backgroundColor: 'rgba(93,181,133,0.16)' }]} accessible accessibilityLabel="Verified agency">
      <MaterialCommunityIcons name="check-decagram" size={size} color={green} />
      <Text style={[badge.text, { color: green }]}>Verified</Text>
    </View>
  );
}

const VERIFIED_GREEN = '#237A4B';
const badge = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 0,
    paddingLeft: 5,
    paddingRight: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: '#E6F4EC',
  },
  text: { fontSize: 11, fontFamily: 'Poppins_600SemiBold', color: VERIFIED_GREEN, includeFontPadding: false },
});

/**
 * The agency as customers see it on a trip, centred: "Trip planned by", the
 * round logo, name (with the verified tick) and where, then a dark "Chat on
 * WhatsApp" button over equal Call / Email / Website tiles.
 *
 * @param {{ whatsApp?, phone?, email?, website? }} contacts  truthy = shown
 * @param {(key) => void} [onAction]  makes the actions buttons (on a trip)
 * @param {React.ReactNode} [footer]  replaces the actions (e.g. "Send to customers")
 * @param {() => void} [onPickLogo]   makes the logo a button (with a camera badge)
 */
export default function AgencyPreview({ name, city, logoUri, verified, contacts = {}, onAction, footer, onPickLogo, logoBusy, style }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const tiles = TILES.filter((t) => !!contacts[t.key]);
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

  // A Pressable on a trip, a plain View in the preview.
  const Btn = ({ k, label, style: s, children }) => (onAction ? (
    <Pressable
      onPress={() => onAction(k)}
      style={({ pressed }) => [s, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {children}
    </Pressable>
  ) : <View style={s}>{children}</View>);

  const actions = contacts.whatsApp || tiles.length ? (
    <>
      {!!contacts.whatsApp && (
        <Btn k="whatsApp" label="Chat on WhatsApp" style={styles.wa}>
          <Ionicons name="logo-whatsapp" size={17} color={COLORS.white} />
          <Text style={styles.waText}>Chat on WhatsApp</Text>
        </Btn>
      )}
      {tiles.length > 0 && (
        <View style={styles.tiles}>
          {tiles.map((t) => (
            <Btn key={t.key} k={t.key} label={t.label} style={styles.tile}>
              <Ionicons name={t.icon} size={18} color={COLORS.textPrimary} />
              <Text style={styles.tileText}>{t.label}</Text>
            </Btn>
          ))}
        </View>
      )}
    </>
  ) : (
    <View style={styles.empty}><Text style={styles.emptyText}>Your contact buttons show here</Text></View>
  );

  return (
    <View style={[styles.card, style]}>
      <Text style={styles.kicker}>TRIP PLANNED BY</Text>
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
            <Ionicons name={logoUri ? 'pencil' : 'camera'} size={11} color={COLORS.white} />
          </View>
        </Pressable>
      ) : logo}
      <View style={styles.nameRow}>
        <Text style={[styles.name, !name?.trim() && styles.placeholder]} numberOfLines={1}>
          {name?.trim() || 'Your agency name'}
        </Text>
      </View>
      {verified && <View style={styles.verified}><VerifiedTick /></View>}
      {!!city?.trim() && (
        <View style={styles.metaRow}>
          <Ionicons name="location-outline" size={13} color={COLORS.textMuted} />
          <Text style={styles.meta} numberOfLines={1}>{city.trim()}</Text>
        </View>
      )}
      <View style={styles.footer}>{footer || actions}</View>
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  // Lifted: a wide soft shadow plus a darker bottom edge (3D).
  card: {
    alignItems: 'center',
    paddingTop: SIZES.spacing_base + 4,
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: SIZES.spacing_base,
    borderRadius: 24,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    // Dark: a soft lit top edge instead of the white rim, and a deeper shadow.
    borderColor: isDark ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.9)',
    borderBottomColor: isDark ? 'rgba(255,255,255,0.03)' : '#E6EBEF',
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: isDark ? 0.45 : 0.1,
    shadowRadius: 26,
    elevation: 6,
  },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  kicker: { fontSize: 10, letterSpacing: 1, fontFamily: 'Poppins_600SemiBold', color: COLORS.textMuted, includeFontPadding: false },
  logo: {
    marginTop: SIZES.spacing_md,
    width: 68,
    height: 68,
    borderRadius: 34,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primaryFill,
  },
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
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: COLORS.surface,
  },
  initials: { fontSize: 22, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: SIZES.spacing_md, maxWidth: '100%' },
  name: { flexShrink: 1, fontSize: SIZES.lg + 1, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  placeholder: { color: COLORS.textLight },
  verified: { marginTop: 6 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3, maxWidth: '100%' },
  meta: { flexShrink: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  footer: { alignSelf: 'stretch', marginTop: SIZES.spacing_base, gap: SIZES.spacing_sm },
  wa: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    // Dark: WhatsApp's own green, so the main button still stands out.
    backgroundColor: isDark ? '#1E8A4C' : COLORS.inkFill,
  },
  waText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  tiles: { flexDirection: 'row', gap: SIZES.spacing_sm },
  tile: {
    flex: 1,
    height: 62,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 14,
    backgroundColor: isDark ? COLORS.field : COLORS.backgroundWarm,
  },
  tileText: { fontSize: SIZES.xs, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
  empty: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.border,
  },
  emptyText: { fontSize: SIZES.xs, fontFamily: 'Poppins_500Medium', color: COLORS.textMuted, includeFontPadding: false },
}));
