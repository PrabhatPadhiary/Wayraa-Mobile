import React, { useState, useCallback, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, StatusBar, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ScreenHeader, JournalCard, EmptyState } from '../components';
import { getLikedJournals, getStoredUser, toggleLike, setLiked, primeJournal, prefetchJournal } from '../services';
import { openStoryMenu, isMyStory } from '../utils/storyActions';
import { RowListSkeleton } from '../components/skeletons';
import RefreshSpinner from '../components/RefreshSpinner';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { loadFailureKind } from '../hooks/useNetwork';

// Why it failed, in words (no internet vs our server down vs anything else).
function failureText(e, fallback) {
  const kind = loadFailureKind(e);
  if (kind === 'offline') return 'You\'re offline. Connect to the internet and try again.';
  if (kind === 'server') return 'Wayraa isn\'t responding right now. Try again in a moment.';
  return e?.message || fallback;
}

/**
 * Liked stories: the stories you hearted, most recently liked first. Opened
 * from the ⋯ menu in Community. Unliking one here keeps it on the list until
 * the next refresh, so a slip of the thumb can be undone.
 */
export default function LikedStoriesScreen({ navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const onBarScroll = useHideTabBarOnScroll();
  const [stories, setStories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [headerHeight, setHeaderHeight] = useState(0);
  const [myUserId, setMyUserId] = useState(null);

  useEffect(() => {
    getStoredUser().then((u) => setMyUserId(u?.id || null)).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      setError('');
      setStories(await getLikedJournals());
    } catch (e) {
      setError(failureText(e, 'Couldn\'t load your liked stories.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const drop = (id) => setStories((prev) => prev.filter((x) => x.id !== id));

  const renderEmpty = () => {
    if (loading) return <RowListSkeleton thumb={64} label="Loading your liked stories" />;
    if (error) {
      return (
        <View style={styles.state}>
          <Feather name="cloud-off" size={36} color={COLORS.textMuted} />
          <Text style={styles.stateTitle}>{error}</Text>
          <TouchableOpacity style={styles.retry} onPress={() => { setLoading(true); load(); }}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <EmptyState
        style={styles.emptyState}
        icon="heart-outline"
        title="No liked stories yet"
        text="Tap the heart on a story you love and it's saved here, so you can find it again when you plan your own trip."
        actionLabel="Browse stories"
        onAction={() => navigation.goBack()}
      />
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle={statusBar} />
      <FlatList
        onScroll={onBarScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
        data={stories}
        keyExtractor={(j) => String(j.id)}
        renderItem={({ item }) => (
          <JournalCard
            journal={item}
            onWillOpen={() => prefetchJournal(item.id)}
            onPress={(from) => {
              primeJournal(item); // draws at once while the rest loads
              navigation.navigate('JournalDetail', { journalId: item.id, title: item.title, ...from });
            }}
            onToggleLike={() => toggleLike(item)}
            onDoubleTapLike={() => setLiked(item, true)}
            onMore={() => openStoryMenu({
              journal: item,
              isMine: isMyStory(item, myUserId),
              signedIn: true,
              navigation,
              onRemoved: () => drop(item.id),
              onBlocked: (userId) => setStories((prev) => prev.filter((x) => x.author?.id !== userId)),
              onChanged: (j) => setStories((prev) => (j.visibility === 'private'
                ? prev.filter((x) => x.id !== j.id)
                : prev.map((x) => (x.id === j.id ? { ...x, ...j } : x)))),
              onDeleted: () => drop(item.id),
            })}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.gap} />}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={[styles.list, { paddingTop: headerHeight + SIZES.spacing_md }]}
        showsVerticalScrollIndicator={false}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={COLORS.accent}
            progressViewOffset={headerHeight}
          />
        )}
      />

      {/* iPhone: the refresh spinner, below the header (see RefreshSpinner). */}
      <RefreshSpinner refreshing={refreshing} top={headerHeight} />
      <ScreenHeader
        title="Liked stories"
        subtitle={stories.length ? `${stories.length} ${stories.length === 1 ? 'story' : 'stories'}` : 'Stories you hearted'}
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
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm,
  },
  list: {
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: 120,
    flexGrow: 1,
  },
  gap: {
    height: SIZES.spacing_base,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  state: {
    alignItems: 'center',
    paddingTop: SIZES.spacing_xxl,
    paddingHorizontal: SIZES.spacing_xl,
    gap: SIZES.spacing_sm,
  },
  emptyState: {
    paddingTop: SIZES.spacing_xxl,
  },
  stateTitle: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  retry: {
    marginTop: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_lg,
    paddingVertical: SIZES.spacing_sm,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accent,
  },
  retryText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
}));
