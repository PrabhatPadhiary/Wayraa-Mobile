import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Image, StyleSheet, Modal, TouchableOpacity, useWindowDimensions, StatusBar } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedReaction,
  withTiming,
  withSpring,
  interpolate,
  Extrapolation,
  Easing,
  useReducedMotion,
} from 'react-native-reanimated';
import { GestureDetector, GestureHandlerRootView, usePanGesture, useTapGesture, useCompetingGestures } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../constants';
import MemoryPage, { PAGE_W, PAGE_H, BookFront, bookColor, shortRange } from './MemoryPage';
import { buildTripBook, bookPageCount } from '../utils/memoryBook';
import { has3D } from '../three/support';

// The app's page background, so the story sits on the same page as the shelf.
const BACKDROP = COLORS.backgroundWarm;
const RATIO = PAGE_H / PAGE_W;
// The book's fore-edge corners (three/bookModel: R 0.1 on a 1.5 wide cover).
const CORNER = 0.1 / 1.5;
// Pages that are only there to make a printed book come out even.
const SKIP = new Set(['blank', 'endpaper', 'back']);
const GROW = Easing.bezier(0.2, 0.9, 0.1, 1);
const SLIDE = Easing.bezier(0.25, 0.8, 0.2, 1);
const SHRINK = Easing.bezier(0.4, 0, 0.2, 1);

// The 3D shelf's cover art (Skia), only in builds that have it.
let coverKit;
function kit() {
  if (coverKit === undefined) {
    coverKit = has3D()
      ? { ...require('@shopify/react-native-skia'), bookArt: require('../three/bookTextures').bookArt }
      : null;
  }
  return coverKit;
}

// Each book's cover as a picture (a JPEG in memory), by book.
const coverPictures = new Map();
const coverKey = (book) => `${book.trip.id}:${book.tint}:${book.photoUri || ''}:${book.trip.name}`;

/**
 * The cover: the very picture on the shelf's 3D book (so the book seems to
 * come off the shelf), shown as a plain image; the drawn cover until it's
 * ready, and in builds without 3D. `onReady` once it's showing.
 *
 * (Not a Skia canvas: inside the story's modal it sometimes never drew,
 * and the first page came up blank.)
 */
