import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, Animated, FlatList } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Feather, Ionicons } from '@expo/vector-icons';
import { SwapIcon, HeartPop } from './Motion';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { fallbackGradientFor } from './PlaceTile';
import PagerDots from './PagerDots';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import { useLikeState } from '../services/likesStore';
import { destinationsOf, destinationShort } from '../services/journalsService';
import { dayCount } from '../utils/tripDates';
import { cloudinarySized, IMAGE_WIDTH } from '../utils/cloudinary';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "just now", "5m", "3h", "2d", "4w", else "12 Mar 2026". */
export function timeAgo(iso) {
  if (!iso) return '';
  const then = new Date(iso);
  const secs = Math.max(0, (Date.now() - then.getTime()) / 1000);
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  if (secs < 86400 * 7) return `${Math.floor(secs / 86400)}d ago`;
  if (secs < 86400 * 30) return `${Math.floor(secs / (86400 * 7))}w ago`;
  return `${then.getDate()} ${MONTHS[then.getMonth()]} ${then.getFullYear()}`;
}

/** "Mar 2026 · 5 days" from the trip dates, or null. */
export function tripWhen(journal) {
  if (!journal?.startDate) return null;
  const start = new Date(journal.startDate);
  const days = dayCount(journal.startDate, journal.endDate);
  const month = `${MONTHS[start.getUTCMonth()]} ${start.getUTCFullYear()}`;
  return days ? `${month} · ${days} ${days === 1 ? 'day' : 'days'}` : month;
}

/** "₹850", "₹8.4k", "₹18k", "₹1.2L" (rupees), "$12k", "$1.2M": short amounts for a pill. */
export function compactMoney(amount, currency) {
  const cur = currency || '₹';
  const n = Math.round(Number(amount) || 0);
  const trim = (x) => String(Number(x.toFixed(1))); // 8.0 -> "8", 8.4 -> "8.4"
  let text;
  if (n < 1000) text = String(n);
  // (from just under the step up, so ₹99,999 reads ₹1L, not ₹100k)
  else if (cur === '₹' && n >= 99500) text = `${trim(n / 100000)}L`;
  else if (n >= 999500) text = `${trim(n / 1000000)}M`;
  else text = `${n < 10000 ? trim(n / 1000) : Math.round(n / 1000)}k`;
  return /^[A-Z]{2,}/.test(cur) ? `${cur} ${text}` : `${cur}${text}`;
}

/**
 * The trip at a glance, for the card: how long, how many went, the budget
 * (per person when several went) and how many places are tagged. Only what
 * the story has. [{ key, icon (Feather), text, label (screen readers) }]
 */
export function tripFacts(journal) {
  const facts = [];
  const days = journal?.startDate ? dayCount(journal.startDate, journal.endDate) : 0;
  if (days) facts.push({ key: 'days', icon: 'calendar', text: `${days} ${days === 1 ? 'day' : 'days'}`, label: `${days} ${days === 1 ? 'day' : 'days'}` });
  const people = Number(journal?.travelersCount) || 0;
  if (people) facts.push({ key: 'people', icon: 'users', text: people === 1 ? 'Solo' : String(people), label: people === 1 ? 'Solo trip' : `${people} travellers` });
  const budget = Number(journal?.budget) || 0;
  if (budget > 0) {
    const each = people > 1 ? budget / people : budget;
    const money = compactMoney(each, journal.currency);
    facts.push({
      key: 'budget',
      icon: 'credit-card',
      text: people > 1 ? `${money} each` : money,
      label: people > 1 ? `about ${money} per person` : `budget ${money}`,
    });
  }
  const places = journal?.places?.length || 0;
  if (places) facts.push({ key: 'places', icon: 'map-pin', text: `${places} ${places === 1 ? 'place' : 'places'}`, label: `${places} places tagged` });
  return facts;
}

/** Story body as a short single-paragraph excerpt. */
function excerpt(body) {
  return (body || '').replace(/\s+/g, ' ').trim();
}

