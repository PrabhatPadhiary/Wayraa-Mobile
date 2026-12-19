import React, { useEffect, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { Modal, View, Text, StyleSheet, TouchableOpacity, Pressable, Platform } from 'react-native';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

/**
 * The trip's invite QR, big enough to scan from across a table. A friend
 * points their phone camera at it and lands on the trip's join page (the
 * app on Android, the website on iPhone). A switch picks whether they join
 * as an Editor or a Viewer. "Share link" sends the same link another way.
 *
 * @param {boolean} visible
 * @param {string} tripName
 * @param {object|null} links    the trip's invite links: { member: { link }, viewer: { link } }
 * @param {'member'|'viewer'} [initialRole='member']  shown first each time it opens
 * @param {(role: string, link: string) => void} onShare
 * @param {() => void} onClose
 * @param {string[]} [joined]   people who joined while it's open (live), newest last
 */
export default function InviteQrSheet({ visible, tripName, links, initialRole = 'member', onShare, onClose, joined = [] }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const [role, setRole] = useState(initialRole);
  useEffect(() => { if (visible) setRole(initialRole); }, [visible, initialRole]);
  const link = links?.[role]?.link || null;
  const roleName = role === 'viewer' ? 'Viewer' : 'Editor';
  // Someone just joined: a success buzz (the banner says who).
  const seen = useRef(joined.length);
  useEffect(() => {
    if (visible && joined.length > seen.current) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    seen.current = joined.length;
  }, [joined.length, visible]);
  const joinedText = joined.length === 1 ? `${joined[0]} joined the trip`
    : joined.length === 2 ? `${joined[0]} and ${joined[1]} joined`
      : `${joined[joined.length - 1]} and ${joined.length - 1} others joined`;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        {/* Blur the trip page behind so only the card reads. iPhone only:
            Android can't blur through a Modal, so it gets a deeper shade. */}
        {Platform.OS === 'ios' && <BlurView intensity={28} tint="dark" style={styles.fill} pointerEvents="none" />}
        <View style={[styles.fill, styles.shade]} pointerEvents="none" />
        <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.card, { marginBottom: insets.bottom + SIZES.spacing_lg }]}>
          <TouchableOpacity style={styles.close} onPress={onClose} accessibilityLabel="Close" hitSlop={8}>
            <Feather name="x" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
          {joined.length > 0 && (
            <View style={styles.joined} accessibilityLiveRegion="polite" accessible accessibilityLabel={joinedText}>
              <Ionicons name="checkmark-circle" size={18} color="#2F7A52" />
              <Text style={styles.joinedText} numberOfLines={1}>{joinedText}</Text>
            </View>
          )}
          <Text style={styles.eyebrow}>SCAN TO JOIN</Text>
          <Text style={styles.title} numberOfLines={2}>{tripName}</Text>
          {/* Who joins as what: Editor (can add and edit) or Viewer (view only). */}
          <View style={styles.roles} accessibilityRole="radiogroup">
            {[['member', 'Editor'], ['viewer', 'Viewer']].map(([key, label]) => {
              const on = role === key;
              return (
                <TouchableOpacity
                  key={key}
                  style={[styles.role, on && styles.roleOn]}
                  onPress={() => {
                    if (!on) Haptics.selectionAsync().catch(() => {});
                    setRole(key);
                  }}
                  activeOpacity={0.85}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Join as ${label}`}
                >
                  <Text style={[styles.roleText, on && styles.roleTextOn]}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={[styles.qr, styles.qrUnderRoles]} accessible accessibilityLabel={`QR code to join ${tripName} as ${roleName}`}>
            {link
              ? <QRCode value={link} size={220} color={COLORS.textPrimary} backgroundColor={COLORS.white} ecl="M" />
              : <Text style={styles.noLink}>Invite link not available. Check your connection.</Text>}
          </View>
          <Text style={styles.hint}>
            {role === 'viewer'
              ? "Point a phone camera at the code. They'll join as a Viewer and can only view the trip."
              : "Point a phone camera at the code. They'll join as an Editor and can add and edit plans."}
          </Text>
          <TouchableOpacity style={styles.share} onPress={() => onShare(role, link)} disabled={!link} activeOpacity={0.88} accessibilityRole="button">
            <Ionicons name="share-outline" size={18} color={COLORS.white} />
            <Text style={styles.shareText}>Share link instead</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SIZES.spacing_lg,
  },
  shade: {
    backgroundColor: Platform.OS === 'ios' ? 'rgba(16, 24, 32, 0.45)' : 'rgba(16, 24, 32, 0.78)',
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 28,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    padding: SIZES.spacing_lg,
  },
  close: {
    position: 'absolute',
    top: SIZES.spacing_md,
    right: SIZES.spacing_md,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.backgroundWarm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // "Satish joined the trip": live, while the code is up.
  joined: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '82%',
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
    backgroundColor: isDark ? '#17302A' : '#E7F4EC',
    marginBottom: SIZES.spacing_sm,
  },
  joinedText: {
    flexShrink: 1,
    fontSize: SIZES.sm + 1,
    fontFamily: 'Poppins_600SemiBold',
    color: isDark ? COLORS.success : '#2F7A52',
    includeFontPadding: false,
  },
  eyebrow: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_700Bold',
    letterSpacing: 1.4,
    color: COLORS.accentText,
    marginTop: SIZES.spacing_xs,
    includeFontPadding: false,
  },
  title: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    textAlign: 'center',
    marginTop: 2,
    paddingHorizontal: SIZES.spacing_xl,
    includeFontPadding: false,
  },
  qr: {
    marginTop: SIZES.spacing_lg,
    padding: SIZES.spacing_md,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    minHeight: 244,
    minWidth: 244,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Editor / Viewer switch above the code.
  roles: {
    flexDirection: 'row',
    marginTop: SIZES.spacing_md,
    padding: 3,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.backgroundWarm,
  },
  role: {
    minWidth: 96,
    height: 36,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: SIZES.radius_full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleOn: {
    backgroundColor: COLORS.surface,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  roleText: {
    fontSize: SIZES.sm + 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  roleTextOn: {
    color: COLORS.textPrimary,
  },
  qrUnderRoles: {
    marginTop: SIZES.spacing_md,
  },
  noLink: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    textAlign: 'center',
    maxWidth: 200,
    includeFontPadding: false,
  },
  hint: {
    fontSize: SIZES.sm + 1,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: SIZES.spacing_md,
    includeFontPadding: false,
  },
  share: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    alignSelf: 'stretch',
    minHeight: 50,
    marginTop: SIZES.spacing_lg,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accentDeep,
  },
  shareText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
}));
