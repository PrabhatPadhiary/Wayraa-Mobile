import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, FlatList, StatusBar, ActivityIndicator, RefreshControl, TouchableOpacity, Switch, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ScreenHeader } from '../components';
import { showAlert } from '../components/AppDialog';
import { initialsOf, VerifiedTick } from '../components/AgencyPreview';
import { getAllAgencies, setAgencyVerified } from '../services';

/**
 * Agencies to verify (moderators, from Settings). Every agency with its
 * owner and contact; after talking to them, switch on "Verified" and their
 * trips show the tick. Unverified ones first.
 */
export default function VerifyAgenciesScreen({ navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const [headerHeight, setHeaderHeight] = useState(0);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const all = await getAllAgencies();
      setList([...all].sort((a, b) => Number(a.verified) - Number(b.verified)));
    } catch (e) {
      setError(e?.message || 'Couldn\'t load agencies.');
      setList((prev) => prev || []);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggle = async (a, on) => {
    setBusy(a.userId);
    setList((prev) => prev.map((x) => (x.userId === a.userId ? { ...x, verified: on } : x)));
    try {
      await setAgencyVerified(a.userId, on);
    } catch (e) {
      setList((prev) => prev.map((x) => (x.userId === a.userId ? { ...x, verified: !on } : x)));
      showAlert('Couldn\'t change it', e?.message || 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const call = (phone) => phone && Linking.openURL(`tel:${String(phone).replace(/[^\d+]/g, '')}`).catch(() => {});

  const renderItem = ({ item: a }) => (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.logo}>
          {a.logoUrl
            ? <Image source={{ uri: a.logoUrl }} style={styles.logoImage} contentFit="cover" />
            : <Text style={styles.initials}>{initialsOf(a.name)}</Text>}
        </View>
        <View style={styles.text}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>{a.name}</Text>
          </View>
          {a.verified && <View style={styles.verified}><VerifiedTick /></View>}
          <Text style={styles.meta} numberOfLines={1}>{[a.city, a.ownerName].filter(Boolean).join(' · ')}</Text>
          {!!a.ownerEmail && <Text style={styles.meta} numberOfLines={1}>{a.ownerEmail}</Text>}
        </View>
      </View>
      <View style={styles.footer}>
        {a.phone ? (
          <TouchableOpacity style={styles.callChip} onPress={() => call(a.phone)} accessibilityRole="button" accessibilityLabel={`Call ${a.name}`}>
            <Ionicons name="call-outline" size={14} color={COLORS.textPrimary} />
            <Text style={styles.callText}>{a.phone}</Text>
          </TouchableOpacity>
        ) : <View />}
        <View style={styles.switchWrap}>
          <Text style={[styles.switchLabel, a.verified && styles.switchLabelOn]}>Verified</Text>
          <Switch
            value={!!a.verified}
            onValueChange={(on) => toggle(a, on)}
            disabled={busy === a.userId}
            trackColor={{ true: COLORS.success, false: COLORS.border }}
            thumbColor={COLORS.white}
            ios_backgroundColor={COLORS.border}
            accessibilityLabel={`Verified: ${a.name}`}
          />
        </View>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle={statusBar} />
      {list === null ? (
        <ActivityIndicator color={COLORS.accent} style={[styles.loading, { marginTop: headerHeight + 40 }]} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(a) => a.userId}
          renderItem={renderItem}
          contentContainerStyle={[styles.content, { paddingTop: headerHeight + SIZES.spacing_md }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} progressViewOffset={headerHeight} />}
          ListHeaderComponent={!!error && <Text style={styles.error}>{error}</Text>}
          ListEmptyComponent={!error && <Text style={styles.empty}>No agencies yet.</Text>}
        />
      )}
      <ScreenHeader
        title="Agencies"
        subtitle="Verify after you've spoken to them"
        titleStyle={styles.headerTitle}
        onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
        left={(
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={24} color={COLORS.textPrimary} />
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.backgroundWarm },
  content: { paddingHorizontal: SIZES.spacing_base, paddingBottom: 140, gap: SIZES.spacing_md },
  loading: { alignSelf: 'center' },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: SIZES.lg + 2, lineHeight: 26 },
  card: { padding: SIZES.spacing_base, borderRadius: SIZES.radius_lg, backgroundColor: COLORS.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md },
  logo: { width: 48, height: 48, borderRadius: 14, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primaryFill },
  logoImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  initials: { fontSize: SIZES.base, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  text: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verified: { alignSelf: 'flex-start', marginTop: 3, marginBottom: 2 },
  name: { flexShrink: 1, fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  meta: { fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: SIZES.spacing_md },
  callChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: COLORS.backgroundWarm },
  callText: { fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
  switchWrap: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_sm },
  switchLabel: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textMuted, includeFontPadding: false },
  switchLabelOn: { color: COLORS.success },
  error: { marginBottom: SIZES.spacing_md, textAlign: 'center', fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: COLORS.error },
  empty: { marginTop: 40, textAlign: 'center', fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textMuted },
}));
