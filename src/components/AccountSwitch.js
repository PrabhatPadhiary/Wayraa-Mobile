import React from 'react';
import { View, Text, StyleSheet, Pressable, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons, Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import SheetModal from './SheetModal';
import PersonAvatar from './PersonAvatar';
import { initialsOf } from './AgencyPreview';
import { isAgencyMode, switchAccount, useAccountSwitching } from '../services/agencyMode';
import { cloudinarySized, avatarWidthFor } from '../utils/cloudinary';

/**
 * Switching between an agency account's two sides, like switching accounts
 * on Instagram (services/agencyMode):
 *
 * - SwitchAccountButton: the pill on Profile that opens the sheet.
 * - AccountSwitchSheet: your personal account and your agency, the one
 *   you're on ticked. Tap the other to switch.
 * - AccountSwitchCover: the short "Switching to …" cover over the whole app
 *   while the tabs change underneath (in MainTabs).
 */

/** The agency's logo in a circle; its initials without one. */
export function AgencyLogo({ name, logoUrl, size = 44, style }) {
  const styles = useStyles();
  const ring = { width: size, height: size, borderRadius: size / 2 };
  if (logoUrl) {
    return (
      <Image
        source={{ uri: cloudinarySized(logoUrl, avatarWidthFor(size)) }}
        style={[ring, styles.logo, style]}
        contentFit="cover"
        cachePolicy="memory-disk"
      />
    );
  }
  return (
    <View style={[ring, styles.logoEmpty, style]}>
      <Text style={[styles.logoInitials, { fontSize: Math.round(size * 0.36) }]}>{initialsOf(name) || 'A'}</Text>
    </View>
  );
}

/** "Switch account" pill (Profile, both sides). */
export function SwitchAccountButton({ onPress, label = 'Switch account', style }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  return (
    <TouchableOpacity
      style={[styles.switchPill, style]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    >
      <Ionicons name="swap-horizontal" size={15} color={COLORS.primary} />
      <Text style={styles.switchPillText} numberOfLines={1}>{label}</Text>
      <Feather name="chevron-down" size={14} color={COLORS.textSecondary} />
    </TouchableOpacity>
  );
}

/**
 * @param {boolean} visible
 * @param {() => void} onClose
 * @param {{ name, logoUrl, verified }} agency
 * @param {{ name, photo }} person  you, for the personal row
 */
export function AccountSwitchSheet({ visible, onClose, agency, person }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const onAgency = isAgencyMode();
  if (!agency) return null;

  const choose = (toAgency) => {
    onClose();
    if (toAgency === onAgency) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    // After the sheet has slid away.
    setTimeout(() => switchAccount(toAgency, toAgency
      ? { name: agency.name, image: agency.logoUrl ? { logo: agency.logoUrl } : null }
      : { name: person?.name, image: { photo: person?.photo || null } }), 220);
  };

  const rows = [
    {
      key: 'personal',
      toAgency: false,
      title: person?.name || 'You',
      sub: 'Personal · your own trips, Home and Community',
      art: <PersonAvatar name={person?.name} photoUrl={person?.photo} size={44} />,
    },
    {
      key: 'agency',
      toAgency: true,
      title: agency.name,
      sub: 'Agency · trips for customers, Dashboard',
      art: <AgencyLogo name={agency.name} logoUrl={agency.logoUrl} size={44} />,
    },
  ];

  return (
    <SheetModal visible={visible} onRequestClose={onClose} style={styles.backdrop}>
      <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + SIZES.spacing_base }]}>
        <View style={styles.grabber} />
        <Text style={styles.title} accessibilityRole="header">Switch account</Text>
        <Text style={styles.subtitle}>One sign-in, two sides. Your trips stay where they are.</Text>
        <View style={styles.card}>
          {rows.map((r, i) => {
            const on = r.toAgency === onAgency;
            return (
              <TouchableOpacity
                key={r.key}
                style={[styles.row, i > 0 && styles.rowLine]}
                onPress={() => choose(r.toAgency)}
                activeOpacity={0.75}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${r.title}. ${r.sub}`}
              >
                {r.art}
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{r.title}</Text>
                  <Text style={styles.rowSub} numberOfLines={1}>{r.sub}</Text>
                </View>
                <View style={[styles.radio, on && styles.radioOn]}>
                  {on && <Ionicons name="checkmark" size={14} color={COLORS.white} />}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </SheetModal>
  );
}

/** Over the whole app while switching: who you're becoming, then it fades. */
export function AccountSwitchCover() {
  const styles = useStyles();
  const s = useAccountSwitching();
  if (!s) return null;
  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(320)}
      style={styles.cover}
      pointerEvents="auto"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`Switching to ${s.name}`}
    >
      <Animated.View entering={ZoomIn.duration(320)} style={styles.coverArt}>
        {s.toAgency
          ? <AgencyLogo name={s.name} logoUrl={s.image?.logo} size={84} />
          : <PersonAvatar name={s.name} photoUrl={s.image?.photo} size={84} />}
      </Animated.View>
      <Text style={styles.coverKicker}>Switching to</Text>
      <Text style={styles.coverName} numberOfLines={2}>{s.name}</Text>
    </Animated.View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  logo: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.borderLight },
  logoEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primaryFill },
  logoInitials: { fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },

  switchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  switchPillText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.primary, includeFontPadding: false },

  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {
    paddingTop: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_base,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
    backgroundColor: COLORS.backgroundWarm,
  },
  grabber: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: COLORS.border, marginBottom: SIZES.spacing_md },
  title: { fontSize: SIZES.lg, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  subtitle: {
    marginTop: 2,
    marginBottom: SIZES.spacing_base,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  card: { borderRadius: SIZES.radius_lg, backgroundColor: COLORS.surface, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md, padding: SIZES.spacing_base },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.border },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  rowSub: { marginTop: 2, fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  radioOn: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },

  cover: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 100,
    elevation: 100,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SIZES.spacing_xl,
    backgroundColor: COLORS.backgroundWarm,
  },
  coverArt: { marginBottom: SIZES.spacing_base },
  coverKicker: { fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },
  coverName: {
    marginTop: 4,
    textAlign: 'center',
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
}));
