import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, useWindowDimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedScrollHandler,
  useAnimatedReaction,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { BookFront, bookColor, shortRange } from './MemoryPage';
import { LazyPhotoArea } from './LazyPhotos';
import BookViewer from './BookViewer';
import { getMyJournals } from '../services/journalsService';
import { storiesByTrip, buildTripBook, bookPageCount } from '../utils/memoryBook';
import { has3D, why3D } from '../three/support';
import { may3D, known3D, starting3D, working3D, failed3D } from '../three/glGuard';
import * as Sentry from '@sentry/react-native';
import { sentryEnabled } from '../config/sentry';

// The 3D shelf, only in builds that have the 3D pieces (see three/support).
let Shelf3D;
function shelf3D() {
  if (Shelf3D === undefined) {
    Shelf3D = has3D() ? require('./BookShelf3D').default : null;
    if (__DEV__ && !Shelf3D) console.warn('[Memories] no 3D in this app:', why3D());
  }
  return Shelf3D;
}

const BOOK_W = 150;
const BOOK_H = 210;
const SPINE = 11;
// Room each book takes on the shelf.
const SLOT = 168;

// Your stories, once per app session (they add photos and a line).
let storiesCache = null;

/**
 * The shelf's years, for jumping back to old trips: each year with the
 * first book from it, in shelf order. Null when they'd mislead: one year
 * only, or the shelf not in date order (sorted by name, a year's books
 * aren't together).
 */
function shelfYears(entries) {
  const runs = [];
  let year = null;
  entries.forEach((e, i) => {
    const d = e.trip.startDate ? new Date(e.trip.startDate) : null;
    // No date: goes with the books around it.
    const y = d && !Number.isNaN(d.getTime()) ? d.getUTCFullYear() : year;
    if (y == null) return;
    if (y !== year) {
      runs.push({ year: y, first: i });
      year = y;
    }
  });
  if (runs.length < 2) return null;
  if (new Set(runs.map((r) => r.year)).size !== runs.length) return null;
  return runs;
}

/** A row of years under the shelf: tap one to slide to its first book. */
function YearChips({ years, middle, dark, onPick }) {
  const styles = useStyles();
  // The year of the book in the middle.
  let on = 0;
  years.forEach((r, i) => { if (middle >= r.first) on = i; });
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.years}
      contentContainerStyle={styles.yearsRow}
    >
      {years.map((r, i) => {
        const active = i === on;
        return (
          <Pressable
            key={r.year}
            onPress={() => onPick(r.first)}
            hitSlop={6}
            style={[styles.year, active && (dark ? styles.yearOnDark : styles.yearOn)]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`Trips from ${r.year}`}
          >
            <Text
              style={[
                styles.yearText,
                dark && styles.onDarkSub,
                active && (dark ? styles.yearTextOnDark : styles.yearTextOn),
              ]}
            >
              {r.year}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A closed book standing on the shelf: spine, cover, and page edges. */
function ShelfBook({ entry, tint, photoUri, index, x, onOpen, onMenu }) {
  const styles = useStyles();
  const { trip } = entry;
  const style = useAnimatedStyle(() => {
    // 0 in the middle, 1 one book to the right, -1 one to the left.
    const d = (index * SLOT - x.get()) / SLOT;
    return {
      transform: [
        { perspective: 900 },
        { translateX: interpolate(d, [-2, -1, 0, 1, 2], [34, 16, 0, -16, -34], Extrapolation.CLAMP) },
        { rotateY: `${interpolate(d, [-1, 0, 1], [32, 0, -32], Extrapolation.CLAMP)}deg` },
        { scale: interpolate(Math.abs(d), [0, 1], [1, 0.84], Extrapolation.CLAMP) },
      ],
    };
  });
  const shade = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs((index * SLOT - x.get()) / SLOT), [0, 1, 2], [0, 0.22, 0.4], Extrapolation.CLAMP),
  }));
  const color = bookColor(tint);
  return (
    <View style={styles.slot}>
      <Animated.View style={[styles.book, style]}>
        <Pressable
          onPress={onOpen}
          onLongPress={onMenu}
          delayLongPress={350}
          accessibilityRole="button"
          accessibilityLabel={`${trip.name}, ${shortRange(trip)}. Open the book`}
          accessibilityHint="Hold for more"
        >
          <View style={styles.bookBody}>
            {/* Page edges, peeking out at the side. */}
            <View style={styles.pagesEdge} />
            <View style={[styles.spine, { backgroundColor: color }]}>
              <View style={styles.spineBand} />
              <View style={[styles.spineBand, { top: undefined, bottom: 18 }]} />
            </View>
            <View style={styles.front}>
              <BookFront trip={trip} tint={tint} photoUri={photoUri} width={BOOK_W - SPINE} height={BOOK_H} />
              {/* The hinge: a soft crease where the cover meets the spine. */}
              <View style={styles.hinge} />
            </View>
          </View>
          <Animated.View style={[styles.shade, shade]} pointerEvents="none" />
        </Pressable>
      </Animated.View>
      <View style={styles.floorShadow} />
    </View>
  );
}

