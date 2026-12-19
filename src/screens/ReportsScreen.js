import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, StatusBar, ActivityIndicator, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ScreenHeader } from '../components';
import { getOpenReports, removeReported, dismissReports, suspendUser, REPORT_REASONS, AGENCY_REPORT_REASONS } from '../services';
import { showAlert } from '../components/AppDialog';
import { RowListSkeleton } from '../components/skeletons';
import { timeAgo } from '../components/JournalCard';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';

const REASON_LABEL = Object.fromEntries([...REPORT_REASONS, ...AGENCY_REPORT_REASONS].map((r) => [r.key, r.label]));

const KIND_LABEL = { story: 'Story', comment: 'Comment', profile: 'Profile', agency: 'Agency' };

/**
 * Reports to review (moderators only, from Settings or a "New report" push):
 * every reported story, comment, profile and agency, with Remove (or Clear bio) or Dismiss.
 */
export default function ReportsScreen({ navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  // The bottom bar slides away while scrolling down, back on scroll up.
  const onBarScroll = useHideTabBarOnScroll();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  const load = useCallback(async () => {
    try {
      setError('');
      setItems(await getOpenReports());
    } catch (e) {
      setError(e?.message || 'Couldn\'t load reports.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const keyOf = (item) => `${item.kind}:${item.targetId}`;

  const act = async (item, action) => {
    setBusyKey(keyOf(item));
    try {
      if (action === 'remove' || action === 'suspend') await removeReported(item.kind, item.targetId);
      else await dismissReports(item.kind, item.targetId);
      setItems((prev) => prev.filter((i) => keyOf(i) !== keyOf(item)));
      if (action === 'suspend') {
        await suspendUser(item.authorId);
        // Their other reports are moot now: their content is hidden from everyone.
        setItems((prev) => prev.filter((i) => i.authorId !== item.authorId));
        showAlert('Account suspended', `${item.authorName || 'They'} can't use Wayraa signed in any more, and their stories and comments are hidden.`);
      }
    } catch (e) {
      showAlert('Couldn\'t do that', e?.message || 'Please try again.');
    } finally {
      setBusyKey(null);
    }
  };

  const confirmRemove = (item) => {
    if (item.kind === 'agency') {
      const name = item.journalTitle || 'this agency';
      showAlert(
        `Remove ${name}?`,
        'Its agency name, logo and contact details are deleted, and its trips stop showing them. The account and its trips stay; suspend it if the person is the problem.',
        [
          { text: 'Remove agency', style: 'destructive', icon: 'trash-outline', onPress: () => act(item, 'remove') },
          { text: `Remove and suspend ${item.authorName || 'owner'}`, style: 'destructive', icon: 'ban-outline', onPress: () => act(item, 'suspend') },
          { text: 'Cancel', style: 'cancel' },
        ],
        { sheet: true },
      );
      return;
    }
    const profile = item.kind === 'profile';
    const what = item.kind === 'story' ? 'story' : 'comment';
    showAlert(
      profile ? `Clear ${item.authorName || 'their'}'s bio?` : `Remove this ${what}?`,
      profile
        ? 'Their bio is removed. Their name and photo stay; suspend the account if those are the problem.'
        : item.kind === 'story'
          ? 'The story, its photos, likes and comments are deleted for everyone. This can\'t be undone.'
          : 'The comment and its replies are deleted for everyone. This can\'t be undone.',
      [
        { text: profile ? 'Clear bio' : 'Remove', style: 'destructive', icon: 'trash-outline', onPress: () => act(item, 'remove') },
        {
          text: profile ? `Clear bio and suspend ${item.authorName || 'them'}` : `Remove and suspend ${item.authorName || 'author'}`,
          style: 'destructive',
          icon: 'ban-outline',
          onPress: () => act(item, 'suspend'),
        },
        { text: 'Cancel', style: 'cancel' },
      ],
      { sheet: true },
    );
  };

  const openStory = (item) => {
    // Same stack (Home's), so back comes here.
    if (item.kind === 'profile' || item.kind === 'agency') {
      navigation.navigate('UserProfile', { userId: item.targetId, name: item.authorName });
      return;
    }
    navigation.navigate('JournalDetail', {
      journalId: item.journalId,
      title: item.journalTitle,
      focusComments: item.kind === 'comment',
    });
  };

  const renderItem = ({ item }) => {
    const busy = busyKey === keyOf(item);
    const reasons = (item.reasons || []).map((r) => REASON_LABEL[r] || r).join(' · ');
    return (
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <View style={[styles.kind, item.kind === 'story' ? styles.kindStory : item.kind === 'profile' ? styles.kindProfile : item.kind === 'agency' ? styles.kindAgency : styles.kindComment]}>
            <Text style={styles.kindText}>{KIND_LABEL[item.kind] || 'Report'}</Text>
          </View>
          <Text style={styles.meta} numberOfLines={1}>
            {item.reports} {item.reports === 1 ? 'report' : 'reports'} · {timeAgo(item.lastReportedAt)}
          </Text>
        </View>
        <Text style={styles.reasons}>{reasons}</Text>

        <TouchableOpacity onPress={() => openStory(item)} activeOpacity={0.7} accessibilityRole="link">
          <Text style={styles.by} numberOfLines={1}>
            {item.kind === 'story' ? 'By' : item.kind === 'profile' ? 'Profile of' : item.kind === 'agency' ? 'Agency run by' : 'Comment by'} {item.authorName || 'a traveller'}
            {item.kind === 'comment' && item.journalTitle ? ` on “${item.journalTitle}”` : ''}
          </Text>
          {(item.kind === 'story' || item.kind === 'agency') && !!item.journalTitle && <Text style={styles.title}>{item.journalTitle}</Text>}
          {!!item.content && <Text style={styles.content} numberOfLines={6}>{item.content}</Text>}
          {item.kind === 'profile' && !item.content && <Text style={styles.content}>No bio. Check their name and photo.</Text>}
          <Text style={styles.open}>Open {item.kind === 'story' ? 'story' : item.kind === 'profile' || item.kind === 'agency' ? 'profile' : 'in story'} ›</Text>
        </TouchableOpacity>

        {(item.details || []).length > 0 && (
          <View style={styles.details}>
            {item.details.map((d, i) => <Text key={i} style={styles.detail}>“{d}”</Text>)}
          </View>
        )}

        <View style={styles.actions}>
          {busy ? (
            <ActivityIndicator color={COLORS.accent} />
          ) : (
            <>
              <TouchableOpacity style={[styles.button, styles.dismiss]} onPress={() => act(item, 'dismiss')} accessibilityRole="button">
                <Text style={styles.dismissText}>Dismiss</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.button, styles.remove]} onPress={() => confirmRemove(item)} accessibilityRole="button">
                <Text style={styles.removeText}>{item.kind === 'profile' ? 'Clear bio' : item.kind === 'agency' ? 'Remove agency' : 'Remove'}</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    );
  };

  const renderEmpty = () => {
    if (loading) return <RowListSkeleton thumb={42} label="Loading reports" />;
    return (
      <View style={styles.state}>
        <Feather name={error ? 'cloud-off' : 'check-circle'} size={36} color={COLORS.textMuted} />
        <Text style={styles.stateTitle}>{error || 'Nothing to review'}</Text>
        {!error && <Text style={styles.stateText}>Reported stories, comments, profiles and agencies show up here.</Text>}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle={statusBar} />
      <FlatList
        onScroll={onBarScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
        data={items}
        keyExtractor={keyOf}
        renderItem={renderItem}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={[styles.list, { paddingTop: headerHeight + SIZES.spacing_md }]}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={COLORS.accent}
            colors={[COLORS.accent]}
            progressViewOffset={headerHeight}
          />
        )}
      />
      <ScreenHeader
        title="Reports"
        subtitle="Review within 24 hours"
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
  list: { paddingHorizontal: SIZES.spacing_base, paddingBottom: 120, flexGrow: 1 },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  separator: { height: SIZES.spacing_md },
  card: {
    padding: SIZES.spacing_base,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: SIZES.spacing_sm,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_sm },
  kind: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: SIZES.radius_full },
  kindStory: { backgroundColor: isDark ? '#3A2119' : '#FDEBDD' },
  kindComment: { backgroundColor: isDark ? '#1F2B36' : '#E6EEF5' },
  kindProfile: { backgroundColor: isDark ? '#28244A' : '#EDE6F5' },
  kindAgency: { backgroundColor: isDark ? '#1F2B36' : '#E3EEF7' },
  kindText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  meta: { flex: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  reasons: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.error, includeFontPadding: false },
  by: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  title: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, marginTop: 2, includeFontPadding: false },
  content: { fontSize: SIZES.md, fontFamily: 'Poppins_400Regular', color: COLORS.textPrimary, marginTop: 4, includeFontPadding: false },
  open: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.accent, marginTop: 6, includeFontPadding: false },
  details: { gap: 4, paddingLeft: SIZES.spacing_sm, borderLeftWidth: 2, borderLeftColor: COLORS.border },
  detail: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: SIZES.spacing_sm, marginTop: 4, minHeight: 38 },
  button: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: SIZES.radius_full, justifyContent: 'center' },
  dismiss: { backgroundColor: isDark ? '#1F2B36' : '#F0F3F5' },
  dismissText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  remove: { backgroundColor: COLORS.error },
  removeText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  state: { alignItems: 'center', paddingTop: SIZES.spacing_xxl, paddingHorizontal: SIZES.spacing_xl, gap: SIZES.spacing_sm },
  stateTitle: { fontSize: SIZES.lg, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, textAlign: 'center', includeFontPadding: false },
  stateText: { fontSize: SIZES.md, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, textAlign: 'center', includeFontPadding: false },
}));
