import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, StatusBar, Linking } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import useAuth from '../hooks/useAuth';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { useOnReconnect } from '../hooks/useNetwork';
import { getMyAgency, peekMyAgency, peekMyProfile } from '../services';
import { useMyPhoto } from '../services/profileService';
import AgencyProfileCard from '../components/AgencyProfileCard';
import { VerifiedTick } from '../components/AgencyPreview';
import { AgencyLogo, AccountSwitchSheet, SwitchAccountButton } from '../components/AccountSwitch';

/**
 * Agency mode's Profile tab (services/agencyMode): the agency, its card as
 * customers see it (tap to edit), whether it's verified, Switch account
 * (back to your personal side) and Settings.
 */
export default function AgencyAccountScreen({ navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const insets = useSafeAreaInsets();
  const onBarScroll = useHideTabBarOnScroll();
  const { user: firebaseUser } = useAuth();
  const photo = useMyPhoto(firebaseUser?.photoURL);
  const [agency, setAgency] = useState(() => peekMyAgency() || null);
  const [refreshing, setRefreshing] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);

  const load = useCallback(() => {
    getMyAgency().then((a) => { if (a) setAgency(a); }).catch(() => {}).finally(() => setRefreshing(false));
  }, []);
  useOnReconnect(load);
  useFocusEffect(useCallback(() => {
    const known = peekMyAgency();
    if (known) setAgency(known);
    load();
  }, [load]));

  const personName = peekMyProfile()?.name || firebaseUser?.displayName || 'You';
  const editAgency = () => navigation.navigate('AgencyProfile');
  const site = agency?.website ? (/^https?:\/\//i.test(agency.website) ? agency.website : `https://${agency.website}`) : null;

  const rows = [
    { key: 'edit', icon: 'edit-2', label: 'Edit agency details', sub: 'Name, logo, phone, WhatsApp, email, website', onPress: editAgency },
    site && { key: 'site', icon: 'globe', label: 'Open your website', sub: agency.website, onPress: () => Linking.openURL(site).catch(() => {}) },
    { key: 'settings', icon: 'settings', label: 'Settings', sub: 'Notifications, account, sign out', onPress: () => navigation.navigate('Settings') },
  ].filter(Boolean);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle={statusBar} />
      <ScrollView
        onScroll={onBarScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + SIZES.spacing_xl }]}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={COLORS.accent}
            colors={[COLORS.accent]}
            progressViewOffset={insets.top}
          />
        )}
      >
        {/* The agency, centred. */}
        <View style={styles.hero}>
          <TouchableOpacity onPress={editAgency} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Edit your agency's logo and details">
            <AgencyLogo name={agency?.name} logoUrl={agency?.logoUrl} size={92} />
          </TouchableOpacity>
          <Text style={styles.name} numberOfLines={2} accessibilityRole="header">{agency?.name || 'Your agency'}</Text>
          {agency?.verified ? (
            <View style={styles.badgeRow}><VerifiedTick /></View>
          ) : (
            <View style={styles.pendingPill}>
              <Ionicons name="hourglass-outline" size={12} color={COLORS.primaryLight} />
              <Text style={styles.pendingPillText}>Waiting for verification</Text>
            </View>
          )}
          {!!agency?.city && <Text style={styles.city} numberOfLines={1}>{agency.city}</Text>}
          <SwitchAccountButton onPress={() => setSwitchOpen(true)} style={styles.switch} />
        </View>

        {/* The card customers see on every trip. */}
        {!!agency && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>On every trip you send</Text>
            <AgencyProfileCard agency={agency} onPress={editAgency} />
          </View>
        )}

        <View style={[styles.section, styles.list]}>
          {rows.map((r, i) => (
            <TouchableOpacity
              key={r.key}
              style={[styles.row, i > 0 && styles.rowLine]}
              onPress={r.onPress}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={r.label}
            >
              <View style={styles.rowIcon}><Feather name={r.icon} size={16} color={COLORS.primary} /></View>
              <View style={styles.rowText}>
                <Text style={styles.rowLabel}>{r.label}</Text>
                {!!r.sub && <Text style={styles.rowSub} numberOfLines={1}>{r.sub}</Text>}
              </View>
              <Feather name="chevron-right" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.footnote}>
          Signed in as {personName}. Switch account takes you back to your own trips, Home and Community.
        </Text>
      </ScrollView>

      <AccountSwitchSheet
        visible={switchOpen}
        onClose={() => setSwitchOpen(false)}
        agency={agency}
        person={{ name: personName, photo }}
      />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.backgroundWarm },
  content: { paddingHorizontal: SIZES.spacing_base, paddingBottom: 140 },

  hero: { alignItems: 'center' },
  name: {
    marginTop: SIZES.spacing_md,
    textAlign: 'center',
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  badgeRow: { marginTop: SIZES.spacing_sm },
  pendingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: SIZES.spacing_sm,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: COLORS.border,
  },
  pendingPillText: { fontSize: 11, fontFamily: 'Poppins_600SemiBold', color: COLORS.primaryLight, includeFontPadding: false },
  city: { marginTop: 6, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  switch: { marginTop: SIZES.spacing_base },

  section: { marginTop: SIZES.spacing_xl },
  sectionTitle: {
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  list: { borderRadius: SIZES.radius_lg, backgroundColor: COLORS.surface, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md, padding: SIZES.spacing_base },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.border },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.backgroundWarm,
  },
  rowText: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: SIZES.md, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
  rowSub: { marginTop: 2, fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  footnote: {
    marginTop: SIZES.spacing_lg,
    textAlign: 'center',
    fontSize: SIZES.xs,
    lineHeight: 18,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
  },
}));
