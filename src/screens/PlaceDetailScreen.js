import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  StatusBar,
  ScrollView,
  Animated,
  Linking,
  Dimensions,
  Platform,
  Share,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useBottomBar } from '../context/BottomBarContext';
import Image from '../components/PlaceImage';
import { LinearGradient } from 'expo-linear-gradient';
import MapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import { Ionicons, Feather } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { AddToTripSheet, PhotoViewer } from '../components';
import PlaceStories from '../components/PlaceStories';
import BookableActivities from '../components/BookableActivities';
import { openOffer } from '../services/offersService';
import RatingRow from '../components/RatingRow';
import {
  getPlaceDetails,
  getFavourites,
  addFavourite,
  removeFavourite,
  tripCategoryForPlace,
  AuthRequiredError,
  peekFavourites,
} from '../services';
import GoogleMapsLogo from '../components/GoogleMapsLogo';
import PhotoCredit from '../components/PhotoCredit';
import { buildTripPlaceDto, toTripCategory, createTripParamsForPlace } from '../utils/tripPlaces';
import useTripPicks from '../hooks/useTripPicks';
import { areaFromAddress as areaOf, formatCentreDistance } from '../utils/address';
import { distanceKm } from '../utils/itinerary';
import { useTip } from '../components/Tips';
import * as Haptics from 'expo-haptics';
import { HeartPop, SwapIcon, RevealImage } from '../components/Motion';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { showSignIn } from '../components/SignInHost';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const HERO_HEIGHT = Math.round(SCREEN_HEIGHT * 0.5);
// Same canvas as the trip page, so the two read as one app.
// The swipeable photos at the top; tap one for full screen.
const HERO_PHOTOS = 5;

/** Readable category from the page it was opened from ("food" -> "Food"). */
function categoryLabel(category) {
  const c = (category || '').toLowerCase();
  if (!c) return null;
  if (c.startsWith('stay')) return 'Stay';
  if (c === 'activities') return 'Things to do';
  return c.charAt(0).toUpperCase() + c.slice(1);
}

/** Neighbourhood from an address: "…, Halasuru, Bengaluru, Karnataka 560008, India" -> "Halasuru". */
function areaFromAddress(address) {
  const parts = (address || '').split(',').map((x) => x.replace(/\d+/g, '').trim()).filter(Boolean);
  if (parts.length >= 4) return parts[parts.length - 4];
  return parts[0] || '';
}

/** Google price level (0-4) as rupee symbols; 0 is free. */
function priceLabel(level) {
  if (level == null) return null;
  return level === 0 ? 'Free' : '₹'.repeat(level);
}

/** Today's line from Google's weekdayText (Monday first): "11:00 AM – 11:00 PM". */
function todaysHours(weekdayText) {
  if (!weekdayText?.length) return null;
  const line = weekdayText[(new Date().getDay() + 6) % 7] || '';
  return line.split(': ').slice(1).join(': ') || null;
}

/** Section heading: tinted icon bubble + title, as on the trip page. */
function SectionTitle({ icon, tint, color, title, right }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionHead}>
      <View style={styles.sectionTitleRow}>
        <View style={[styles.sectionIcon, { backgroundColor: tint }]}>
          <Feather name={icon} size={15} color={color} />
        </View>
        <Text style={styles.sectionTitle} numberOfLines={1}>{title}</Text>
      </View>
      {right}
    </View>
  );
}

/**
 * PlaceDetailScreen — one place (a café, a hotel, a sight).
 *
 * Route params: { placeId, name, vicinity, photoUrl, rating, category, pickForTrip,
 *   city } — `city` ({ name, lat, lng }) adds "2.5 km from Dubai centre" when the
 *   page is opened from a city or trip.
 *
 * Built in the trip page's language:
 *  - Photo carousel hero with the place on it: category · area, name,
 *    rating badge + reviews pill, price (₹) and open status. Back, ♡ and
 *    share sit on the photo.
 *  - Add to trip as the one main button; Directions / Call / Website as
 *    small pills under it.
 *  - Stories from Wayraa travellers (our own), then Good to know (address,
 *    today's hours with the week on tap, phone, website, a small map),
 *    and Google reviews. Tap the photo at the top for full screen.
 */
