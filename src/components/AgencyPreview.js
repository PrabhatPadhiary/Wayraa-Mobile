import React from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants';

export const initialsOf = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

const ACTIONS = [
  { key: 'whatsApp', label: 'WhatsApp', icon: 'logo-whatsapp', wa: true },
  { key: 'phone', label: 'Call', icon: 'call' },
  { key: 'email', label: 'Email', icon: 'mail' },
  { key: 'website', label: 'Website', icon: 'globe-outline' },
];

/** "Verified" tick next to an agency's name (Wayraa checked it). */
export function VerifiedTick({ size = 16 }) {
  return <Ionicons name="checkmark-circle" size={size} color={COLORS.success} accessibilityLabel="Verified agency" />;
}

/**
 * The agency as customers see it on a trip: logo, name (with the verified
 * tick) and where, then its contact buttons. White, lifted off the page by
 * a soft layered shadow.
 *
 * @param {{ whatsApp?, phone?, email?, website? }} contacts  truthy = shown
 * @param {(key) => void} [onAction]  makes the actions buttons (on a trip)
 * @param {React.ReactNode} [footer]  replaces the actions (e.g. "Send to customers")
 * @param {() => void} [onPickLogo]   makes the logo a button (with a camera badge)
 */
export default function AgencyPreview({ name, city, logoUri, verified, contacts = {}, onAction, footer, onPickLogo, logoBusy, style }) {
  const shown = ACTIONS.filter((a) => !!contacts[a.key]);
  const logo = (
    <View style={styles.logo}>
      {logoUri ? (
        <Image source={{ uri: logoUri }} style={styles.logoImage} contentFit="cover" transition={150} />
      ) : name?.trim() ? (
        <Text style={styles.initials}>{initialsOf(name)}</Text>
      ) : (
        <Ionicons name="briefcase" size={22} color="rgba(255,255,255,0.85)" />
      )}
      {logoBusy && (
        <View style={styles.logoBusy}>
          <ActivityIndicator color={COLORS.white} />
        </View>
      )}
    </View>
  );

  const action = (a) => {
    const body = (
      <>
        <Ionicons name={a.icon} size={15} color={a.wa ? COLORS.white : COLORS.textPrimary} />
        <Text style={[styles.chipText, a.wa && styles.chipTextWa]}>{a.label}</Text>
      </>
    );
    return onAction ? (
      <Pressable
        key={a.key}
        onPress={() => onAction(a.key)}
        style={({ pressed }) => [styles.chip, a.wa && styles.chipWa, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={a.label}
      >
        {body}
      </Pressable>
    ) : <View key={a.key} style={[styles.chip, a.wa && styles.chipWa]}>{body}</View>;
  };

  return (
    <View style={[styles.card, style]}>
      <View style={styles.row}>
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
        <View style={styles.text}>
          <Text style={styles.kicker}>{verified ? 'VERIFIED TRAVEL AGENCY' : 'YOUR TRAVEL AGENCY'}</Text>
          <View style={styles.nameRow}>
            <Text style={[styles.name, !name?.trim() && styles.placeholder]} numberOfLines={1}>
              {name?.trim() || 'Your agency name'}
            </Text>
            {verified && <VerifiedTick />}
          </View>
          {!!city?.trim() && <Text style={styles.meta} numberOfLines={1}>{city.trim()}</Text>}
        </View>
      </View>

      <View style={styles.footer}>
        {footer || (shown.length ? (
          <View style={styles.chips}>{shown.map(action)}</View>
        ) : (
          <View style={styles.chipEmpty}><Text style={styles.chipEmptyText}>Your contact buttons show here</Text></View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Lifted: a wide soft shadow plus a tight one under the edge (3D), and a
  // faint top highlight.
  card: {
    padding: SIZES.spacing_base + 2,
    borderRadius: 22,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    borderBottomColor: '#E6EBEF',
    shadowColor: '#1C2833',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.12,
    shadowRadius: 26,
    elevation: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  logo: {
    width: 58,
    height: 58,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    shadowColor: '#1C2833',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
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
    right: -4,
    bottom: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  initials: { fontSize: 19, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  text: { flex: 1, minWidth: 0 },
  kicker: { fontSize: 10, letterSpacing: 0.7, fontFamily: 'Poppins_700Bold', color: COLORS.textMuted, includeFontPadding: false },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  name: { flexShrink: 1, fontSize: SIZES.lg, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  placeholder: { color: COLORS.textLight },
  meta: { marginTop: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  footer: { marginTop: SIZES.spacing_base },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.spacing_sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: COLORS.backgroundWarm,
  },
  chipWa: {
    backgroundColor: '#1FA855',
    shadowColor: '#1FA855',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 3,
  },
  chipText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  chipTextWa: { color: COLORS.white },
  chipEmpty: {
    alignSelf: 'flex-start',
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.border,
  },
  chipEmptyText: { fontSize: SIZES.xs, fontFamily: 'Poppins_500Medium', color: COLORS.textMuted, includeFontPadding: false },
});
