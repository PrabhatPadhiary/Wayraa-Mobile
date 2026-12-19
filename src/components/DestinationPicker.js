import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Pressable,
  ScrollView,
  ActivityIndicator,
  StatusBar,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Reanimated, {
  FadeIn,
  FadeOut,
  FadeInDown,
  FadeInLeft,
  FadeInRight,
  useSharedValue,
  useAnimatedStyle,
  useAnimatedScrollHandler,
  interpolate,
  Easing,
  runOnJS,
  cubicBezier,
} from 'react-native-reanimated';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { CURATED_DESTINATIONS } from '../constants/curatedDestinations';
import { searchAnyPlace, getPlaceDetails, placeCoords } from '../services';
import { getDestinationActivities } from '../services/offersService';
import { getTripDrafts } from '../services/tripDraft';
// Shared with Explore: places you searched for there show here too.
import { getRecentSearches, addRecentSearch } from '../services/recentSearches';
import { GoogleMapsText } from './GoogleMapsLogo';
import PlaceImage from './PlaceImage';
import SheetModal from './SheetModal';
import { placeIconFor } from './PlaceSearchField';

const MAX_RECENT = 5;
const DEBOUNCE_MS = 300;
const MAX_RESULTS = 7;

// The ideas: one short mixed list (no filters), the first few areas from
// each category taking turns, so beaches, mountains and cities alternate.
// A trip goes to an area (a city, island, country): single spots
// (Mount Fuji, a beach) stay on Explore.
const IDEA_SOURCES = [
  { key: 'beaches', tag: 'Beach' },
  { key: 'mountains', tag: 'Mountains' },
  { key: 'cities', tag: 'City' },
  { key: 'historical', tag: 'History' },
];
const PER_SOURCE = 3;

/**
 * Get the next page ready for a card: its coordinates, then its tours (and
 * the first few tour photos), so "While you're in …" is there on arrival
 * instead of after two lookups in a row. Shared caches, and a request
 * already on its way is reused, so the form's own calls find these.
 */
function warmTrip(d) {
  if (!d?.placeId) return;
  getPlaceDetails(d.placeId)
    .then((details) => {
      const c = placeCoords(details);
      if (!c) return null;
      return getDestinationActivities({ name: d.name, lat: c.lat, lng: c.lng });
    })
    .then((r) => {
      const urls = (r?.items || []).map((o) => o.imageUrl).filter(Boolean).slice(0, 3);
      if (urls.length) Image.prefetch(urls, 'memory-disk').catch(() => {});
    })
    .catch(() => {});
}
// How long a card has to stay in the middle before we get its trip ready
// (swiping past doesn't count).
const WARM_AFTER_MS = 700;

const draftTitle = (d) => d.tripName || `Trip to ${d.dest?.name || 'your trip'}`;
// The curated photos are asked for 600px wide (fine for Explore's small
// tiles); a card here is a tall poster, up to ~300x480pt, so 600x375 got
// stretched 3x on an iPhone. Ask Pexels for a sharp, already-cropped
// poster instead. (Same URL for the card and the ticket it flies into.)
const posterImage = (uri) =>
  typeof uri === 'string' && uri.includes('images.pexels.com')
    ? uri.replace(/\?.*$/, '?auto=compress&cs=tinysrgb&fit=crop&w=900&h=1400')
    : uri;
const IDEAS = (() => {
  const lists = IDEA_SOURCES.map(({ key, tag }) =>
    (CURATED_DESTINATIONS[key] || [])
      .filter((d) => d.kind !== 'place')
      .map((d) => ({ ...d, tag, image: posterImage(d.image) })));
  const seen = new Set();
  const out = [];
  for (let i = 0; out.length < IDEA_SOURCES.length * PER_SOURCE && lists.some((l) => i < l.length); i++) {
    for (const l of lists) {
      const d = l[i];
      if (!d || seen.has(d.placeId)) continue;
      if (out.filter((x) => x.tag === d.tag).length >= PER_SOURCE) continue;
      seen.add(d.placeId);
      out.push(d);
    }
  }
  return out;
})();
// Handed back with a pick, so the form returns here (only one set now).
const IDEAS_KEY = 'ideas';

