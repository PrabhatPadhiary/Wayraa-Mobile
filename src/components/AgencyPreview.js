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
 * tick), "Travel agency · where", then its contact actions. Minimal: white,
 * a hairline, no decoration.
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
        <View style={[styles.actionIcon, a.wa && styles.actionIconWa]}>
          <Ionicons name={a.icon} size={18} color={a.wa ? COLORS.white : COLORS.textPrimary} />
        </View>
        <Text style={styles.actionLabel}>{a.label}</Text>
      </>
    );
    return onAction ? (
      <Pressable
        key={a.key}
        onPress={() => onAction(a.key)}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={a.label}
      >
        {body}
      </Pressable>
    ) : <View key={a.key} style={styles.action}>{body}</View>;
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
          <View style={styles.nameRow}>
            <Text style={[styles.name, !name?.trim() && styles.placeholder]} numberOfLines={1}>
              {name?.trim() || 'Your agency name'}
            </Text>
            {verified && <VerifiedTick />}
          </View>
          <Text style={styles.meta} numberOfLines={1}>
            {verified ? 'Verified travel agency' : 'Travel agency'}{city?.trim() ? ` · ${city.trim()}` : ''}
          </Text>
        </View>
      </View>

      <View style={styles.divider} />
      {footer || (shown.length ? (
        <View style={styles.actions}>{shown.map(action)}</View>
      ) : (
        <Text style={styles.noActions}>Your contact buttons show here</Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: SIZES.spacing_base + 2,
    borderRadius: 22,
    backgroundColor: COLORS.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#DDE3E8',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  pressed: { opacity: 0.75 },
  logo: {
    width: 52,
    height: 52,
    borderRadius: 15,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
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
  initials: { fontSize: 18, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  text: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  name: { flexShrink: 1, fontSize: 17, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  placeholder: { color: COLORS.textLight },
  meta: { marginTop: 2, fontSize: 13, fontFamily: 'Poppins_400Regular', color: COLORS.textMuted, includeFontPadding: false },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: SIZES.spacing_base, backgroundColor: '#E3E9ED' },
  actions: { flexDirection: 'row' },
  action: { flex: 1, alignItems: 'center', gap: 6 },
  actionIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.backgroundWarm,
  },
  actionIconWa: { backgroundColor: '#1FA855' },
  actionLabel: { fontSize: 12, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },
  noActions: { textAlign: 'center', fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textLight, includeFontPadding: false },
});
