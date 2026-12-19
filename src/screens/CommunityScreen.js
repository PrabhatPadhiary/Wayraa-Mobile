import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  Animated,
  Easing,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Feather, Ionicons } from '@expo/vector-icons';
import useAuth from '../hooks/useAuth';
import StoryUploadCard from '../components/StoryUploadCard';
import JournalPreviewSheet from '../components/JournalPreviewSheet';
import {
  getStoryUpload,
  subscribeStoryUpload,
  retryStoryUpload,
  dismissStoryUpload,
} from '../services/storyUpload';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { ScreenHeader, Skeleton, JournalCard, EmptyState } from '../components';
import { getJournalFeed, peekJournalFeed, toggleLike, setLiked, getStoredUser, destinationsOf, primeJournal, prefetchJournal } from '../services';
import { openStoryMenu, isMyStory, openTraveller } from '../utils/storyActions';
import { showAlert } from '../components/AppDialog';
import RefreshSpinner from '../components/RefreshSpinner';
import { useTip } from '../components/Tips';
import { useOnReconnect, useRetryHint } from '../hooks/useNetwork';
import { listStoryDrafts, subscribeStoryDrafts } from '../services/storyDraft';
import { openCommunityGuidelines } from '../utils/legal';
import useRollingHints from '../hooks/useRollingHints';
import * as Haptics from 'expo-haptics';
import { showSignIn } from '../components/SignInHost';

const SEARCH_LABEL = 'Search places, stories, travellers';
// Example searches when the feed hasn't loaded (or has few places yet).
const FALLBACK_TRIES = ['Goa', 'Ladakh', 'Kerala'];

/**
 * CommunityScreen — trip journals shared by travellers (public + published).
 *
 * Newest first; search by destination, title or author. Hearts toggle likes right on
 * the card; tapping a card opens the full story.
 */