/**
 * "Where to?": the first step of Create trip when there's no destination yet.
 *
 *  - The title is the search field (any city, region or country).
 *  - Recent places (shared with Explore's recent searches).
 *  - Ideas: one mixed set of big photo cards from the curated list, with our own
 *    photos (never Google's), swiped sideways.
 *  - An unfinished trip to continue, if there is one.
 *
 * Picking a card hands over its photo and where the card sat on screen, so
 * the photo can grow into the trip's hero.
 *
 * @param {(dest: { placeId, name, secondary, photoUrl? }, from?: { x, y, width, height, uri }) => void} onPick
 * @param {(draft) => void} onResume   continue an unfinished trip
 * @param {() => void} onClose
 */
export default function DestinationPicker({
  onPick, onResume, onClose,
  initialIndex = 0, returningPlaceId, onReturnTarget,
}) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const cardWidth = Math.round(screenWidth * 0.7);
  // The card takes the height the rest of the page leaves (title, search,
  // dots, button), so the button lands near the bottom; kept to a poster
  // shape on very short or very tall screens.
  // Unfinished trips (shown as chips above the cards, which make room).
  const [drafts, setDrafts] = useState([]);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const fitHeight = screenHeight - insets.top - insets.bottom - PAGE_CHROME - (drafts.length > 0 ? DRAFTS_ROW : 0);
  const cardHeight = Math.round(Math.min(cardWidth * 1.6, Math.max(cardWidth * 1.2, fitHeight)));
  // Each card's slot (card + gap); the one in focus sits in the middle.
  const interval = cardWidth + CARD_GAP;
  const sidePad = Math.round((screenWidth - cardWidth) / 2);

  // Back from the form: open where you were (that card centred).
  const category = IDEAS_KEY;
  const cards = IDEAS;
  const listRef = useRef(null);
  const cardRefs = useRef({});
  // The carousel: how far it has scrolled (on the UI thread, for the cards'
  // size), and which card is in focus (a tap on another brings it in first).
  const startIndex = Math.max(0, Math.min(initialIndex, cards.length - 1));
  const scrollX = useSharedValue(startIndex * interval);
  const [focusIndex, setFocusIndex] = useState(startIndex);
  const lastIndex = useSharedValue(startIndex);
  // Coming back: the cards beside the returning one slide in from the sides
  // (decided once, on the way in).
  const returning = useRef(!!returningPlaceId).current;
  const onCardsScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollX.value = e.contentOffset.x;
      // The card nearest the middle is in focus (the dots and button follow).
      const i = Math.round(e.contentOffset.x / interval);
      if (i !== lastIndex.value) {
        lastIndex.value = i;
        runOnJS(setFocusIndex)(i);
      }
    },
  });

  const [recent, setRecent] = useState([]);
  useEffect(() => {
    getRecentSearches()
      .then((list) => setRecent(
        list
          // Older entries are just a name (no placeId): shown too, and searched for when tapped.
          .map((r) => (typeof r === 'string' ? { name: r } : r))
          .filter((r) => r?.name)
          .slice(0, MAX_RECENT),
      ))
      .catch(() => {});
    getTripDrafts().then(setDrafts).catch(() => {});
  }, []);

  // ── Search ──
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [focused, setFocused] = useState(false);
  const timer = useRef(null);
  const latest = useRef('');
  useEffect(() => () => clearTimeout(timer.current), []);
  const onChange = (text) => {
    setQuery(text);
    clearTimeout(timer.current);
    const q = text.trim();
    latest.current = q;
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(async () => {
      const found = await searchAnyPlace(q, { regionsOnly: true }).catch(() => null);
      if (latest.current !== q) return; // a newer query is on its way
      setResults(found ? found.slice(0, MAX_RESULTS) : null);
      setSearching(false);
    }, DEBOUNCE_MS);
  };
  const typing = query.trim().length >= 2;

  // Picked from search: remembered with the recent ones (here and on Explore).
  const remember = (place) => {
    addRecentSearch(place).catch(() => {});
  };
  const pickPlace = (place) => {
    remember(place);
    onPick({ placeId: place.placeId, name: place.name, secondary: place.secondary || '' }, undefined, { category, index: focusIndex });
  };

  // The card in focus, once it's been there a moment: get its trip ready.
  useEffect(() => {
    const d = cards[focusIndex];
    if (!d) return undefined;
    const t = setTimeout(() => warmTrip(d), WARM_AFTER_MS);
    return () => clearTimeout(t);
  }, [focusIndex, cards]);

  const pickCard = (d, index) => {
    // A card beside the one in focus: bring it in first.
    if (index !== focusIndex) {
      listRef.current?.scrollToOffset({ offset: index * interval, animated: true });
      setFocusIndex(index);
      return;
    }
    Haptics.selectionAsync().catch(() => {});
    const dest = { placeId: d.placeId, name: d.name, secondary: d.country, photoUrl: d.image };
    const node = cardRefs.current[d.placeId];
    if (!node?.measureInWindow) {
      onPick(dest, undefined, { category, index });
      return;
    }
    node.measureInWindow((x, y, width, height) => {
      onPick(dest, width ? { x, y, width, height, uri: d.image } : undefined, { category, index });
    });
  };

  const focusedCard = cards[Math.min(focusIndex, cards.length - 1)];

  // The returning card: where it sits on screen, for the photo to fly back into.
  const measured = useRef(false);
  const measureReturn = (placeId) => {
    if (measured.current) return;
    setTimeout(() => {
      const node = cardRefs.current[placeId];
      if (!node?.measureInWindow) { onReturnTarget?.(null); return; }
      node.measureInWindow((x, y, width, height) => {
        if (measured.current) return;
        measured.current = true;
        onReturnTarget?.(width ? { x, y, width, height } : null);
      });
    }, 60);
  };

  const renderCard = ({ item: d, index }) => (
    <CarouselCard
      d={d}
      index={index}
      scrollX={scrollX}
      interval={interval}
      width={cardWidth}
      height={cardHeight}
      focused={index === focusIndex}
      cardRef={(r) => { cardRefs.current[d.placeId] = r; }}
      onPress={() => pickCard(d, index)}
      hidden={d.placeId === returningPlaceId}
      enterFrom={returning ? (index < startIndex ? 'left' : index > startIndex ? 'right' : null) : null}
      onReady={d.placeId === returningPlaceId && onReturnTarget ? () => measureReturn(d.placeId) : undefined}
    />
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle={statusBar} animated />

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + 64, paddingBottom: insets.bottom + SIZES.spacing_base }}
      >
        {/* Title, then a real search field under it. */}
        <Reanimated.View entering={FadeInDown.duration(380)} style={styles.head}>
          <Text style={styles.title} accessibilityRole="header">Where to?</Text>
          <View style={[styles.searchField, focused && styles.searchFieldFocused]}>
            <Feather name="search" size={19} color={focused ? COLORS.primary : COLORS.textMuted} />
            <View style={styles.searchArea}>
            {/* Our own placeholder: the input's built-in one sits too low on
                iPhone with Poppins (same fix as Explore's search). */}
            {query.length === 0 && (
              <Text style={styles.searchPlaceholder} numberOfLines={1} pointerEvents="none">
                Search a city or country
              </Text>
            )}
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={onChange}
              selectionColor={COLORS.accent}
              autoCorrect={false}
              returnKeyType="search"
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              accessibilityLabel="Search a city, region or country"
            />
            </View>
            {searching ? (
              <ActivityIndicator color={COLORS.accent} />
            ) : query ? (
              <TouchableOpacity onPress={() => onChange('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear">
                <Feather name="x-circle" size={19} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        </Reanimated.View>

        {typing ? (
          // ── Search results ── (no card until there's something to show:
          // an empty one was a thin white line while the first search ran)
          results !== null && results.length === 0 && searching ? null : (
          <Reanimated.View key="results" entering={FadeIn.duration(180)} style={styles.results}>
            {results === null ? (
              <Text style={styles.empty}>Couldn't search right now. Check your connection and try again.</Text>
            ) : results.length === 0 && !searching ? (
              <Text style={styles.empty}>No places match “{query.trim()}”. Try a city or country name.</Text>
            ) : (
              <>
                {results.map((r, i) => (
                  <TouchableOpacity
                    key={r.placeId}
                    style={[styles.result, i > 0 && styles.resultDivider]}
                    onPress={() => pickPlace(r)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`${r.name}${r.secondary ? `, ${r.secondary}` : ''}`}
                  >
                    <View style={styles.resultIcon}>
                      <Feather name={placeIconFor(r)} size={16} color={COLORS.primary} />
                    </View>
                    <View style={styles.resultText}>
                      <HighlightedName name={r.name} query={query.trim()} />
                      {!!r.secondary && <Text style={styles.resultSub} numberOfLines={1}>{r.secondary}</Text>}
                    </View>
                    <Feather name="arrow-up-right" size={17} color={COLORS.textMuted} />
                  </TouchableOpacity>
                ))}
                {results.length > 0 && <GoogleMapsText />}
              </>
            )}
          </Reanimated.View>
          )
        ) : focused && recent.length > 0 ? (
          // ── In the search field, nothing typed yet: recent places ──
          // (Only here, so they don't push the ideas down the screen.)
          <Reanimated.View key="recent" entering={FadeIn.duration(180)}>
            {/* A small heading above its card. */}
            <Text style={styles.section}>Recent</Text>
            <View style={[styles.results, styles.recentCard]}>
            {recent.map((r, i) => (
              <TouchableOpacity
                key={r.placeId || r.name}
                style={[styles.result, i > 0 && styles.resultDivider]}
                onPress={() => (r.placeId ? pickPlace(r) : onChange(r.name))}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`${r.name}${r.secondary ? `, ${r.secondary}` : ''}`}
              >
                <View style={styles.resultIcon}>
                  <Ionicons name="time-outline" size={16} color={COLORS.primary} />
                </View>
                <View style={styles.resultText}>
                  <Text style={styles.resultName} numberOfLines={1}>{r.name}</Text>
                  {!!r.secondary && <Text style={styles.resultSub} numberOfLines={1}>{r.secondary}</Text>}
                </View>
                <Feather name="arrow-up-left" size={17} color={COLORS.textMuted} />
              </TouchableOpacity>
            ))}
            </View>
          </Reanimated.View>
        ) : (
          <Reanimated.View key="ideas" entering={FadeIn.duration(220)} exiting={FadeOut.duration(120)}>
            {/* Unfinished trips: one slim line under the search with the
                latest; any others in a small sheet ("+2 more"). No boxes: it
                mustn't read as a second field or take room. */}
            {drafts.length > 0 && (
              <View style={styles.draftsLine}>
                <Ionicons name="time-outline" size={15} color={COLORS.textMuted} />
                <TouchableOpacity
                  style={styles.draft}
                  onPress={() => onResume(drafts[0])}
                  activeOpacity={0.6}
                  hitSlop={{ top: 8, bottom: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Continue planning ${draftTitle(drafts[0])}`}
                >
                  <Text style={styles.draftsLabel} numberOfLines={1}>
                    Continue <Text style={styles.draftName}>{draftTitle(drafts[0])}</Text>
                  </Text>
                  <Ionicons name="arrow-forward" size={14} color={COLORS.accentText} />
                </TouchableOpacity>
                {drafts.length > 1 && (
                  <TouchableOpacity
                    onPress={() => setDraftsOpen(true)}
                    activeOpacity={0.6}
                    hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={`${drafts.length - 1} more unfinished ${drafts.length === 2 ? 'trip' : 'trips'}`}
                  >
                    <Text style={styles.draftsMore}>+{drafts.length - 1} more</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            <View>
              <Reanimated.FlatList
                ref={listRef}
                data={cards}
                keyExtractor={(d) => d.placeId}
                renderItem={renderCard}
                extraData={focusIndex}
                horizontal
                showsHorizontalScrollIndicator={false}
                snapToInterval={interval}
                decelerationRate="fast"
                onScroll={onCardsScroll}
                scrollEventThrottle={16}
                contentContainerStyle={[styles.cards, { paddingHorizontal: sidePad }]}
                ItemSeparatorComponent={CardGap}
                getItemLayout={(_, i) => ({ length: interval, offset: interval * i, index: i })}
                initialNumToRender={3}
                initialScrollIndex={startIndex || undefined}
                windowSize={5}
              />
            </View>

            {/* Where you are in the set, and the card in focus as a button. */}
            <View style={styles.dots}>
              {cards.map((d, i) => (
                <View key={d.placeId} style={[styles.dot, i === focusIndex && styles.dotOn]} />
              ))}
            </View>
            {!!focusedCard && (
              <TouchableOpacity
                style={styles.cta}
                onPress={() => pickCard(focusedCard, focusIndex)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Choose ${focusedCard.name}`}
              >
                <Text style={styles.ctaText} numberOfLines={1}>
                  Choose <Text style={styles.ctaName}>{focusedCard.name}</Text>
                </Text>
              </TouchableOpacity>
            )}

          </Reanimated.View>
        )}
      </ScrollView>

      <TouchableOpacity
        style={[styles.close, { top: insets.top + SIZES.spacing_sm }]}
        onPress={onClose}
        accessibilityLabel="Close"
        accessibilityRole="button"
        activeOpacity={0.8}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="close" size={22} color={COLORS.textPrimary} />
      </TouchableOpacity>

      {/* All unfinished trips. */}
      <SheetModal visible={draftsOpen} onRequestClose={() => setDraftsOpen(false)} style={styles.sheetBackdrop}>
        <Pressable style={styles.fill} onPress={() => setDraftsOpen(false)} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + SIZES.spacing_base }]}>
          <View style={styles.grabber} />
          <Text style={styles.sheetTitle}>Continue planning</Text>
          {drafts.map((d, i) => (
            <TouchableOpacity
              key={d.id}
              style={[styles.draftRow, i > 0 && styles.resultDivider]}
              onPress={() => { setDraftsOpen(false); onResume(d); }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Continue planning ${draftTitle(d)}`}
            >
              <View style={styles.draftThumb}>
                {d.dest?.photoUrl
                  ? <PlaceImage source={{ uri: d.dest.photoUrl }} style={styles.fill} contentFit="cover" />
                  : <Ionicons name="map-outline" size={18} color={COLORS.accentText} />}
              </View>
              <View style={styles.resultText}>
                <Text style={styles.resultName} numberOfLines={1}>{draftTitle(d)}</Text>
                {!!d.dest?.name && <Text style={styles.resultSub} numberOfLines={1}>{d.dest.name}</Text>}
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
        </View>
      </SheetModal>
    </View>
  );
}

/** A result's name with the typed letters in bold. */
function HighlightedName({ name, query }) {
  const styles = useStyles();
  const at = query ? name.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) return <Text style={styles.resultName} numberOfLines={1}>{name}</Text>;
  return (
    <Text style={styles.resultName} numberOfLines={1}>
      {name.slice(0, at)}
      <Text style={styles.resultNameMatch}>{name.slice(at, at + query.length)}</Text>
      {name.slice(at + query.length)}
    </Text>
  );
}

const CARD_GAP = 12;
// Everything on the page but the card, in points (top gap, title, search,
// gaps, dots, button, bottom gap).
const PAGE_CHROME = 345;
// The "Continue:" line, when there are unfinished trips: the line and its gap.
const DRAFTS_ROW = 40;
const CardGap = () => <View style={{ width: CARD_GAP }} />;

/**
 * A destination card in the carousel. The one in focus is full size; the
 * ones beside it are smaller and dimmer, and grow as they slide into the
 * middle (on the UI thread, following the finger).
 */
function CarouselCard({ d, index, scrollX, interval, width, height, focused, cardRef, onPress, hidden, enterFrom, onReady }) {
  const styles = useStyles();
  const sizeStyle = useAnimatedStyle(() => {
    const away = Math.abs(index - scrollX.value / interval); // 0 in focus, 1 one card away
    return { transform: [{ scale: interpolate(away, [0, 1], [1, 0.86], 'clamp') }] };
  });
  const dimStyle = useAnimatedStyle(() => {
    const away = Math.abs(index - scrollX.value / interval);
    return { opacity: interpolate(away, [0, 1], [0, 0.35], 'clamp') };
  });
  const textStyle = useAnimatedStyle(() => {
    const away = Math.abs(index - scrollX.value / interval);
    return {
      opacity: interpolate(away, [0, 1], [1, 0.4], 'clamp'),
      transform: [{ translateY: interpolate(away, [0, 1], [0, 8], 'clamp') }],
    };
  });
  return (
    <Reanimated.View
      // Sliding in (on the way back) on its own layer, so it doesn't fight
      // the size that follows the scroll.
      style={[{ width, height }, hidden && styles.hiddenCard]}
      onLayout={onReady}
      entering={enterFrom === 'left'
        ? FadeInLeft.duration(420).delay(60).easing(Easing.bezier(0.32, 0.72, 0, 1))
        : enterFrom === 'right'
          ? FadeInRight.duration(420).delay(60).easing(Easing.bezier(0.32, 0.72, 0, 1))
          : undefined}
    >
    <Reanimated.View style={[styles.fillCard, sizeStyle]}>
      <Pressable
        ref={cardRef}
        onPress={onPress}
        style={({ pressed }) => [styles.card, styles.fillCard, pressed && focused && styles.cardPressed]}
        accessibilityRole="button"
        accessibilityLabel={`${d.name}, ${d.country}`}
        accessibilityHint={focused ? 'Plan a trip here' : 'Show this place'}
      >
        <Image source={{ uri: d.image }} style={styles.fill} contentFit="cover" cachePolicy="memory-disk" transition={200} />
        <LinearGradient
          colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.15)', 'rgba(0,0,0,0.72)']}
          locations={[0, 0.5, 1]}
          style={styles.fill}
        />
        {/* Cards beside the focused one sit a little in shadow. */}
        <Reanimated.View pointerEvents="none" style={[styles.fill, styles.dim, dimStyle]} />
        <Reanimated.View style={[styles.cardText, textStyle]}>
          {!!d.tag && <Text style={styles.cardTag}>{d.tag}</Text>}
          <Text style={styles.cardName} numberOfLines={2}>{d.name}</Text>
          <Text style={styles.cardCountry} numberOfLines={1}>{d.country}</Text>
        </Reanimated.View>
      </Pressable>
    </Reanimated.View>
    </Reanimated.View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm,
  },
  // Written out (RN 0.88: spreading absoluteFillObject does nothing).
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  close: {
    position: 'absolute',
    left: SIZES.spacing_lg,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: isDark ? '#283541' : '#E3E8ED',
  },

  head: {
    paddingHorizontal: SIZES.spacing_lg,
  },
  title: {
    fontSize: 36,
    lineHeight: 46,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  searchField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    height: 52,
    marginTop: SIZES.spacing_base,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: isDark ? '#283541' : '#E3E8ED',
    shadowColor: '#0E1620',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  searchFieldFocused: {
    borderColor: COLORS.primary,
  },
  searchArea: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
  },
  searchPlaceholder: {
    position: 'absolute',
    left: 0,
    right: 0,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  searchInput: {
    paddingVertical: 0,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },

  section: {
    marginTop: SIZES.spacing_xl,
    marginBottom: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_lg,
    fontSize: SIZES.sm,
    letterSpacing: 1,
    textTransform: 'uppercase',
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  fillCard: {
    flex: 1,
  },
  dim: {
    backgroundColor: '#0E1620',
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
    marginTop: SIZES.spacing_base,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: isDark ? '#364757' : '#D5DCE3',
    transitionProperty: ['width', 'backgroundColor'],
    transitionDuration: '240ms',
    transitionTimingFunction: cubicBezier(0.32, 0.72, 0, 1),
  },
  dotOn: {
    width: 16,
    backgroundColor: COLORS.primaryFill,
  },
  // A plain button (the slide is on the form, the last step). A set width:
  // sized to the name, it grew and shrank with every card swiped past.
  cta: {
    alignSelf: 'center',
    width: 240,
    maxWidth: '80%',
    marginTop: SIZES.spacing_xl,
    marginBottom: SIZES.spacing_base,
    paddingVertical: 12,
    paddingHorizontal: SIZES.spacing_xl,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.primaryFill,
  },
  ctaText: {
    textAlign: 'center',
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.8)',
    includeFontPadding: false,
  },
  ctaName: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
  },

  cards: {
    paddingTop: SIZES.spacing_xl,
  },
  hiddenCard: {
    opacity: 0,
  },
  card: {
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: isDark ? '#1F2B36' : '#C9D3DC',
  },
  cardPressed: {
    transform: [{ scale: 0.98 }],
  },
  cardText: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    bottom: SIZES.spacing_base,
  },
  cardTag: {
    alignSelf: 'flex-start',
    marginBottom: SIZES.spacing_sm,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: SIZES.radius_full,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.22)',
    fontSize: 11,
    letterSpacing: 0.4,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  cardName: {
    fontSize: 24,
    lineHeight: 30,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  cardCountry: {
    marginTop: 2,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: 'rgba(255,255,255,0.85)',
    includeFontPadding: false,
  },

  recentCard: {
    marginTop: 0,
  },
  results: {
    marginTop: SIZES.spacing_lg,
    marginHorizontal: SIZES.spacing_lg,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_xs,
    borderRadius: SIZES.radius_xl,
    backgroundColor: COLORS.surface,
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: 13,
  },
  resultDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  resultIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? '#1F2B36' : '#EEF2F5',
  },
  resultText: {
    flex: 1,
    minWidth: 0,
  },
  resultName: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  resultNameMatch: {
    fontFamily: 'Poppins_700Bold',
  },
  resultSub: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  empty: {
    paddingVertical: SIZES.spacing_lg,
    fontSize: SIZES.md,
    lineHeight: 21,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },

  draftsLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SIZES.spacing_base,
    paddingHorizontal: SIZES.spacing_lg,
  },
  draft: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  draftsLabel: {
    flexShrink: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  draftName: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
  },
  draftsMore: {
    marginLeft: 4,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    textDecorationLine: 'underline',
    includeFontPadding: false,
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_sm,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: isDark ? '#364757' : '#D5DCE3',
    marginBottom: SIZES.spacing_base,
  },
  sheetTitle: {
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  draftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_md,
  },
  draftThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? '#6A3424' : '#F7DDD2',
  },
}));