function CoverArt({ book, width, height, onReady }) {
  const k = kit();
  const key = coverKey(book);
  const [uri, setUri] = useState(() => coverPictures.get(key) || null);
  useEffect(() => {
    if (uri || !k) {
      if (!k) onReady?.();
      return undefined;
    }
    let live = true;
    k.bookArt(book.trip, book.tint, book.photoUri)
      .then((art) => {
        const c = art?.cover;
        if (!c) return;
        const img = k.Skia.Image.MakeImage(
          { width: c.width, height: c.height, alphaType: k.AlphaType.Unpremul, colorType: k.ColorType.RGBA_8888 },
          k.Skia.Data.fromBytes(c.pixels),
          c.width * 4,
        );
        const b64 = img?.encodeToBase64(k.ImageFormat.JPEG, 92);
        img?.dispose?.();
        if (!b64) return;
        const picture = `data:image/jpeg;base64,${b64}`;
        coverPictures.set(key, picture);
        if (live) setUri(picture);
      })
      .catch(() => {})
      .finally(() => { if (live && !coverPictures.has(key)) onReady?.(); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ width, height }}>
      <BookFront trip={book.trip} tint={book.tint} photoUri={book.photoUri || book.coverUri} width={width} height={height} />
      {!!uri && (
        <Image
          source={{ uri }}
          style={[styles.fill, { width, height }]}
          resizeMode="stretch"
          fadeDuration={0}
          onLoad={() => onReady?.()}
          onError={() => onReady?.()}
        />
      )}
    </View>
  );
}

/**
 * One page of the story, on its card. The next page slides in over it
 * from the right with a little tilt, like a print dealt onto the pile;
 * the one under it eases back and fades into the page.
 */
function PageCard({ index, pos, pageW, pageH, width, z, wash, children }) {
  const style = useAnimatedStyle(() => {
    const d = index - pos.get();
    if (d >= 0) {
      return {
        opacity: d > 1.02 ? 0 : 1,
        transform: [
          { translateX: d * (width * 0.5 + pageW * 0.75) },
          { rotate: `${d * 7}deg` },
        ],
      };
    }
    return {
      opacity: d < -1.02 ? 0 : 1,
      transform: [
        { translateX: d * pageW * 0.12 },
        { scale: 1 + Math.max(-1, d) * 0.07 },
      ],
    };
  });
  const fade = useAnimatedStyle(() => ({
    opacity: interpolate(index - pos.get(), [-1, 0], [0.75, 0], Extrapolation.CLAMP),
  }));
  const radius = pageW * CORNER;
  return (
    <Animated.View style={[styles.card, { width: pageW, height: pageH, zIndex: z, borderTopRightRadius: radius, borderBottomRightRadius: radius }, style]}>
      <View style={[styles.cardClip, { borderTopRightRadius: radius, borderBottomRightRadius: radius }]}>
        {children}
        <Animated.View pointerEvents="none" style={[styles.fill, { backgroundColor: wash }, fade]} />
      </View>
    </Animated.View>
  );
}

/**
 * The last page: the book, small and tilted on the paper, and the way on
 * to the trip itself (or planning it again).
 */
function OpenTripPage({ book, width, height, onOpenTrip, onPlanAgain }) {
  const { trip } = book;
  const k = width / PAGE_W;
  const people = trip.memberCount || trip.members?.length || 0;
  const days = trip.summary?.plannedDays || 0;
  const facts = [
    shortRange(trip),
    days > 0 ? `${days} ${days === 1 ? 'day' : 'days'}` : null,
    people > 1 ? `${people} people` : null,
  ].filter(Boolean).join('  ·  ');
  const coverW = Math.round(width * 0.44);
  return (
    <View style={[styles.endPage, { width, height, paddingHorizontal: 22 * k }]}>
      <View style={[styles.endCover, { width: coverW, height: Math.round(coverW * RATIO), borderTopRightRadius: coverW * CORNER, borderBottomRightRadius: coverW * CORNER }]}>
        <CoverArt book={book} width={coverW} height={Math.round(coverW * RATIO)} />
      </View>
      <Text style={[styles.endTitle, { fontSize: 30 * k, lineHeight: 36 * k, marginTop: 16 * k }]} numberOfLines={2} allowFontScaling={false}>
        {trip.name}
      </Text>
      {!!facts && <Text style={[styles.endFacts, { fontSize: 9 * k, marginTop: 2 * k }]} allowFontScaling={false}>{facts}</Text>}
      <TouchableOpacity
        style={[styles.endButton, { height: 30 * k, borderRadius: 15 * k, marginTop: 16 * k, paddingHorizontal: 20 * k }]}
        onPress={onOpenTrip}
        accessibilityRole="button"
        activeOpacity={0.88}
      >
        <Text style={[styles.endButtonText, { fontSize: 10.5 * k }]} allowFontScaling={false}>Open the trip</Text>
        <Ionicons name="arrow-forward" size={12 * k} color={COLORS.white} />
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.endAgain, { marginTop: 8 * k, padding: 6 * k }]}
        onPress={onPlanAgain}
        accessibilityRole="button"
        accessibilityLabel={`Plan ${trip.name} again`}
      >
        <Ionicons name="copy-outline" size={11 * k} color={COLORS.primary} />
        <Text style={[styles.endAgainText, { fontSize: 9.5 * k }]} allowFontScaling={false}>Plan it again</Text>
      </TouchableOpacity>
    </View>
  );
}

/** A bar per page along the top, filled up to the one you're on. */
function Segment({ index, pos }) {
  const style = useAnimatedStyle(() => ({
    transform: [{ scaleX: Math.max(0, Math.min(1, pos.get() - index + 1)) }],
  }));
  return (
    <View style={styles.segment}>
      <Animated.View style={[styles.segmentFill, style]} />
    </View>
  );
}

/**
 * A trip's book as a full-screen story. Tapping a book on the shelf lifts
 * it off and grows its cover to fill the screen; then it's one page at a
 * time: tap the right side (or swipe) for the next page, the left side for
 * the one before. Swipe down (or ✕) and the cover shrinks back into its
 * place on the shelf.
 *
 * @param {object|null} book  { trip, tint, story, coverUri, photoUri, from }
 *   (null: closed). `from`: where the book is on screen ({ x, y, width,
 *   height }), to grow out of and go back into.
 * @param {() => void} onClose
 * @param {(trip) => void} onOpenTrip
 * @param {(trip) => void} onPlanAgain
 */
export default function BookViewer({ book, onClose, onOpenTrip, onPlanAgain }) {
  const visible = !!book;
  // The story's own close (with its animation), for the Android back button.
  const closeRef = useRef(null);
  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={() => (closeRef.current ? closeRef.current() : onClose())}>
      {visible && <Story book={book} closeRef={closeRef} onClose={onClose} onOpenTrip={onOpenTrip} onPlanAgain={onPlanAgain} />}
    </Modal>
  );
}