// Two taps on the photo within this window count as a double tap.
const DOUBLE_TAP_MS = 260;
// Same red as the liked heart button.
const LIKE_RED = '#E05024';
// A finger that moves further than this is swiping, not tapping.
const TAP_SLOP = 10;

/**
 * Community feed card for a trip journal, magazine style: the whole card is
 * the story's photos (swipe left / right through them), with the author on
 * top and the destination, title, a one-line excerpt and likes / comments on
 * a dark fade at the bottom. No photos: a destination gradient instead.
 *
 *  - swipe the photo: next / previous photo (dots + "2/5" show where you are)
 *  - tap: open the story (after a short wait to rule out a double tap)
 *  - double-tap the photo: like it, with a heart that pops on the photo
 *  - long-press: quick preview (onLongPress)
 *  - the heart button toggles the like
 *
 * The text on the photo lets touches through, so a swipe or tap anywhere on
 * the card reaches the photo; only the author, heart and ⋯ are buttons.
 *
 * @param {object} journal       a feed item (vibes already an array)
 * @param {(from?: { photo: string, photoIndex: number }) => void} onPress
 *   open the story; `from` is the photo on show (it grows into the story's)
 * @param {() => void} [onWillOpen]  a photo tap that will likely open the story, before the
 *   double-tap wait (start loading it)
 * @param {() => void} onToggleLike
 * @param {() => void} [onDoubleTapLike]  like (never unlike) from a double tap
 * @param {() => void} [onLongPress]
 * @param {() => void} [onMore]   the ⋯ menu (edit, share, delete, ...)
 * @param {() => void} [onAuthorPress]  tap the author's photo or name (their profile)
 * @param {string} [badge]        a tag on the photo, e.g. "Hidden"
 */