export default function CommunityScreen({ navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  // Open with the feed Home already loaded (if any), then refresh quietly.
  const [journals, setJournals] = useState(() => peekJournalFeed() || []);
  const [loading, setLoading] = useState(() => !peekJournalFeed());
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  // Search pill, as on Home: the hint rolls through example searches (places
  // that really have stories here) and the magnifier tilts as each lands.
  // While you're typing, or it's focused, it holds still.
  const [searchFocused, setSearchFocused] = useState(false);
  const placeKey = journals.map((j) => destinationsOf(j)[0] || '').join('|');
  const searchHints = useMemo(() => {
    const seen = new Set();
    const places = [];
    for (const j of journals) {
      const city = (destinationsOf(j)[0] || '').split(',')[0].trim();
      if (city && !seen.has(city.toLowerCase())) {
        seen.add(city.toLowerCase());
        places.push(city);
      }
      if (places.length === 3) break;
    }
    for (const f of FALLBACK_TRIES) {
      if (places.length === 3) break;
      if (!seen.has(f.toLowerCase())) places.push(f);
    }
    return [SEARCH_LABEL, ...places.map((p) => `Try "${p}"`)];
  }, [placeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const { hintStyle, iconStyle } = useRollingHints(searchHints, { paused: searchFocused || !!query });
  // Pressing the pill sinks it a touch, with a light tick.
  const searchPress = useRef(new Animated.Value(1)).current;
  const pressSearch = (down) => {
    Animated.spring(searchPress, {
      toValue: down ? 0.97 : 1,
      speed: down ? 40 : 18,
      bounciness: down ? 0 : 8,
      useNativeDriver: true,
    }).start();
  };
  const [headerHeight, setHeaderHeight] = useState(0);
  // Header collapses on scroll down (the title and ⋯ fold away, leaving the
  // search and the "+" button); expands again near the top.
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const collapseAnim = useRef(new Animated.Value(0)).current; // 0 open, 1 collapsed
  useEffect(() => {
    Animated.timing(collapseAnim, {
      toValue: headerCollapsed ? 1 : 0,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true, // opacity and transforms only (smooth while scrolling)
    }).start();
  }, [headerCollapsed, collapseAnim]);
  const onBarScroll = useHideTabBarOnScroll();
  const retryHint = useRetryHint();
  // How far the header's bottom edge moves up when it collapses. The list
  // keeps room for the full header at its top, so collapsing any sooner
  // than this shows that room as an empty gap under the header.
  const [collapseDistance, setCollapseDistance] = useState(0);
  const onListScroll = (e) => {
    onBarScroll(e);   // the tab bar hides on scroll down, returns on scroll up
    const y = e.nativeEvent.contentOffset.y;
    // Collapse once that room has scrolled away (a short search result may
    // never get there: it stays open). Open again a little before the room
    // comes back, so it's open by the time it shows.
    if (y > collapseDistance + 40 && !headerCollapsed) setHeaderCollapsed(true);
    else if (y < collapseDistance + 20 && headerCollapsed) setHeaderCollapsed(false);
  };
  // Long-press preview: id of the journal shown in the bottom sheet.
  const [previewId, setPreviewId] = useState(null);

  // Who you are, to tell your own stories apart (their ⋯ has edit / delete).
  const [myUserId, setMyUserId] = useState(null);
  useEffect(() => {
    getStoredUser().then((u) => setMyUserId(u?.id || null)).catch(() => {});
  }, []);
  const openMenu = (item) => openStoryMenu({
    journal: item,
    isMine: isMyStory(item, myUserId),
    signedIn: !!myUserId,
    navigation,
    onRemoved: () => setJournals((prev) => prev.filter((x) => x.id !== item.id)),
    onBlocked: (userId) => setJournals((prev) => prev.filter((x) => x.author?.id !== userId)),
    // Hidden stories leave the feed (it only shows public ones).
    onChanged: (j) => setJournals((prev) => (j.visibility === 'private'
      ? prev.filter((x) => x.id !== j.id)
      : prev.map((x) => (x.id === j.id ? { ...x, ...j } : x)))),
    onDeleted: () => setJournals((prev) => prev.filter((x) => x.id !== item.id)),
  });
  const listRef = useRef(null);
  const { isAuthenticated } = useAuth();

  // One-time tip: sharing a story.
  const shareTipRef = useRef(null);
  useTip('community_share', shareTipRef, {
    title: 'Share your trip',
    text: 'Back from somewhere? Write a story with photos and the places you loved, so other travellers can find them.',
  });


  // Unshared drafts (kept on the phone), for "Drafts (2)" in the ⋯ menu.
  const [draftCount, setDraftCount] = useState(0);
  useEffect(() => {
    const load = () => listStoryDrafts().then((d) => setDraftCount(d.length)).catch(() => {});
    load();
    return subscribeStoryDrafts(load);
  }, []);

  // The ⋯ menu: your own stuff in Community, then safety and the rules.
  const openCommunityMenu = () => {
    const guidelines = { text: 'Community guidelines', icon: 'document-text-outline', onPress: openCommunityGuidelines };
    const cancel = { text: 'Cancel', style: 'cancel' };
    if (!isAuthenticated) {
      showAlert('Community', undefined, [
        { text: 'Sign in for your stories and likes', icon: 'log-in-outline', onPress: () => showSignIn({ afterClose: true }) },
        guidelines,
        cancel,
      ], { sheet: true });
      return;
    }
    showAlert('Community', undefined, [
      { text: 'Your stories', icon: 'book-outline', onPress: () => navigation.navigate('MyStories') },
      ...(draftCount ? [{ text: `Drafts (${draftCount})`, icon: 'create-outline', onPress: () => navigation.navigate('MyStories') }] : []),
      { text: 'Liked stories', icon: 'heart-outline', onPress: () => navigation.navigate('LikedStories') },
      { text: 'Blocked people', icon: 'ban-outline', onPress: () => navigation.navigate('BlockedPeople') },
      guidelines,
      cancel,
    ], { sheet: true });
  };

  // Open the story composer (signed-in only).
  const startStory = () => {
    if (!isAuthenticated) {
      // Sign in on a sheet right here, then on to writing the story.
      showSignIn({
        title: 'Sign in to share',
        subtitle: 'Create a free account or sign in to post your trip stories.',
        onSignedIn: () => navigation.navigate('WriteJournal'),
      });
      return;
    }
    navigation.navigate('WriteJournal');
  };

  const load = useCallback(async () => {
    setError(false);
    try {
      setJournals(await getJournalFeed());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);
  // Back online: reload what may have failed.
  useOnReconnect(load);

  // Background story upload (started from the composer): show its progress
  // at the top of the feed, then refresh so the new story appears.
  const [upload, setUpload] = useState(getStoryUpload);
  useEffect(() => subscribeStoryUpload(setUpload), []);
  const lastStatus = useRef(upload.status);
  useEffect(() => {
    const prev = lastStatus.current;
    lastStatus.current = upload.status;
    if (upload.status === 'uploading' && prev !== 'uploading') {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    }
    if (upload.status === 'done' && prev !== 'done') {
      load();
      const timer = setTimeout(dismissStoryUpload, 6000); // "Posted" fades out
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [upload.status, load]);

  // Refresh on focus so likes / comments made on a story show up here.
  useFocusEffect(useCallback(() => { load(); }, [load]));


  const q = query.trim().toLowerCase();
  const matching = journals
    .filter((j) => !q
      || destinationsOf(j).some((d) => d.toLowerCase().includes(q))
      || (j.title || '').toLowerCase().includes(q)
      || (j.author?.name || '').toLowerCase().includes(q));
  // One feed, newest first (as it comes). Recent / Popular went: with few
  // stories and likes, Popular was the same handful in a random-ish order.
  const shown = matching;

  // Likes show at once on every screen (likesStore); the server follows.
  // Guest: sign in on a sheet right here, then the like goes through.
  const askToSignInToLike = (journal) => showSignIn({
    title: 'Sign in to like stories',
    subtitle: 'Create a free account or sign in to like and comment.',
    onSignedIn: () => setLiked(journal, true),
  });
  const handleLike = (journal) => toggleLike(journal, { onAuthRequired: () => askToSignInToLike(journal) });
  const likeOnDoubleTap = (journal) => setLiked(journal, true, { onAuthRequired: () => askToSignInToLike(journal) });

  const listHeader = (
    <View>
      {upload.status !== 'idle' && (
        <StoryUploadCard
          upload={upload}
          onRetry={retryStoryUpload}
          onDismiss={dismissStoryUpload}
          onView={() => {
            const id = upload.journalId;
            dismissStoryUpload();
            if (id) navigation.navigate('JournalDetail', { journalId: id, title: upload.title });
          }}
        />
      )}
    </View>
  );

  const renderEmpty = () => {
    if (loading) {
      return (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading stories">
          {[0, 1].map((i) => (
            <View key={i} style={styles.skeletonCard}>
              <Skeleton width="100%" height="100%" radius={0} />
            </View>
          ))}
        </View>
      );
    }
    if (error) {
      return (
        <View style={styles.state}>
          <Feather name="cloud-off" size={40} color={COLORS.textMuted} />
          <Text style={styles.stateTitle}>Couldn't load stories</Text>
          <Text style={styles.stateText}>{retryHint}</Text>
          <TouchableOpacity style={styles.retry} onPress={() => { setLoading(true); load(); }}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (journals.length === 0) {
      return (
        <EmptyState
          style={styles.state}
          icon="book-outline"
          title="No stories yet"
          text="Stories travellers share publicly show up here. Be the first to share yours."
          actionLabel="Share a trip story"
          onAction={startStory}
        />
      );
    }
    return (
      <EmptyState
        compact
        style={styles.state}
        icon="search-outline"
        title="No matching stories"
        text="Try another search."
      />
    );
  };

  return (
    // Top padding comes from the floating header (it clears the notch itself).
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <StatusBar barStyle={statusBar} />

      <FlatList
        ref={listRef}
        data={shown}
        keyExtractor={(j) => String(j.id)}
        renderItem={({ item }) => (
          <JournalCard
            journal={item}
            onWillOpen={() => prefetchJournal(item.id)}
            onPress={(from) => {
              // Its card's copy: the story draws at once while the rest loads.
              primeJournal(item);
              navigation.navigate('JournalDetail', { journalId: item.id, title: item.title, ...from });
            }}
            onToggleLike={() => handleLike(item)}
            onDoubleTapLike={() => likeOnDoubleTap(item)}
            onLongPress={() => setPreviewId(item.id)}
            onMore={() => openMenu(item)}
            onAuthorPress={item.author?.id ? () => openTraveller(navigation, item.author) : undefined}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.gap} />}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={[styles.list, { paddingTop: headerHeight + SIZES.spacing_md }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={onListScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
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
        title="Community"
        subtitle="Trip stories from fellow travellers"
        collapsed={headerCollapsed}
        right={(
          // Menu: your stories, drafts, liked, blocked, guidelines. Fades with the
          // title when the header collapses (the search row takes its place).
          <Animated.View
            style={{ opacity: collapseAnim.interpolate({ inputRange: [0, 0.25], outputRange: [1, 0], extrapolate: 'clamp' }) }}
            pointerEvents={headerCollapsed ? 'none' : 'auto'}
          >
            <TouchableOpacity
              style={styles.moreButton}
              onPress={openCommunityMenu}
              activeOpacity={0.85}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={draftCount ? `Menu: your stories, ${draftCount} drafts, liked stories` : 'Menu: your stories, liked stories'}
            >
              <Ionicons name="menu-outline" size={24} color={COLORS.textSecondary} />
            </TouchableOpacity>
          </Animated.View>
        )}
        onCollapseDistance={setCollapseDistance}
        // Keep the expanded height: the list's top padding stays put while the
        // header shrinks over it.
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          setHeaderHeight((prev) => (h > prev ? h : prev));
        }}
      >
        {/* Search (pinned: it stays when the header collapses) and "+". */}
        <View style={styles.searchRow}>
          <Animated.View style={[styles.searchWrap, { transform: [{ scale: searchPress }] }]}>
            <View style={styles.search}>
              <Animated.View style={iconStyle}>
                <Ionicons name="search" size={19} color={COLORS.primaryLight} />
              </Animated.View>
              <View style={styles.searchField}>
                {/* The rolling hint, behind the empty field (as on Home). */}
                {!query && !searchFocused && (
                  <View style={styles.searchHintClip} pointerEvents="none">
                    {searchHints.map((hint, i) => (
                      <Animated.View key={hint} style={[styles.searchHintSlot, hintStyle(i)]}>
                        <Text style={styles.searchHint} numberOfLines={1}>{hint}</Text>
                      </Animated.View>
                    ))}
                  </View>
                )}
                <TextInput
                  style={styles.searchInput}
                  placeholder={searchFocused ? SEARCH_LABEL : ''}
                  placeholderTextColor={COLORS.textMuted}
                  value={query}
                  onChangeText={setQuery}
                  onPressIn={() => pressSearch(true)}
                  onPressOut={() => pressSearch(false)}
                  onFocus={() => {
                    setSearchFocused(true);
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  }}
                  onBlur={() => setSearchFocused(false)}
                  returnKeyType="search"
                  autoCorrect={false}
                  accessibilityRole="search"
                  accessibilityLabel={SEARCH_LABEL}
                />
              </View>
              {!!query && (
                <TouchableOpacity onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
                  <Feather name="x-circle" size={17} color={COLORS.textMuted} />
                </TouchableOpacity>
              )}
            </View>
          </Animated.View>
          {/* Always-visible "+" (stays when the header collapses). */}
          <TouchableOpacity
            ref={shareTipRef}
            style={styles.plusButton}
            onPress={startStory}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Share a trip story"
          >
            <Feather name="plus" size={22} color={COLORS.white} />
          </TouchableOpacity>
        </View>
      </ScreenHeader>

      {/* Long-press preview (reads the live item so likes stay in sync). */}
      <JournalPreviewSheet
        journal={previewId ? journals.find((j) => j.id === previewId) || null : null}
        onClose={() => setPreviewId(null)}
        onToggleLike={() => {
          const j = journals.find((x) => x.id === previewId);
          if (j) handleLike(j);
        }}
        onOpen={() => {
          const j = journals.find((x) => x.id === previewId);
          setPreviewId(null);
          if (j) navigation.navigate('JournalDetail', { journalId: j.id, title: j.title });
        }}
      />
    </SafeAreaView>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm, // alpine frost (60%)
  },
  list: {
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: 140,
    flexGrow: 1,
  },
  gap: {
    height: SIZES.spacing_base,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_lg,
  },
  plusButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.accentDeep,
  },
  // The menu icon, as on Home (no circle); 40px so it's easy to tap.
  moreButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },

  searchWrap: {
    flex: 1,
  },
  // The search pill, as on Home: white, a light outline and a soft lift.
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    height: 48,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
  },
  // The field, with the rolling hint stacked behind it.
  searchField: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
  },
  searchHintClip: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  searchHintSlot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    justifyContent: 'center',
  },
  searchHint: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0, // Android's default padding would push the text off-centre
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },

  // Same shape as the 4:5 photo card.
  skeletonCard: {
    marginTop: SIZES.spacing_base,
    aspectRatio: 4 / 5,
    borderRadius: SIZES.radius_xl,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
  },

  state: {
    alignItems: 'center',
    paddingTop: SIZES.spacing_xxl,
    paddingHorizontal: SIZES.spacing_xl,
  },
  stateTitle: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  stateText: {
    marginTop: 4,
    textAlign: 'center',
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  retry: {
    marginTop: SIZES.spacing_lg,
    paddingHorizontal: SIZES.spacing_xl,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accent,
  },
  retryText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
}));