function Story({ book, closeRef, onClose, onOpenTrip, onPlanAgain }) {
  const { trip, tint, story, coverUri, from } = book;
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  // The book's pages, its last ("The end") swapped for the way into the trip.
  const pages = useMemo(() => buildTripBook(trip, tint, story)
    .filter((p) => !SKIP.has(p.type))
    .map((p) => (p.type === 'theend' ? { ...p, type: 'opentrip', number: null } : p)), [trip, tint, story]);
  const pageCount = bookPageCount(pages);
  const last = pages.length - 1;
  const color = bookColor(tint);

  // The page as big as fits between the top bar and the buttons.
  const top = insets.top + 74;
  const bottom = insets.bottom + 92;
  const room = height - top - bottom;
  const pageW = Math.floor(Math.min(width - 32, (room - 12) / RATIO));
  const pageH = Math.round(pageW * RATIO);
  const pageX = (width - pageW) / 2;
  const pageY = top + (room - pageH) / 2;
  const scale = pageW / PAGE_W;

  // Where it grows from: the book on the shelf, or (no place) a little
  // smaller in the middle.
  const start = from
    ? {
      x: from.x + from.width / 2 - (pageX + pageW / 2),
      y: from.y + from.height / 2 - (pageY + pageH / 2),
      k: from.width / pageW,
    }
    : { x: 0, y: 24, k: 0.9 };

  // `pos`: the page you're on (a fraction mid-slide). `open`: 0 on the
  // shelf, 1 full screen. `drag`: pulled down this far, to close.
  const pos = useSharedValue(0);
  const open = useSharedValue(0);
  const drag = useSharedValue(0);
  const [page, setPage] = useState(0);
  const [closing, setClosing] = useState(false);
  // While closing from inside the book, the cover comes back over the page.
  const coverBack = useSharedValue(0);

  const onPage = useCallback((n) => {
    setPage(n);
    Haptics.selectionAsync().catch(() => {});
  }, []);
  useAnimatedReaction(
    () => Math.round(pos.get()),
    (now, before) => { if (before != null && now !== before) scheduleOnRN(onPage, now); },
    [onPage],
  );

  // In: once the cover is ready, it lifts off the shelf and grows.
  const [ready, setReady] = useState(false);
  const readyNow = useSharedValue(0);
  useEffect(() => {
    if (!ready) return;
    readyNow.set(1);
    open.set(withTiming(1, { duration: reduced ? 0 : 460, easing: GROW }));
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  // Don't wait long for the cover.
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 350);
    return () => clearTimeout(t);
  }, []);

  // Out: the cover comes back over the page, and it all shrinks back into
  // the book on the shelf.
  const close = useCallback(() => {
    if (closing) return;
    setClosing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const ms = reduced ? 0 : 380;
    coverBack.set(withTiming(1, { duration: reduced ? 0 : 150 }));
    drag.set(withTiming(0, { duration: ms, easing: SHRINK }));
    open.set(withTiming(0, { duration: ms, easing: SHRINK }, (done) => {
      if (done) scheduleOnRN(onClose);
    }));
  }, [closing, coverBack, drag, open, onClose, reduced]);
  useEffect(() => {
    closeRef.current = close;
    return () => { closeRef.current = null; };
  }, [close, closeRef]);

  const goTo = useCallback((target) => {
    'worklet';
    const to = Math.max(0, Math.min(last, target));
    pos.set(withTiming(to, { duration: reduced ? 0 : 340, easing: SLIDE }));
  }, [last, pos, reduced]);

  // Swipe sideways: the page follows your finger.
  const from0 = useSharedValue(0);
  const slide = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet';
      from0.set(Math.round(pos.get()));
    },
    onUpdate: (e) => {
      'worklet';
      const f = from0.get();
      const next = f - e.translationX / (width * 0.8);
      const lo = Math.max(0, f - 1);
      const hi = Math.min(last, f + 1);
      // A little give past the first and last pages.
      if (next < lo) pos.set(lo - Math.min(0.12, (lo - next) * 0.3));
      else if (next > hi) pos.set(hi + Math.min(0.12, (next - hi) * 0.3));
      else pos.set(next);
    },
    onDeactivate: (e) => {
      'worklet';
      const f = from0.get();
      const flung = pos.get() - (e.velocityX / (width * 0.8)) * 0.2;
      goTo(Math.max(f - 1, Math.min(f + 1, Math.round(flung))));
    },
  });
  // Pull down to put the book back.
  const pull = usePanGesture({
    activeOffsetY: 14,
    failOffsetX: [-16, 16],
    onUpdate: (e) => {
      'worklet';
      drag.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > 110 || e.velocityY > 800) scheduleOnRN(close);
      else drag.set(withSpring(0, { damping: 20, stiffness: 220 }));
    },
  });
  const tap = useTapGesture({
    // The last page's buttons still get their press.
    cancelsTouchesInView: false,
    onActivate: (e) => {
      'worklet';
      goTo(Math.round(pos.get()) + (e.x < width * 0.3 ? -1 : 1));
    },
  });
  const gesture = useCompetingGestures(slide, pull, tap);

  // The pile of pages: grows from the book, follows a pull down.
  const pile = useAnimatedStyle(() => {
    const o = open.get();
    const d = drag.get();
    const k = (start.k + (1 - start.k) * o) * (1 - Math.min(0.25, d / 1400));
    return {
      opacity: from ? readyNow.get() : o,
      transform: [
        { translateX: start.x * (1 - o) },
        { translateY: start.y * (1 - o) + d * 0.9 },
        { scale: k },
      ],
    };
  });
  const backdrop = useAnimatedStyle(() => ({
    opacity: open.get() * (1 - Math.min(0.6, drag.get() / 500)),
  }));
  const chrome = useAnimatedStyle(() => ({
    opacity: interpolate(open.get(), [0.55, 1], [0, 1], Extrapolation.CLAMP) * (1 - Math.min(1, drag.get() / 160)),
  }));
  // The buttons under the page, gone as the last page (which has them on
  // the card) slides in.
  const actions = useAnimatedStyle(() => ({
    opacity: interpolate(open.get(), [0.55, 1], [0, 1], Extrapolation.CLAMP)
      * (1 - Math.min(1, drag.get() / 160))
      * interpolate(pos.get(), [last - 1, last - 0.4], [1, 0], Extrapolation.CLAMP),
  }));
  const coverOver = useAnimatedStyle(() => ({ opacity: coverBack.get() }));
  // The card's shadow: it lifts as it leaves the shelf.
  const lift = useAnimatedStyle(() => ({ opacity: open.get() }));

  // Pages drawn: the cover, and the ones either side of where you are.
  const shown = [...new Set([0, page - 1, page, page + 1])].filter((i) => i >= 0 && i <= last).sort((a, b) => a - b);
  const current = pages[page];
  const where = current?.type === 'opentrip'
    ? 'The end'
    : current?.number != null ? `Page ${current.number} of ${pageCount}` : `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`;
  const leave = (fn) => () => {
    onClose();
    fn(trip);
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <StatusBar barStyle="dark-content" />
      <Animated.View style={[styles.fill, { backgroundColor: BACKDROP }, backdrop]}>
        {/* A faint wash of the book's colour. */}
        <View style={[styles.fill, { backgroundColor: color, opacity: 0.07 }]} />
      </Animated.View>

      <GestureDetector gesture={gesture}>
        <View
          style={styles.fill}
          collapsable={false}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`${trip.name}, ${where}`}
          accessibilityHint="Swipe up or down to turn the page"
          accessibilityActions={[
            { name: 'increment' },
            { name: 'decrement' },
            { name: 'escape' },
            // The last page's buttons (inside this one element for screen readers).
            ...(current?.type === 'opentrip' ? [{ name: 'openTrip', label: 'Open the trip' }, { name: 'planAgain', label: 'Plan it again' }] : []),
          ]}
          onAccessibilityAction={(e) => {
            const name = e.nativeEvent.actionName;
            if (name === 'openTrip') leave(onOpenTrip)();
            if (name === 'planAgain') leave(onPlanAgain)();
            if (name === 'increment') goTo(page + 1);
            if (name === 'decrement') goTo(page - 1);
            if (name === 'escape') close();
          }}
        >
          <Animated.View style={[styles.pile, { left: pageX, top: pageY, width: pageW, height: pageH }, pile]}>
            <Animated.View style={[styles.lift, { borderTopRightRadius: pageW * CORNER, borderBottomRightRadius: pageW * CORNER }, lift]} />
            {shown.map((i) => (
              <PageCard key={pages[i].key} index={i} pos={pos} pageW={pageW} pageH={pageH} width={width} z={i} wash={BACKDROP}>
                {i === 0 && <CoverArt book={book} width={pageW} height={pageH} onReady={() => setReady(true)} />}
                {i > 0 && pages[i].type === 'opentrip' && (
                  <OpenTripPage book={book} width={pageW} height={pageH} onOpenTrip={leave(onOpenTrip)} onPlanAgain={leave(onPlanAgain)} />
                )}
                {i > 0 && pages[i].type !== 'opentrip' && <MemoryPage page={pages[i]} scale={scale} coverUri={coverUri} single />}
              </PageCard>
            ))}
            {/* Closing from inside: the cover comes back on top. */}
            {(closing || page > 0) && (
              <Animated.View style={[styles.cardClip, { zIndex: 1000, borderTopRightRadius: pageW * CORNER, borderBottomRightRadius: pageW * CORNER }, coverOver]}>
                <CoverArt book={book} width={pageW} height={pageH} />
              </Animated.View>
            )}
          </Animated.View>
        </View>
      </GestureDetector>

      <Animated.View style={[styles.top, { paddingTop: insets.top + 10 }, chrome]} pointerEvents="box-none">
        <View style={styles.segments}>
          {pages.map((p, i) => <Segment key={p.key} index={i} pos={pos} />)}
        </View>
        <View style={styles.header}>
          <TouchableOpacity style={styles.close} onPress={close} accessibilityRole="button" accessibilityLabel="Close the book" hitSlop={8}>
            <Ionicons name="close" size={22} color={COLORS.primary} />
          </TouchableOpacity>
          <View style={styles.titleWrap}>
            <Text style={styles.title} numberOfLines={1}>{trip.name}</Text>
            <Text style={styles.where}>{where}</Text>
          </View>
          <View style={styles.closeSpace} />
        </View>
      </Animated.View>

      <Animated.View
        style={[styles.actions, { paddingBottom: insets.bottom + 20 }, actions]}
        pointerEvents={page === last ? 'none' : 'box-none'}
        importantForAccessibility={page === last ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={page === last}
      >
        <TouchableOpacity style={styles.round} onPress={leave(onPlanAgain)} accessibilityRole="button" accessibilityLabel={`Plan ${trip.name} again`}>
          <Ionicons name="copy-outline" size={19} color={COLORS.primary} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.openButton} onPress={leave(onOpenTrip)} accessibilityRole="button" activeOpacity={0.88}>
          <Text style={styles.openText}>Open the trip</Text>
        </TouchableOpacity>
      </Animated.View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  pile: {
    position: 'absolute',
  },
  // The shadow under the pile (on its own layer: the cards clip).
  lift: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 3,
    borderBottomLeftRadius: 3,
    backgroundColor: BACKDROP,
    // boxShadow, not elevation: on Android an elevated view draws over the
    // pages.
    boxShadow: '0px 14px 28px rgba(28,40,51,0.24)',
  },
  card: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderTopLeftRadius: 3,
    borderBottomLeftRadius: 3,
    backgroundColor: '#FBFAF7',
    boxShadow: '0px 4px 12px rgba(28,40,51,0.14)',
  },
  cardClip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 3,
    borderBottomLeftRadius: 3,
    overflow: 'hidden',
  },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  segments: {
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 14,
  },
  segment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(18,40,60,0.12)',
  },
  segmentFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
    backgroundColor: COLORS.primary,
    transformOrigin: 'left center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(18,40,60,0.07)',
  },
  closeSpace: {
    width: 44,
  },
  titleWrap: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  title: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 17,
    color: COLORS.primary,
  },
  where: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  actions: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    paddingTop: 12,
  },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(18,40,60,0.1)',
  },
  openButton: {
    height: 48,
    paddingHorizontal: 24,
    borderRadius: 24,
    backgroundColor: COLORS.accent,
    justifyContent: 'center',
  },
  openText: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 15,
    color: COLORS.white,
  },
  endPage: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F6F1E7',
  },
  endCover: {
    overflow: 'hidden',
    borderTopLeftRadius: 2,
    borderBottomLeftRadius: 2,
    transform: [{ rotate: '-4deg' }],
    boxShadow: '0px 8px 18px rgba(28,40,51,0.22)',
  },
  endTitle: {
    fontFamily: 'Caveat_700Bold',
    color: '#2B3F51',
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  endFacts: {
    fontFamily: 'DMMono_500Medium',
    color: 'rgba(43,63,81,0.7)',
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  endButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
  },
  endButtonText: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
  },
  endAgain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  endAgainText: {
    fontFamily: 'Poppins_500Medium',
    color: COLORS.primary,
  },
});