export default function PlaceDetailScreen({ navigation, route }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  // The bottom bar slides away while scrolling down, back on scroll up.
  const {
    placeId,
    name: routeName,
    vicinity: routeVicinity,
    photoUrl: routePhotoUrl,
    rating: routeRating,
    category,
    pickForTrip,
    city,
  } = route.params || {};

  const insets = useSafeAreaInsets();

  // ── Data ─────────────────────────────────────────────────────────────────
  const [details, setDetails] = useState(null);
  useEffect(() => {
    let cancelled = false;
    getPlaceDetails(placeId).then((d) => {
      if (!cancelled && d) setDetails(d);
    });
    return () => { cancelled = true; };
  }, [placeId]);

  // Fall back to the route params while details load.
  const displayName = details?.name || routeName || 'Place';
  const displayAddress = details?.formattedAddress || routeVicinity || '';
  const displayRating = details?.rating ?? routeRating ?? null;
  const displayReviewCount = details?.userRatingsTotal ?? 0;
  const displayPhone = details?.formattedPhoneNumber || null;
  const displayWebsite = details?.website || null;
  const displayOpenNow = details?.openingHours?.openNow ?? null;
  const displayHours = details?.openingHours?.weekdayText ?? [];
  const displayReviews = details?.reviews ?? [];
  const displayCoords = details?.geometry
    ? { lat: details.geometry.latitude, lng: details.geometry.longitude }
    : null;
  const displayPhotos = (() => {
    const more = (details?.photos || []).slice(1).map((p) => p.url).filter(Boolean);
    // The photo on the card you opened is this place's first one: both links
    // share its download, so it isn't paid for again.
    const first = details?.photoUrl || routePhotoUrl;
    return first ? [first, ...more] : more;
  })();
  const heroPhoto = displayPhotos[0] || null;
  // With the city known, the shared helper also handles "A - B - Dubai" addresses.
  const area = city?.name ? areaOf(displayAddress, city.name) : areaFromAddress(displayAddress);
  const kicker = [categoryLabel(category), area].filter(Boolean).join(' · ');
  const fromCentre = city && displayCoords
    ? formatCentreDistance(
      distanceKm({ latitude: city.lat, longitude: city.lng }, { latitude: displayCoords.lat, longitude: displayCoords.lng }),
      city.name,
    )
    : null;
  const price = priceLabel(details?.priceLevel);
  const today = todaysHours(displayHours);
  const todayIndex = (new Date().getDay() + 6) % 7;

  // ── Favourites ───────────────────────────────────────────────────────────
  const [isFaved, setIsFaved] = useState(() => (peekFavourites() || []).some((f) => f.placeId === placeId));
  const [favPending, setFavPending] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      getFavourites()
        .then((favs) => { if (!cancelled) setIsFaved(favs.some((f) => f.placeId === placeId)); })
        .catch(() => {});
      return () => { cancelled = true; };
    }, [placeId])
  );
  // For finishing a save after signing in (the sheet calls back later).
  const toggleFavouriteRef = useRef(null);
  const toggleFavourite = useCallback(async () => {
    if (favPending) return;
    setFavPending(true);
    const wasFaved = isFaved;
    if (!wasFaved) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setIsFaved(!wasFaved); // optimistic
    try {
      if (wasFaved) {
        await removeFavourite(placeId);
      } else {
        const res = await addFavourite({
          placeId,
          placeName: displayName,
          category: category ?? null,
        });
        if (!res.success) setIsFaved(wasFaved);
      }
    } catch (e) {
      setIsFaved(wasFaved);
      if (e instanceof AuthRequiredError) {
        // Sign in on a sheet right here, then the place is saved.
        showSignIn({
          title: 'Sign in to save places',
          subtitle: 'Create a free account or sign in to keep favourites.',
          onSignedIn: () => { if (!wasFaved) toggleFavouriteRef.current?.(); },
        });
      }
    } finally {
      setFavPending(false);
    }
  }, [favPending, isFaved, placeId, displayName, category, navigation]);
  toggleFavouriteRef.current = toggleFavourite;

  // ── Add to trip ──────────────────────────────────────────────────────────
  const [tripSheetOpen, setTripSheetOpen] = useState(false);
  const tripSheetPlace = {
    placeId,
    name: displayName,
    vicinity: displayAddress,
    rating: displayRating,
    userRatingsTotal: displayReviewCount,
    category,
    photos: details?.photos,
    geometry: details?.geometry,
    previewUrl: heroPhoto,
  };
  // Came here while choosing places for a trip stop (pickForTrip): the
  // button ticks this place in the same draft as the + on the cards; it's
  // saved when you confirm with "Add N places" on the list.
  // pickedId: the trip place id when it's on the stop ('' = on it, id not
  // known yet), null when it isn't.
  const pickTripId = pickForTrip?.tripId;
  const pickDestId = pickForTrip?.destinationId;
  const {
    picked: pickedOnStop,
    saved: savedOnStop,
    toggle: togglePlace,
    refresh: refreshPicked,
  } = useTripPicks({
    tripId: pickTripId,
    destId: pickDestId,
    seed: pickForTrip?.saved,
  });
  // While picking, the bar holds this place's action, so it stays up.
  const onBarScroll = useHideTabBarOnScroll(undefined, { pinned: !!pickForTrip });
  const { claimBar, releaseBar } = useBottomBar();
  const barOwner = route?.key;
  const isFocused = useIsFocused();
  // The bar's action is set up below (it needs togglePick).
  const pickBarRef = useRef(null);
  useFocusEffect(useCallback(() => {
    if (pickTripId && pickDestId) refreshPicked().catch(() => {});
  }, [pickTripId, pickDestId, refreshPicked]));

  const togglePick = () => {
    togglePlace(placeId, () => {
      const cat = toTripCategory(category) || tripCategoryForPlace(details?.types || [], displayName);
      return buildTripPlaceDto({
        placeId,
        name: displayName,
        geometry: details?.geometry,
      }, cat);
    });
  };
  const isPicked = pickedOnStop.has(placeId);
  // On the trip already, or only ticked (saved when you confirm on the list).
  const isSavedOnStop = savedOnStop.has(placeId);
  // While choosing places for a trip stop, the bottom bar is this place's
  // one action: tick it (or untick it) and go back to the list, where "Add
  // N places" saves everything chosen.
  const pickBarLabel = isPicked ? (isSavedOnStop ? 'Remove from trip' : 'Remove from selection') : 'Add to trip';
  pickBarRef.current = () => {
    togglePick();
    navigation.goBack();
  };
  // Claimed again only when the label changes (claiming re-renders the
  // screens using the bar, so it mustn't run on every render).
  useEffect(() => {
    if (!pickForTrip || !isFocused) return undefined;
    claimBar(barOwner, {
      cta: {
        label: pickBarLabel,
        icon: isPicked ? 'close-circle-outline' : 'add-circle-outline',
        onPress: () => pickBarRef.current?.(),
      },
      ctaOnly: true,
    });
    return () => releaseBar(barOwner);
  }, [pickForTrip, isFocused, pickBarLabel, isPicked, claimBar, releaseBar, barOwner]);

  const openTripFromSheet = (tripId, tripName) => {
    navigation.getParent()?.navigate('MyTrips', {
      screen: 'TripDetail',
      params: { tripId, tripName },
      initial: false,
    });
  };

  // ── Photos, hours, reviews ───────────────────────────────────────────────
  const [viewerIndex, setViewerIndex] = useState(null);
  const [heroPage, setHeroPage] = useState(0);
  // Reviews pager: its width (one review per page) and the page shown.
  const [reviewWidth, setReviewWidth] = useState(0);
  const [reviewPage, setReviewPage] = useState(0);
  // The review opened in full ("Read more"), by index: one at a time. The
  // pager is as tall as its tallest review, so an open one would leave gaps
  // under the short ones; it closes as soon as you start a swipe.
  const [openReview, setOpenReview] = useState(null);
  const toggleReview = (i) => setOpenReview((prev) => (prev === i ? null : i));
  // Roughly how many characters fit in a closed review (6 lines at its
  // width): longer ones get "Read more".
  const reviewFits = Math.floor(((reviewWidth || REVIEW_WIDTH) - SIZES.spacing_md * 2) / 6.8) * REVIEW_LINES;

  // Hero photos loop: swiping past the last comes back to the first (and back
  // from the first to the last). The pager holds [last, ...photos, first];
  // landing on a copy jumps, without animation, to the real photo.
  const heroRef = useRef(null);
  const heroPlaced = useRef(false);
  const heroPhotos = displayPhotos.slice(0, HERO_PHOTOS);
  const heroCount = heroPhotos.length;
  const heroLoops = heroCount > 1;
  // [url, index of the real photo] per slide, copies at both ends.
  const heroSlides = heroLoops
    ? [[heroPhotos[heroCount - 1], heroCount - 1], ...heroPhotos.map((u, i) => [u, i]), [heroPhotos[0], 0]]
    : heroPhotos.map((u, i) => [u, i]);
  // Each photo is a paid Google request, so only the first loads with the
  // page. Another loads the moment a swipe starts to bring it in.
  const [seenPhotos, setSeenPhotos] = useState(() => new Set());
  const heroSwiped = useRef(false);
  const heroShown = (url, real) => real === 0 || seenPhotos.has(url);
  const showSlidesAt = (x) => {
    // Until you swipe, the pager is only being put on its first photo.
    if (!heroSwiped.current) return;
    const page = x / SCREEN_WIDTH;
    // A hair of movement isn't a swipe.
    const urls = [Math.floor(page + 0.02), Math.ceil(page - 0.02)].map((i) => heroSlides[i]?.[0]).filter(Boolean);
    if (urls.some((u) => !seenPhotos.has(u))) setSeenPhotos((prev) => new Set([...prev, ...urls]));
  };
  const onHeroScrollEnd = (e) => {
    const page = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    if (!heroLoops) {
      setHeroPage(page);
      return;
    }
    if (page === 0) {
      heroRef.current?.scrollTo({ x: heroCount * SCREEN_WIDTH, animated: false });
      setHeroPage(heroCount - 1);
    } else if (page === heroCount + 1) {
      heroRef.current?.scrollTo({ x: SCREEN_WIDTH, animated: false });
      setHeroPage(0);
    } else {
      setHeroPage(page - 1);
    }
  };
  // While swiping: the dot follows each photo as it passes (the loop's extra
  // copies at either end count as the photo they show).
  const onHeroScroll = (e) => {
    showSlidesAt(e.nativeEvent.contentOffset.x);
    const page = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    if (!heroLoops) { setHeroPage(page); return; }
    setHeroPage((((page - 1) % heroCount) + heroCount) % heroCount);
  };
  // Start on the first real photo (again when more photos arrive).
  useEffect(() => {
    setHeroPage(0);
    if (heroLoops) heroRef.current?.scrollTo({ x: SCREEN_WIDTH, animated: false });
  }, [heroCount, heroLoops]);
  const [hoursExpanded, setHoursExpanded] = useState(false);

  // ── Scroll: sticky header + status bar ───────────────────────────────────
  const scrollY = useRef(new Animated.Value(0)).current;

  // Tapping the rating in the header scrolls down to the Google reviews.
  const scrollRef = useRef(null);

  // One-time tip: saving places (not while picking places for a trip stop).
  const heartTipRef = useRef(null);
  useTip('place_save', heartTipRef, {
    enabled: !pickForTrip,
    title: 'Save it for later',
    text: 'Tap the heart to keep this place in Favourites. Use Add to trip to put it straight into a plan.',
  });
  const sheetY = useRef(0);
  const reviewsY = useRef(null);
  const scrollToReviews = () => {
    if (reviewsY.current == null) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, sheetY.current + reviewsY.current - 80), animated: true });
  };
  // The compact bar takes over as soon as the photo starts moving up (about
  // when its own back / share / ♡ buttons would slide under the status bar).
  const HEADER_SHOW_AT = 60;
  const headerOpacity = scrollY.interpolate({
    inputRange: [HEADER_SHOW_AT - 40, HEADER_SHOW_AT],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const [darkStatusBar, setDarkStatusBar] = useState(false);
  const darkRef = useRef(false);
  const onScroll = (e) => {
    const dark = e.nativeEvent.contentOffset.y > HEADER_SHOW_AT - 20;
    if (dark !== darkRef.current) {
      darkRef.current = dark;
      setDarkStatusBar(dark);
    }
  };

  // ── Actions ──────────────────────────────────────────────────────────────
  const handleDirections = () => {
    const query = displayCoords ? `${displayCoords.lat},${displayCoords.lng}` : encodeURIComponent(displayAddress);
    const url = Platform.OS === 'ios' ? `maps://?q=${query}` : `geo:0,0?q=${query}`;
    Linking.openURL(url).catch(() => Linking.openURL(`https://maps.google.com/?q=${query}`));
  };
  const handleCall = () => { if (displayPhone) Linking.openURL(`tel:${displayPhone}`); };
  const handleWebsite = () => { if (displayWebsite) Linking.openURL(displayWebsite); };
  // Their own booking: the website in the in-app browser, else a call.
  const handleReserve = () => {
    if (displayWebsite) openOffer(displayWebsite);
    else handleCall();
  };
  const mapsLink = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(displayName)}&query_place_id=${encodeURIComponent(placeId)}`;
  const openOnGoogleMaps = () => Linking.openURL(details?.googleMapsUrl || mapsLink).catch(() => {});
  const handleShare = () => {
    const link = mapsLink;
    Share.share(
      { message: `${displayName}${displayAddress ? `, ${displayAddress}` : ''}\n${link}`, url: link },
      { subject: displayName }
    ).catch(() => {});
  };

  // Google's logo under its information, with the way to the place on Google Maps.
  const googleRow = (label) => (
    <View style={styles.googleRow}>
      <GoogleMapsLogo style={styles.googleLogo} />
      <TouchableOpacity
        style={styles.googleLink}
        onPress={openOnGoogleMaps}
        activeOpacity={0.7}
        hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
        accessibilityRole="link"
        accessibilityLabel={`${label} on Google Maps`}
      >
        <Text style={styles.googleLinkText}>{label}</Text>
        <Feather name="external-link" size={14} color={COLORS.accentText} />
      </TouchableOpacity>
    </View>
  );

  const roundButton = (icon, onPress, label, active = false, ref = undefined) => (
    <TouchableOpacity
      ref={ref}
      style={styles.roundButton}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      {/* The heart pops in when you save. */}
      <HeartPop liked={icon === 'heart'} size={20} color={COLORS.accent} buzz={false}>
        <SwapIcon name={icon} size={20} color={active ? COLORS.accent : COLORS.white} />
      </HeartPop>
    </TouchableOpacity>
  );

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <View style={styles.container}>
      <StatusBar barStyle={darkStatusBar ? statusBar : 'light-content'} animated />

      {/* Compact header that fades in once the photo scrolls away. */}
      <Animated.View
        style={[styles.stickyHeader, { opacity: headerOpacity, paddingTop: insets.top }]}
        pointerEvents={darkStatusBar ? 'auto' : 'none'}
      >
        <TouchableOpacity style={styles.stickyButton} onPress={() => navigation.goBack()} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.stickyTitle} numberOfLines={1}>{displayName}</Text>
        <TouchableOpacity style={styles.stickyButton} onPress={handleShare} accessibilityLabel="Share this place">
          <Ionicons name="share-outline" size={20} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.stickyButton}
          onPress={toggleFavourite}
          accessibilityLabel={isFaved ? 'Remove from favourites' : 'Save to favourites'}
        >
          <HeartPop liked={isFaved} size={20} color={COLORS.accent} buzz={false}>
            <SwapIcon name={isFaved ? 'heart' : 'heart-outline'} size={20} color={isFaved ? COLORS.accent : COLORS.textPrimary} />
          </HeartPop>
        </TouchableOpacity>
      </Animated.View>

      <Animated.ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
          listener: (e) => { onScroll(e); onBarScroll(e); },
        })}
        {...onBarScroll.drag}
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
      >
        {/* ── Hero: photos (swipe), the place on top ── */}
        <View style={styles.hero}>
          {heroPhoto ? (
            <ScrollView
              ref={heroRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              contentOffset={{ x: heroLoops ? SCREEN_WIDTH : 0, y: 0 }}
              onLayout={() => {
                // Android may ignore contentOffset: place it on the first photo once.
                if (heroLoops && !heroPlaced.current) {
                  heroPlaced.current = true;
                  heroRef.current?.scrollTo({ x: SCREEN_WIDTH, animated: false });
                }
              }}
              onScrollBeginDrag={() => { heroSwiped.current = true; }}
              onMomentumScrollEnd={onHeroScrollEnd}
              scrollEventThrottle={16}
              onScroll={onHeroScroll}
              accessibilityLabel={`Photos of ${displayName}, ${heroPage + 1} of ${heroCount}`}
            >
              {heroSlides.map(([url, real], i) => (
                <Pressable
                  key={i}
                  style={[styles.heroImage, styles.heroImagePending]}
                  onPress={() => setViewerIndex(real)}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`Photo ${real + 1} of ${heroCount}, open full screen`}
                >
                  {heroShown(url, real) && (
                    <RevealImage source={{ uri: url }} style={styles.heroImage} contentFit="cover" />
                  )}
                </Pressable>
              ))}
            </ScrollView>
          ) : (
            <LinearGradient colors={[COLORS.primary, '#34495C']} style={styles.heroImage} />
          )}
          <LinearGradient colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)']} style={styles.heroTopShade} pointerEvents="none" />
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.75)']}
            locations={[0, 0.4, 1]}
            style={styles.heroBottomShade}
            pointerEvents="none"
          />

          <View style={[styles.heroControls, { top: insets.top + SIZES.spacing_sm }]} pointerEvents="box-none">
            {roundButton('chevron-back', () => navigation.goBack(), 'Go back')}
            <View style={styles.heroControlsRight}>
              {roundButton('share-outline', handleShare, 'Share this place')}
              {roundButton(isFaved ? 'heart' : 'heart-outline', toggleFavourite, isFaved ? 'Remove from favourites' : 'Save to favourites', isFaved, heartTipRef)}
            </View>
          </View>

          <View style={styles.heroText} pointerEvents="box-none">
            {/* Only the rating takes taps here; the rest lets swipes reach the photos. */}
            {!!kicker && <Text style={styles.heroKicker} numberOfLines={1} pointerEvents="none">{kicker}</Text>}
            <Text style={styles.heroTitle} numberOfLines={2} accessibilityRole="header" pointerEvents="none">{displayName}</Text>
            <View style={styles.heroMeta} pointerEvents="box-none">
              {displayReviews.length > 0 ? (
                <TouchableOpacity
                  onPress={scrollToReviews}
                  activeOpacity={0.8}
                  hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                  accessibilityRole="button"
                  accessibilityHint="Shows the Google reviews"
                >
                  <RatingRow rating={displayRating} reviews={displayReviewCount} variant="badge" />
                </TouchableOpacity>
              ) : (
                <View pointerEvents="none">
                  <RatingRow rating={displayRating} reviews={displayReviewCount} variant="badge" />
                </View>
              )}
              {!!price && (
                <View style={styles.heroChip} pointerEvents="none">
                  <Text style={styles.heroChipText}>{price}</Text>
                </View>
              )}
              {displayOpenNow !== null && (
                <View style={styles.heroChip} pointerEvents="none">
                  <View style={[styles.openDot, { backgroundColor: displayOpenNow ? '#67C194' : '#EB714C' }]} />
                  <Text style={styles.heroChipText}>{displayOpenNow ? 'Open now' : 'Closed'}</Text>
                </View>
              )}
            </View>
            <View style={styles.heroBottomRow} pointerEvents="box-none">
              {heroCount > 1 && (
                <View style={styles.heroDots} pointerEvents="none">
                  {heroPhotos.map((_, i) => (
                    <View key={i} style={[styles.heroDot, i === heroPage && styles.heroDotOn]} />
                  ))}
                </View>
              )}
              <PhotoCredit uri={heroPhotos[heroPage]} style={styles.heroCredit} />
            </View>
          </View>
        </View>

        {/* ── Sheet ── */}
        <View style={styles.sheet} onLayout={(e) => { sheetY.current = e.nativeEvent.layout.y; }}>
          {/* Main action + quick actions */}
          <View style={styles.card}>
            {/* Choosing places for a trip: the bottom bar holds this place's
                action (no second button here). */}
            {!pickForTrip && (
              <TouchableOpacity
                style={styles.addButton}
                onPress={() => setTripSheetOpen(true)}
                activeOpacity={0.9}
                accessibilityRole="button"
              >
                <Feather name="plus" size={18} color={COLORS.white} />
                <Text style={styles.addButtonText}>Add to trip</Text>
              </TouchableOpacity>
            )}
            <View style={[styles.quickRow, pickForTrip && styles.quickRowFirst]}>
              <TouchableOpacity style={styles.quick} onPress={handleDirections} activeOpacity={0.85} accessibilityRole="button">
                <Feather name="navigation" size={15} color={COLORS.primary} />
                <Text style={styles.quickText}>Directions</Text>
              </TouchableOpacity>
              {!!displayPhone && (
                <TouchableOpacity style={styles.quick} onPress={handleCall} activeOpacity={0.85} accessibilityRole="button">
                  <Feather name="phone" size={15} color={COLORS.primary} />
                  <Text style={styles.quickText}>Call</Text>
                </TouchableOpacity>
              )}
              {!!displayWebsite && (
                <TouchableOpacity style={styles.quick} onPress={handleWebsite} activeOpacity={0.85} accessibilityRole="button">
                  <Feather name="globe" size={15} color={COLORS.primary} />
                  <Text style={styles.quickText}>Website</Text>
                </TouchableOpacity>
              )}
            </View>
            {/* Takes reservations (Google): book on the restaurant's own site,
                in the in-app browser, or call. */}
            {details?.reservable === true && (!!displayWebsite || !!displayPhone) && (
              <TouchableOpacity
                style={styles.reserve}
                onPress={handleReserve}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel={displayWebsite ? 'Reserve a table on their website' : 'Reserve a table by phone'}
              >
                <Feather name="calendar" size={16} color={COLORS.accentText} />
                <Text style={styles.reserveText}>Reserve a table</Text>
                <Text style={styles.reserveHow} numberOfLines={1}>
                  {displayWebsite ? 'on their website' : 'by phone'}
                </Text>
              </TouchableOpacity>
            )}
            {googleRow('See this place')}
          </View>

          {/* Stories from Wayraa travellers: ours, so it comes first. */}
          <PlaceStories
            placeId={placeId}
            placeName={displayName}
            navigation={navigation}
            prefill={{ placeId, name: displayName, address: displayAddress, coords: displayCoords, category }}
          />

          {/* Tours and tickets (Viator). Sights and activities fall back to the
              area's top tours; for stays and food only tours of the place
              itself are worth showing. Hidden when there are none. */}
          {displayCoords && (
            <BookableActivities
              source={{
                kind: 'place',
                name: displayName,
                lat: displayCoords.lat,
                lng: displayCoords.lng,
                exact: toTripCategory(category) === 'stay' || toTripCategory(category) === 'food',
              }}
            />
          )}

          {/* Good to know: address, hours, phone, website, map */}
          <View style={styles.card}>
            <SectionTitle icon="info" tint="#ECF1F5" color={COLORS.primaryLight} title="Good to know" />

            {!!displayAddress && (
              <View style={styles.infoRow} accessible accessibilityLabel={`Address: ${displayAddress}`}>
                <View style={styles.infoIcon}><Feather name="map-pin" size={16} color={COLORS.accentText} /></View>
                <Text style={styles.infoText} numberOfLines={3} selectable>{displayAddress}</Text>
              </View>
            )}

            {!!fromCentre && (
              <View style={[styles.infoRow, styles.infoDivider]} accessible accessibilityLabel={`${fromCentre}, in a straight line`}>
                <View style={styles.infoIcon}><Feather name="navigation" size={16} color={COLORS.accentText} /></View>
                <Text style={styles.infoText} numberOfLines={1}>{fromCentre}</Text>
              </View>
            )}

            {(displayOpenNow !== null || displayHours.length > 0) && (
              <>
                <TouchableOpacity
                  style={[styles.infoRow, styles.infoDivider]}
                  onPress={() => displayHours.length && setHoursExpanded((v) => !v)}
                  activeOpacity={displayHours.length ? 0.7 : 1}
                  accessibilityRole={displayHours.length ? 'button' : undefined}
                  accessibilityState={displayHours.length ? { expanded: hoursExpanded } : undefined}
                >
                  <View style={styles.infoIcon}><Feather name="clock" size={16} color={COLORS.accentText} /></View>
                  <Text style={styles.infoText} numberOfLines={1}>
                    {displayOpenNow !== null && (
                      <Text style={{ color: displayOpenNow ? '#3B9166' : '#B93B15', fontFamily: 'Poppins_600SemiBold' }}>
                        {displayOpenNow ? 'Open now' : 'Closed'}
                      </Text>
                    )}
                    {today ? `${displayOpenNow !== null ? ' · ' : ''}${today}` : ''}
                  </Text>
                  {displayHours.length > 0 && (
                    <Feather name={hoursExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.textMuted} />
                  )}
                </TouchableOpacity>
                {hoursExpanded && (
                  <View style={styles.hoursList}>
                    {displayHours.map((line, i) => {
                      const [day, ...rest] = line.split(': ');
                      const isToday = i === todayIndex;
                      return (
                        <View key={i} style={styles.hoursRow}>
                          <Text style={[styles.hoursDay, isToday && styles.hoursToday]}>{day}</Text>
                          <Text style={[styles.hoursTime, isToday && styles.hoursToday]}>{rest.join(': ') || line}</Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </>
            )}

            {!!displayPhone && (
              <TouchableOpacity style={[styles.infoRow, styles.infoDivider]} onPress={handleCall} activeOpacity={0.7} accessibilityRole="button">
                <View style={styles.infoIcon}><Feather name="phone" size={16} color={COLORS.accentText} /></View>
                <Text style={styles.infoText}>{displayPhone}</Text>
              </TouchableOpacity>
            )}

            {!!displayWebsite && (
              <TouchableOpacity style={[styles.infoRow, styles.infoDivider]} onPress={handleWebsite} activeOpacity={0.7} accessibilityRole="link">
                <View style={styles.infoIcon}><Feather name="globe" size={16} color={COLORS.accentText} /></View>
                <Text style={styles.infoText} numberOfLines={1}>{displayWebsite.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</Text>
                <Feather name="external-link" size={16} color={COLORS.textMuted} />
              </TouchableOpacity>
            )}

            {displayCoords && (
              <TouchableOpacity style={styles.mapWrap} onPress={handleDirections} activeOpacity={0.95} accessibilityRole="button" accessibilityLabel="Open in Maps">
                <MapView
                  provider={PROVIDER_DEFAULT}
                  style={styles.map}
                  region={{ latitude: displayCoords.lat, longitude: displayCoords.lng, latitudeDelta: 0.006, longitudeDelta: 0.006 }}
                  scrollEnabled={false}
                  zoomEnabled={false}
                  rotateEnabled={false}
                  pitchEnabled={false}
                  pointerEvents="none"
                >
                  <Marker coordinate={{ latitude: displayCoords.lat, longitude: displayCoords.lng }} title={displayName} />
                </MapView>
                <View style={styles.mapPill}>
                  <Feather name="navigation" size={13} color={COLORS.white} />
                  <Text style={styles.mapPillText}>Open in Maps</Text>
                </View>
              </TouchableOpacity>
            )}
          </View>

          {/* Google reviews */}
          {displayReviews.length > 0 && (
            <View style={styles.card} onLayout={(e) => { reviewsY.current = e.nativeEvent.layout.y; }}>
              <SectionTitle
                icon="message-square"
                tint="#FCE9E3"
                color="#B7421F"
                title="Google reviews"
                right={<RatingRow rating={displayRating} reviews={displayReviewCount} />}
              />
              {/* One review per page, full width, with dots like the photos. */}
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onLayout={(e) => setReviewWidth(e.nativeEvent.layout.width)}
                // Close an open review as the swipe starts, so the next one
                // arrives at its own height rather than shrinking on landing.
                onScrollBeginDrag={() => setOpenReview(null)}
                onMomentumScrollEnd={(e) => {
                  if (reviewWidth) setReviewPage(Math.round(e.nativeEvent.contentOffset.x / reviewWidth));
                }}
                // The dot follows each review as it passes, even mid-swipe.
                scrollEventThrottle={16}
                onScroll={(e) => {
                  if (reviewWidth) setReviewPage(Math.round(e.nativeEvent.contentOffset.x / reviewWidth));
                }}
              >
                {displayReviews.map((review, i) => (
                  <View key={i} style={[styles.review, { width: reviewWidth || REVIEW_WIDTH }]}>
                    {/* The reviewer, opening their page on Google Maps. */}
                    <TouchableOpacity
                      style={styles.reviewHead}
                      onPress={() => Linking.openURL(review.authorUrl).catch(() => {})}
                      disabled={!review.authorUrl}
                      activeOpacity={0.7}
                      accessibilityRole={review.authorUrl ? 'link' : undefined}
                      accessibilityLabel={`${review.authorName}, rated ${review.rating}, ${review.relativeTimeDescription || ''}`}
                    >
                      {review.profilePhotoUrl ? (
                        <Image source={{ uri: review.profilePhotoUrl }} style={styles.reviewAvatar} cachePolicy="memory" />
                      ) : (
                        <View style={[styles.reviewAvatar, styles.reviewAvatarFallback]}>
                          <Text style={styles.reviewAvatarText}>{(review.authorName?.[0] || '?').toUpperCase()}</Text>
                        </View>
                      )}
                      <View style={styles.reviewWho}>
                        <Text style={styles.reviewName} numberOfLines={1}>{review.authorName}</Text>
                        <Text style={styles.reviewTime}>{review.relativeTimeDescription}</Text>
                      </View>
                      <RatingRow rating={review.rating} />
                    </TouchableOpacity>
                    <Text style={styles.reviewText} numberOfLines={openReview === i ? undefined : REVIEW_LINES}>{review.text}</Text>
                    {(review.text || '').length > reviewFits && (
                      <TouchableOpacity
                        onPress={() => toggleReview(i)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        style={styles.reviewMore}
                        accessibilityRole="button"
                        accessibilityLabel={openReview === i ? 'Show less of this review' : 'Read the full review'}
                      >
                        <Text style={styles.reviewMoreText}>{openReview === i ? 'Show less' : 'Read more'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </ScrollView>
              {displayReviews.length > 1 && (
                <View style={styles.reviewDots} accessibilityLabel={`Review ${reviewPage + 1} of ${displayReviews.length}`}>
                  {displayReviews.map((_, i) => (
                    <View key={i} style={[styles.reviewDot, i === reviewPage && styles.reviewDotOn]} />
                  ))}
                </View>
              )}
              {googleRow('All reviews')}
            </View>
          )}
        </View>
      </Animated.ScrollView>

      <PhotoViewer
        visible={viewerIndex !== null}
        photos={heroPhotos}
        lazy
        initialIndex={viewerIndex || 0}
        onClose={() => setViewerIndex(null)}
      />
      <AddToTripSheet
        visible={tripSheetOpen}
        place={tripSheetPlace}
        preselect={pickForTrip}
        onClose={() => setTripSheetOpen(false)}
        onSignIn={() => {
          setTripSheetOpen(false);
          // Then back to the sheet, signed in.
          showSignIn({ afterClose: true, title: 'Sign in to plan trips', onSignedIn: () => setTripSheetOpen(true) });
        }}
        onCreateTrip={(category) => {
          const params = createTripParamsForPlace(tripSheetPlace, category);
          setTripSheetOpen(false);
          // After the sheet has slid away (iOS can't open a screen over a closing modal).
          setTimeout(() => navigation.navigate('CreateTrip', params), 350);
        }}
        onViewTrip={openTripFromSheet}
      />
    </View>
  );
}

// Until the reviews pager is measured: the card's inner width.
const REVIEW_WIDTH = SCREEN_WIDTH - SIZES.spacing_base * 4 - 2;
// A review shows this many lines until "Read more".
const REVIEW_LINES = 6;

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm,
  },

  // Sticky header
  stickyHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_base,
    paddingBottom: SIZES.spacing_sm,
    backgroundColor: COLORS.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  stickyButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.cardBackground,
  },
  stickyTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },

  // Hero
  hero: {
    height: HERO_HEIGHT,
    backgroundColor: COLORS.primaryFill,
  },
  heroImage: {
    width: SCREEN_WIDTH,
    height: HERO_HEIGHT,
  },
  heroTopShade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 120,
  },
  heroBottomShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '60%',
  },
  heroControls: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroControlsRight: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
  },
  roundButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  // Sits above the sheet, which overlaps the photo by 24px.
  heroText: {
    position: 'absolute',
    left: SIZES.spacing_lg,
    right: SIZES.spacing_lg,
    bottom: 24 + SIZES.spacing_base,
  },
  heroKicker: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: 'rgba(255,255,255,0.9)',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    includeFontPadding: false,
  },
  heroTitle: {
    marginTop: 2,
    fontSize: 28,
    lineHeight: 36,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    textShadowColor: 'rgba(0,0,0,0.3)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
    includeFontPadding: false,
  },
  heroMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_sm,
  },
  heroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255,255,255,0.18)',
  },
  heroChipText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  openDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  heroImagePending: {
    backgroundColor: COLORS.primaryFill,
  },
  heroBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_base,
    minHeight: 30, // the photo credit's height: nothing moves when its name arrives
    marginTop: SIZES.spacing_xs,
  },
  heroCredit: {
    marginLeft: 'auto',
  },
  heroDots: {
    flexDirection: 'row',
    gap: 5,
  },
  // Google's logo lines up with the card's text; its clear space is on the other sides.
  googleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SIZES.spacing_sm,
  },
  googleLogo: {
    marginLeft: 0,
  },
  googleLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: 5,
  },
  googleLinkText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  heroDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255,255,255,0.5)',
  },
  heroDotOn: {
    width: 16,
    backgroundColor: COLORS.surface,
  },

  // Sheet + cards (same as the trip page)
  sheet: {
    marginTop: -24,
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: SIZES.spacing_base,
    gap: SIZES.spacing_md,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
    backgroundColor: COLORS.backgroundWarm,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_xl,
    padding: SIZES.spacing_base,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
    shadowColor: '#2B3F51',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_md,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    flexShrink: 1,
  },
  sectionIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sectionTitle: {
    flexShrink: 1,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },

  // Actions
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    height: 50,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accentDeep,
  },
  addButtonText: {
    flexShrink: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  quickRow: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_md,
  },
  // No add button above it (choosing places for a trip).
  quickRowFirst: { marginTop: 0 },
  quick: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: SIZES.radius_full,
    backgroundColor: isDark ? '#1F2B36' : '#ECF1F5',
  },
  quickText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  reserve: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    marginTop: SIZES.spacing_sm,
    borderRadius: SIZES.radius_full,
    borderWidth: 1,
    borderColor: isDark ? '#6A3424' : '#F7DDD2',
    backgroundColor: isDark ? '#3A2119' : '#FDF1EC',
  },
  reserveText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  reserveHow: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },

  // Good to know
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 52,
    paddingVertical: SIZES.spacing_sm,
  },
  infoDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  infoIcon: {
    width: 34,
    height: 34,
    borderRadius: SIZES.radius_sm,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  infoText: {
    flex: 1,
    fontSize: SIZES.md,
    lineHeight: 20,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  hoursList: {
    paddingLeft: 34 + SIZES.spacing_md,
    paddingBottom: SIZES.spacing_sm,
    gap: 4,
  },
  hoursRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: SIZES.spacing_md,
  },
  hoursDay: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hoursTime: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hoursToday: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  mapWrap: {
    height: 150,
    marginTop: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    overflow: 'hidden',
    backgroundColor: COLORS.cardBackground,
  },
  map: {
    ...StyleSheet.absoluteFill,
  },
  mapPill: {
    position: 'absolute',
    right: SIZES.spacing_sm,
    bottom: SIZES.spacing_sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 6,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.primaryFill,
  },
  mapPillText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },

  // Photos

  // Reviews
  reviewDots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 5,
    marginTop: SIZES.spacing_md,
  },
  reviewDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: isDark ? '#364757' : '#D5DCE2',
  },
  reviewDotOn: {
    width: 16,
    backgroundColor: COLORS.primaryFill,
  },
  review: {
    width: REVIEW_WIDTH,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.backgroundWarm,
  },
  reviewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_sm,
  },
  reviewAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  reviewAvatarFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.primaryLight,
  },
  reviewAvatarText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  reviewWho: {
    flex: 1,
    minWidth: 0,
  },
  reviewName: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  reviewTime: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  reviewMore: {
    alignSelf: 'flex-start',
    marginTop: SIZES.spacing_xs,
  },
  reviewMoreText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  reviewText: {
    fontSize: SIZES.sm,
    lineHeight: 20,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
}));