/**
 * Memories on My Trips: a shelf of books, one per finished trip, newest
 * first. Scroll sideways along the shelf; tap a book to open it (see
 * BookViewer), hold it for the trip's menu.
 *
 * @param {Array<{ trip, isOwner, host }>} entries
 * @param {(trip) => string|null} coverFor   the trip's cover photo
 * @param {(trip) => void} onOpenTrip
 * @param {(trip) => void} onPlanAgain
 * @param {(entry) => void} onMenu
 */
export default function MemoryShelf({ entries, coverFor, onOpenTrip, onPlanAgain, onMenu }) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const [stories, setStories] = useState(() => storiesCache || new Map());
  useEffect(() => {
    let live = true;
    getMyJournals()
      .then((list) => {
        storiesCache = storiesByTrip(list);
        if (live) setStories(storiesCache);
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  const x = useSharedValue(0);
  const [middle, setMiddle] = useState(0);
  const tick = useCallback(() => Haptics.selectionAsync().catch(() => {}), []);
  // Quiet while a year chip slides the shelf past many books (one buzz
  // per book would rattle).
  const quietUntil = useRef(0);
  const onMiddle = useCallback((i) => {
    setMiddle(i);
    if (Date.now() > quietUntil.current) tick();
  }, [tick]);
  const last = Math.max(0, entries.length - 1);
  const onScroll = useAnimatedScrollHandler({ onScroll: (e) => { x.set(e.contentOffset.x); } });
  useAnimatedReaction(
    () => Math.min(last, Math.max(0, Math.round(x.get() / SLOT))),
    (now, before) => { if (before != null && now !== before) scheduleOnRN(onMiddle, now); },
    [last, onMiddle],
  );
  // Photos on books scrolled into view load then.
  const area = useRef(null);

  const [open, setOpen] = useState(null);
  const shelfRef = useRef(null);
  const photoFor = useCallback((trip) => stories.get(String(trip.id))?.photos?.[0] || coverFor(trip), [stories, coverFor]);
  // `rect`: where the book's cover is in the 3D shelf, so the story grows
  // out of it (and goes back into it).
  const openBook = (entry, index, rect = null) => {
    if (!entry) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const book = {
      trip: entry.trip,
      tint: index,
      index,
      story: stories.get(String(entry.trip.id)) || null,
      coverUri: coverFor(entry.trip),
      photoUri: photoFor(entry.trip),
      from: null,
    };
    if (!rect || !shelfRef.current) {
      setOpen(book);
      return;
    }
    shelfRef.current.measureInWindow((x, y) => {
      setOpen({ ...book, from: { x: x + rect.x, y: y + rect.y, width: rect.width, height: rect.height } });
    });
  };
  // Real 3D books when this build can draw them; the flat shelf if not (or
  // if 3D fails on this phone).
  const Shelf = shelf3D();
  const [flat, setFlat] = useState(!Shelf || known3D() === false);
  // 3D only once we know it hasn't crashed this phone before (see
  // three/glGuard), and "trying" is written down before it starts.
  const [go3D, setGo3D] = useState(false);
  const drawnTimer = useRef(null);
  const onDrawn = useCallback(() => {
    if (drawnTimer.current) return;
    drawnTimer.current = setTimeout(working3D, 1000);
  }, []);
  useEffect(() => {
    if (!Shelf) return undefined;
    let live = true;
    let timer = null;
    may3D().then(async (ok) => {
      if (!live) return;
      if (!ok) {
        setFlat(true);
        return;
      }
      await starting3D();
      if (!live) return;
      setGo3D(true);
      // Ran a while without taking the app down: it works here. Usually
      // decided sooner, a moment after the first frame is drawn (onDrawn):
      // a crash after that (a trip's screen, say) isn't the shelf's doing
      // and mustn't switch this phone to the flat shelf.
      timer = setTimeout(working3D, 8000);
    });
    return () => {
      live = false;
      if (timer) {
        clearTimeout(timer);
        working3D();
      }
      if (drawnTimer.current) clearTimeout(drawnTimer.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Year chips: slide the shelf to a year's first book.
  const years = useMemo(() => shelfYears(entries), [entries]);
  const goTo3D = useRef(null);
  const list = useRef(null);
  const goToBook = (i) => {
    Haptics.selectionAsync().catch(() => {});
    quietUntil.current = Date.now() + 900;
    if (flat) {
      list.current?.scrollToOffset({ offset: i * SLOT, animated: true });
      // Photos load when a scroll ends, and a scroll made in code may not say so.
      setTimeout(() => area.current?.check(), 450);
    } else goTo3D.current?.(i);
  };

  const current = entries[Math.min(middle, last)];
  const pages = useMemo(() => {
    if (!current) return 0;
    return bookPageCount(buildTripBook(current.trip, middle, stories.get(String(current.trip.id)) || null));
  }, [current, middle, stories]);
  if (!entries.length) return null;
  const side = (width - SLOT) / 2;
  const shelfH = Math.round(Math.min(520, Math.max(390, width * 1.22)));

  return (
    <View style={[styles.shelf, flat && styles.shelfDark]}>
      {!flat && !go3D && <View style={{ height: shelfH }} />}
      {!flat && go3D && (
        <View ref={shelfRef} collapsable={false}>
          <Shelf
            height={shelfH}
            entries={entries}
            photoFor={photoFor}
            lifted={open?.from ? open.index : -1}
            onMiddle={onMiddle}
            onOpen={(i, rect) => openBook(entries[i], i, rect)}
            onMenu={(i) => { tick(); if (entries[i]) onMenu(entries[i]); }}
            onDrawn={onDrawn}
            goToRef={goTo3D}
            onFail={(e) => {
              if (__DEV__) console.warn('[Memories] 3D shelf failed, showing the flat one:', e?.message || e);
              // Caught, so Sentry wouldn't hear of it otherwise.
              if (sentryEnabled) Sentry.captureException(e instanceof Error ? e : new Error(String(e?.message || e)), { tags: { feature: 'memories-3d' } });
              failed3D();
              setFlat(true);
            }}
          />
        </View>
      )}
      {flat && (
      <LazyPhotoArea ref={area}>
        <Animated.FlatList
          ref={list}
          data={entries}
          horizontal
          keyExtractor={(e) => String(e.trip.id)}
          showsHorizontalScrollIndicator={false}
          snapToInterval={SLOT}
          decelerationRate="fast"
          contentContainerStyle={{ paddingHorizontal: side, paddingTop: 26, paddingBottom: 8 }}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={() => area.current?.check()}
          onScrollEndDrag={() => area.current?.check()}
          renderItem={({ item, index }) => (
            <ShelfBook
              entry={item}
              tint={index}
              index={index}
              x={x}
              photoUri={photoFor(item.trip)}
              onOpen={() => openBook(item, index)}
              onMenu={() => { tick(); onMenu(item); }}
            />
          )}
        />
      </LazyPhotoArea>
      )}
      {flat && <View style={styles.ledge} />}
      {!!current && (
        <View style={[styles.caption, !flat && { marginTop: -Math.round(shelfH * 0.15) }]}>
          <Text style={[styles.captionTitle, flat && styles.onDark]} numberOfLines={1}>{current.trip.name}</Text>
          <Text style={[styles.captionSub, flat && styles.onDarkSub]} numberOfLines={1}>
            {[shortRange(current.trip), `${pages} ${pages === 1 ? 'page' : 'pages'}`].filter(Boolean).join(' · ')}
          </Text>
        </View>
      )}
      {!!years && <YearChips years={years} middle={middle} dark={flat} onPick={goToBook} />}

      <BookViewer
        book={open}
        onClose={() => setOpen(null)}
        onOpenTrip={onOpenTrip}
        onPlanAgain={onPlanAgain}
      />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  shelf: {
    // Edge to edge, out of the list's side padding.
    marginHorizontal: -SIZES.spacing_base,
    marginBottom: 16,
  },
  // The flat shelf (no 3D) keeps its dark band.
  shelfDark: {
    backgroundColor: isDark ? COLORS.sand : COLORS.primary,
    paddingBottom: 18,
  },
  slot: {
    width: SLOT,
    alignItems: 'center',
  },
  book: {
    width: BOOK_W,
    height: BOOK_H,
  },
  bookBody: {
    width: BOOK_W,
    height: BOOK_H,
    flexDirection: 'row',
  },
  pagesEdge: {
    position: 'absolute',
    right: -3,
    top: 3,
    bottom: 3,
    width: 8,
    borderRadius: 2,
    backgroundColor: '#F3F5F7',
    borderRightWidth: 1,
    borderRightColor: '#C9D4DD',
  },
  spine: {
    width: SPINE,
    height: BOOK_H,
    borderTopLeftRadius: 4,
    borderBottomLeftRadius: 4,
  },
  spineBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 18,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  front: {
    width: BOOK_W - SPINE,
    height: BOOK_H,
  },
  hinge: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  shade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 4,
    backgroundColor: '#0E1720',
  },
  floorShadow: {
    width: BOOK_W * 0.8,
    height: 10,
    borderRadius: 50,
    marginTop: 6,
    backgroundColor: isDark ? 'rgba(0,0,0,0.7)' : 'rgba(0,0,0,0.28)',
    transform: [{ scaleY: 0.6 }],
  },
  ledge: {
    height: 2,
    marginHorizontal: 24,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  caption: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 4,
  },
  captionTitle: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 17,
    color: COLORS.primary,
  },
  captionSub: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  onDark: {
    color: COLORS.white,
  },
  onDarkSub: {
    color: '#C9D4DD',
  },
  years: {
    marginTop: 10,
    flexGrow: 0,
  },
  yearsRow: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 20,
  },
  year: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  yearOn: {
    backgroundColor: COLORS.primaryFill,
  },
  yearOnDark: {
    backgroundColor: COLORS.white,
  },
  yearText: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  yearTextOn: {
    color: COLORS.white,
  },
  yearTextOnDark: {
    color: isDark ? COLORS.backgroundWarm : COLORS.primary,
  },
}));