export default function JournalCard({ journal, onPress, onWillOpen, onToggleLike, onDoubleTapLike, onLongPress, onMore, onAuthorPress, badge }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  // Hearts and counts from the shared like state: a like anywhere shows here at once.
  const likes = useLikeState(journal);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  // Photos that failed to load (by url): they show the gradient instead.
  const [failed, setFailed] = useState({});
  const lastTap = useRef(0);
  const singleTapTimer = useRef(null);
  const heart = useRef(new Animated.Value(0)).current;
  useEffect(() => () => clearTimeout(singleTapTimer.current), []);

  const photos = (journal.photos || [])
    .map((p) => cloudinarySized(p?.url, IMAGE_WIDTH.COVER))
    .filter(Boolean);
  const photoKey = photos.join('|');
  // Open the story, saying which photo is on show (it grows into the story's).
  const open = () => onPress?.(photos[index] && !failed[photos[index]] ? { photo: photos[index], photoIndex: index } : undefined);
  // Another story in this row (list recycling) or edited photos: start over.
  useEffect(() => { setIndex(0); setFailed({}); }, [photoKey]);

  const popHeart = () => {
    heart.setValue(0);
    Animated.sequence([
      Animated.spring(heart, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
      Animated.delay(350),
      Animated.timing(heart, { toValue: 2, duration: 220, useNativeDriver: true }),
    ]).start();
  };

  // Where the finger went down on the photo, and whether it has moved off.
  // A swipe past the first / last photo (or on a single photo) doesn't
  // scroll anything, so without this it would arrive as a tap and open the
  // story (or, held, the preview).
  const touchStart = useRef(null);
  const moved = useRef(false);
  const onPhotoTouchStart = (e) => {
    touchStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
    moved.current = false;
  };
  const onPhotoTouchMove = (e) => {
    const s = touchStart.current;
    if (!s || moved.current) return;
    if (Math.abs(e.nativeEvent.pageX - s.x) > TAP_SLOP || Math.abs(e.nativeEvent.pageY - s.y) > TAP_SLOP) {
      moved.current = true;
    }
  };
  const onPhotoLongPress = () => {
    if (!moved.current) onLongPress?.();
  };

  const onPhotoPress = () => {
    if (moved.current) return; // a swipe, not a tap
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      clearTimeout(singleTapTimer.current);
      lastTap.current = 0;
      popHeart();
      onDoubleTapLike?.();
      return;
    }
    lastTap.current = now;
    onWillOpen?.(); // a head start while we wait to rule out a double tap
    singleTapTimer.current = setTimeout(() => {
      lastTap.current = 0;
      open();
    }, DOUBLE_TAP_MS);
  };

  // The "2/5" counter stays hidden; it shows while you swipe and fades out
  // a moment after the photos stop.
  const counterOpacity = useRef(new Animated.Value(0)).current;
  const counterTimer = useRef(null);
  useEffect(() => () => clearTimeout(counterTimer.current), []);
  const showCounter = () => {
    clearTimeout(counterTimer.current);
    Animated.timing(counterOpacity, { toValue: 1, duration: 150, useNativeDriver: true }).start();
  };
  const hideCounterSoon = () => {
    clearTimeout(counterTimer.current);
    counterTimer.current = setTimeout(() => {
      Animated.timing(counterOpacity, { toValue: 0, duration: 300, useNativeDriver: true }).start();
    }, 1500);
  };

  const onPhotoScroll = useCallback((e) => {
    if (!width) return;
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    setIndex((prev) => (prev === i ? prev : i));
  }, [width]);

  const facts = tripFacts(journal);
  // The trip's length shows as a pill below, so the top line keeps the month.
  const when = facts.some((f) => f.key === 'days') ? tripWhen(journal)?.split(' · ')[0] : tripWhen(journal);
  const author = journal.author?.name || 'Traveller';
  const count = photos.length;
  const text = excerpt(journal.body);
  const gradient = (
    <LinearGradient
      colors={fallbackGradientFor(journal.destination)}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.fill}
    />
  );

  const renderPhoto = ({ item, index: i }) => (
    <Pressable
      style={{ width, height: '100%' }}
      onTouchStart={onPhotoTouchStart}
      onTouchMove={onPhotoTouchMove}
      onPress={onPhotoPress}
      onLongPress={onPhotoLongPress}
      delayLongPress={350}
      accessible={false}
    >
      {failed[item] ? gradient : (
        <Image
          source={{ uri: item }}
          style={styles.fill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={200}
          recyclingKey={item}
          onError={() => setFailed((prev) => ({ ...prev, [item]: true }))}
        />
      )}
    </Pressable>
  );

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={open}
      onLongPress={onLongPress}
      delayLongPress={350}
      activeOpacity={1}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w !== width) setWidth(w);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${journal.title}, a trip to ${destinationsOf(journal).join(', ')} by ${author}${count > 1 ? `, ${count} photos` : ''}`}
      accessibilityHint="Double tap the photo to like. Long press for a preview."
      accessibilityActions={[{ name: 'like', label: 'Like' }, { name: 'preview', label: 'Preview' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'like') onToggleLike?.();
        if (e.nativeEvent.actionName === 'preview') onLongPress?.();
      }}
    >
      {/* Photos (swipe through them), or the destination gradient. */}
      {count > 0 && width > 0 ? (
        <FlatList
          data={photos}
          keyExtractor={(uri, i) => `${i}:${uri}`}
          renderItem={renderPhoto}
          extraData={[index, failed]}
          horizontal
          pagingEnabled
          // iPhone: a little stretch past the first / last photo shows it's the end.
          bounces={count > 1}
          showsHorizontalScrollIndicator={false}
          onScroll={onPhotoScroll}
          scrollEventThrottle={32}
          onScrollBeginDrag={showCounter}
          onMomentumScrollEnd={hideCounterSoon}
          // A drag that doesn't fling (no momentum) still hides it.
          onScrollEndDrag={hideCounterSoon}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          // Only the photo on show and its neighbours load.
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          windowSize={3}
          scrollEnabled={count > 1}
          style={styles.fill}
        />
      ) : (
        <Pressable
          style={styles.fill}
          onTouchStart={onPhotoTouchStart}
          onTouchMove={onPhotoTouchMove}
          onPress={onPhotoPress}
          onLongPress={onPhotoLongPress}
          delayLongPress={350}
          accessible={false}
        >
          {gradient}
        </Pressable>
      )}

      {/* Dark fades so the white text reads on any photo. */}
      <LinearGradient
        colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']}
        style={styles.topShade}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.82)']}
        locations={[0, 0.35, 1]}
        style={styles.bottomShade}
        pointerEvents="none"
      />

      {/* Top: author, photo counter, ⋯ */}
      <View style={styles.top} pointerEvents="box-none">
        <Pressable
          style={styles.authorLink}
          onPress={onAuthorPress || open}
          disabled={!onAuthorPress && !onPress}
          hitSlop={{ top: 6, bottom: 6 }}
          accessibilityRole={onAuthorPress ? 'link' : undefined}
          accessibilityLabel={onAuthorPress ? `${author}'s profile` : undefined}
        >
          <View style={[styles.avatar, { backgroundColor: avatarColorFor(author) }]}>
            {journal.author?.photoUrl
              ? <Image source={{ uri: cloudinarySized(journal.author?.photoUrl, IMAGE_WIDTH.AVATAR) }} style={[styles.fill, styles.round]} contentFit="cover" />
              : <Text style={styles.avatarText}>{initialsFor(author)}</Text>}
          </View>
          <View style={styles.authorText}>
            <Text style={styles.authorName} numberOfLines={1}>{author}</Text>
            <Text style={styles.posted} numberOfLines={1}>{timeAgo(journal.publishedAt || journal.createdAt)}</Text>
          </View>
        </Pressable>

        {count > 1 && (
          <Animated.View style={[styles.counter, { opacity: counterOpacity }]} pointerEvents="none">
            <Text style={styles.counterText}>{index + 1}/{count}</Text>
          </Animated.View>
        )}
        {onMore && (
          <TouchableOpacity
            style={styles.more}
            onPress={onMore}
            hitSlop={{ top: 10, bottom: 10, left: 6, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="More options for this story"
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={COLORS.white} />
          </TouchableOpacity>
        )}
      </View>

      {/* Bottom: where / when, title, excerpt, likes, comments, dots. */}
      <View style={styles.bottom} pointerEvents="box-none">
        <View style={styles.metaRow} pointerEvents="none">
          <Ionicons name="location" size={13} color={COLORS.white} />
          <Text style={styles.metaText} numberOfLines={1}>
            {destinationShort(journal)}{when ? `  ·  ${when}` : ''}
          </Text>
          {!!badge && (
            <View style={styles.badge}>
              <Feather name="eye-off" size={11} color={COLORS.white} />
              <Text style={styles.badgeText}>{badge}</Text>
            </View>
          )}
        </View>
        {/* In a pass-through view: a swipe on the text still moves the photos. */}
        <View pointerEvents="none">
          <Text style={styles.title} numberOfLines={2}>{journal.title}</Text>
          {!!text && <Text style={styles.excerpt} numberOfLines={1}>{text}</Text>}
        </View>

        {/* The trip at a glance: days, travellers, budget, places. */}
        {facts.length > 0 && (
          <View
            style={styles.facts}
            pointerEvents="none"
            accessible
            accessibilityLabel={facts.map((f) => f.label).join(', ')}
          >
            {facts.map((f) => (
              <View key={f.key} style={styles.fact}>
                <Feather name={f.icon} size={11} color={COLORS.white} />
                <Text style={styles.factText} numberOfLines={1}>{f.text}</Text>
              </View>
            ))}
          </View>
        )}

        <View style={styles.footer} pointerEvents="box-none">
          <TouchableOpacity
            style={styles.stat}
            onPress={onToggleLike}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
            accessibilityRole="button"
            accessibilityState={{ selected: !!likes.isLiked }}
            accessibilityLabel={`${likes.isLiked ? 'Unlike' : 'Like'}, ${likes.likesCount || 0} likes`}
          >
            <HeartPop liked={!!likes.isLiked} size={21} color={LIKE_RED}>
              <SwapIcon
                name={likes.isLiked ? 'heart' : 'heart-outline'}
                size={21}
                color={likes.isLiked ? LIKE_RED : COLORS.white}
              />
            </HeartPop>
            <Text style={styles.statText}>{likes.likesCount || 0}</Text>
          </TouchableOpacity>
          <View style={styles.stat} pointerEvents="none" accessible accessibilityLabel={`${journal.commentsCount || 0} comments`}>
            <Feather name="message-circle" size={19} color={COLORS.white} />
            <Text style={styles.statText}>{journal.commentsCount || 0}</Text>
          </View>

          {count > 1 && (
            <View style={styles.dots} pointerEvents="none">
              <PagerDots count={count} index={index} />
            </View>
          )}
        </View>
      </View>

      {/* Heart that pops on a double tap. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.burst,
          {
            opacity: heart.interpolate({ inputRange: [0, 0.2, 1, 2], outputRange: [0, 1, 1, 0] }),
            transform: [{ scale: heart.interpolate({ inputRange: [0, 1, 2], outputRange: [0.3, 1, 1.25] }) }],
          },
        ]}
      >
        <Ionicons name="heart" size={92} color={LIKE_RED} />
      </Animated.View>
    </TouchableOpacity>
  );
}

const SHADOW_TEXT = {
  textShadowColor: 'rgba(0,0,0,0.35)',
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 4,
};

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  card: {
    aspectRatio: 4 / 5,
    borderRadius: SIZES.radius_xl,
    overflow: 'hidden',
    backgroundColor: '#1E2A35', // shows for a moment while the photo loads
    // Dark: the photo's dark bottom fade met the page; a faint edge keeps the card's shape.
    borderWidth: isDark ? 1 : 0,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  // Written out (RN 0.88: spreading absoluteFillObject does nothing).
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  round: {
    borderRadius: 999,
  },
  // Both fades run 2px past the card's edge (the card clips them): its
  // height is rarely a whole pixel, and a fade ending exactly on the edge
  // left a bright hairline of bare photo along the bottom.
  topShade: {
    position: 'absolute',
    top: -2,
    left: -2,
    right: -2,
    height: 112,
  },
  bottomShade: {
    position: 'absolute',
    left: -2,
    right: -2,
    bottom: -2,
    height: '60%',
  },

  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    padding: SIZES.spacing_md,
  },
  authorLink: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.9)',
    overflow: 'hidden',
  },
  avatarText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  authorText: {
    flex: 1,
    minWidth: 0,
  },
  authorName: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    ...SHADOW_TEXT,
    includeFontPadding: false,
  },
  posted: {
    marginTop: -2,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.85)',
    ...SHADOW_TEXT,
    includeFontPadding: false,
  },
  // Same height, roundness and shade as the ⋯ button beside it.
  counter: {
    height: 32,
    minWidth: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.38)',
  },
  // System font with even-width digits: cleaner for numbers than Poppins.
  counterText: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.3,
    color: COLORS.white,
  },
  more: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.38)',
  },

  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: SIZES.spacing_md,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.92)',
    ...SHADOW_TEXT,
    includeFontPadding: false,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: SIZES.spacing_sm,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: SIZES.radius_full,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  badgeText: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  title: {
    marginTop: 4,
    fontSize: 21,
    lineHeight: 28,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    ...SHADOW_TEXT,
    includeFontPadding: false,
  },
  excerpt: {
    marginTop: 2,
    fontSize: SIZES.md,
    lineHeight: 20,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.85)',
    ...SHADOW_TEXT,
    includeFontPadding: false,
  },
  facts: {
    flexDirection: 'row',
    gap: 6,
    marginTop: SIZES.spacing_sm,
    overflow: 'hidden',
  },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  factText: {
    fontSize: 11,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.white,
    includeFontPadding: false,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_sm,
  },
  stat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
  },
  statText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  dots: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },

  burst: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
}));
