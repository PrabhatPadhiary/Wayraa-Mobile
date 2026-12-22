import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  FlatList,
  TextInput,
  StatusBar,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Modal,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Image from '../components/PlaceImage';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Feather } from '@expo/vector-icons';
import { cloudinarySized, IMAGE_WIDTH } from '../utils/cloudinary';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import {
  getMyTrips,
  getTripById,
  getPlaceDetails,
  journalCategoryFor,
  searchRadiusFor,
  placeCoords,
  searchAnyPlace,
  reverseGeocode,
  getJournal,
  updateJournal,
  uploadJournalPhoto,
  deleteJournalPhoto,
  reorderJournalPhotos,
  MAX_DESTINATIONS,
  getStoredUser,
  peekMyTrips,
} from '../services';
import SortablePhotoGrid from '../components/SortablePhotoGrid';
import PagerDots from '../components/PagerDots';
import WhyDisabled from '../components/WhyDisabled';
import { useShake } from '../components/Motion';
import Reanimated from 'react-native-reanimated';
import Skeleton from '../components/Skeleton';
import JournalCard from '../components/JournalCard';
import {
  newStoryDraftId, getStoryDraft, findStoryDraftForTrip, saveStoryDraft, deleteStoryDraft,
} from '../services/storyDraft';
import DraftsRow from '../components/DraftsRow';
import { showAppToast } from '../components/AppToast';
import { formatDateRange } from '../utils/tripDates';
import { normalizePhotoUrl, placePhotoUrl } from '../utils/placePhotos';
import PlaceSearchField from '../components/PlaceSearchField';
import { startStoryUpload, isStoryUploading, prepareForUpload } from '../services/storyUpload';
import { showAlert } from '../components/AppDialog';
import { groupDigits, formatAmountInput } from '../utils/money';
import { isAgencyMode, setAgencyMode } from '../services/agencyMode';
import { askForReviewAfter } from '../services/reviewPrompt';

const MAX_PHOTOS = 10;
const MAX_PLACES = 20;
const PLACE_ICONS = { food: 'coffee', stay: 'home', attraction: 'camera', other: 'map-pin' };

// Strip thumbnails: the short side at this many pixels (a 96x120 tile at 3x).
const THUMB_SIDE = 360;

/**
 * A small JPEG copy of a picked photo for the strip, so ten 12MP originals
 * aren't all decoded at once just to fill 96px tiles. The full photo is
 * only processed at upload (prepareForUpload).
 */
async function makeThumb(asset) {
  const ctx = ImageManipulator.manipulate(asset.uri);
  const portrait = asset.width && asset.height ? asset.width <= asset.height : true;
  ctx.resize(portrait ? { width: THUMB_SIDE } : { height: THUMB_SIDE });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ compress: 0.7, format: SaveFormat.JPEG });
  return saved.uri;
}

/**
 * The same photo picked twice, told apart from the picker's details: the
 * phone's own id for it (iPhone, some Androids), else its name and size.
 * Null for photos already on the story (they aren't picked again as such).
 */
function photoIdentity(p) {
  if (!p || p.existingId) return null;
  if (p.assetId) return `id:${p.assetId}`;
  if (p.fileName && p.fileSize) return `f:${p.fileName}:${p.fileSize}`;
  if (p.fileSize && p.width && p.height) return `s:${p.fileSize}:${p.width}x${p.height}`;
  return null;
}

/** A trip's saved-place category ("stays", "food", ...) as a journal place category. */
function categoryFromTrip(category) {
  const c = (category || '').toLowerCase();
  if (c.startsWith('stay')) return 'stay';
  if (c === 'food' || c.startsWith('restaurant')) return 'food';
  return 'attraction';
}

// The backend's place search covers at most this radius (metres).
const MAX_SEARCH_RADIUS = 500000;
// Room around each destination when the search covers several.
const AROUND_EACH = 50000;

/** Metres between two { lat, lng } points. */
function distanceM(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * The "Places you went" search area for every destination: one circle that
 * holds them all (null = search anywhere, when they're too far apart).
 */
function areaCovering(main, extras) {
  const points = [main, ...extras].filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const names = [main?.name, ...extras.map((e) => e.name)].filter(Boolean);
  if (!extras.length) return main;
  if (!points.length) return null;
  const center = {
    lat: points.reduce((t, p) => t + p.lat, 0) / points.length,
    lng: points.reduce((t, p) => t + p.lng, 0) / points.length,
  };
  const radius = Math.max(...points.map((p) => distanceM(center, p) + (p.radius || AROUND_EACH)));
  if (radius > MAX_SEARCH_RADIUS) return null;
  return { ...center, radius, name: names.join(', ') };
}

/** "Karnataka, India" -> "India": the country is the last part of an address line. */
function countryOf(secondary) {
  const parts = (secondary || '').split(',').map((x) => x.trim()).filter(Boolean);
  return parts[parts.length - 1] || '';
}

/**
 * Share a trip story, in three short steps (a bar on top shows where you are;
 * tap a step to go back to it):
 *
 *  1. Where: pick one of your trips (fills the destinations from its stops,
 *     the dates, travellers and its saved places, and a title), or search a
 *     city or region, plus "Add another destination" (up to 5).
 *  2. Photos: up to 10. The first is the cover, shown large in the feed
 *     card's 4:5 shape; tap a photo to make it the cover, hold and drag to
 *     reorder. Optional ("Skip for now").
 *  3. Your story: title, your experience, places you went, "More details"
 *     (pro tip, budget, tucked away) and who can see it. "Preview" shows the
 *     feed card as it will look.
 *
 * New stories are kept as a draft on the phone as you go (services/
 * storyDraft): opening New story again offers to continue it, and closing
 * asks whether to keep it.
 *
 * Opened with route param tripId (the "How was your trip?" notification the
 * day after a trip ends): that trip is picked and it opens on the photos.
 *
 * Sharing hands the post to the background uploader (services/storyUpload)
 * and goes straight back to the Community feed, which shows a progress card
 * until it's live — like Instagram. Opens over the tabs, sliding up.
 *
 * Editing (route param editJournalId): the same screen filled in from the
 * story, opening on step 3. "Save" updates it in place: text, places,
 * destinations and who can see it in one go; removed photos are deleted, new
 * ones uploaded, and the photo order (cover first) set to match.
 */
/** A place page's category (stays / food / activities) as a journal category. */
function categoryFromPlacePage(category) {
  const c = (category || '').toLowerCase();
  if (c.startsWith('stay')) return 'stay';
  if (c === 'food' || c.startsWith('restaurant')) return 'food';
  if (c) return 'attraction';
  return 'other';
}

/** City from an address line: "…, Bengaluru, Karnataka 560008, India" -> "Bengaluru". */
function cityFromAddress(address) {
  const parts = (address || '').split(',').map((x) => x.replace(/\d+/g, '').trim()).filter(Boolean);
  if (parts.length >= 3) return parts[parts.length - 3];
  return parts[0] || '';
}

export default function WriteJournalScreen({ navigation, route }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const prefillPlace = route?.params?.prefillPlace || null;
  const editId = route?.params?.editJournalId || null;
  const isEdit = !!editId;
  const insets = useSafeAreaInsets();
  // Picker assets, in picked order. When editing, the story's own photos come
  // first as { uri, existingId }. New ones get a `thumbUri` (small copy for
  // the strip) a moment after they're picked.
  // In order: the first is the cover.
  const [photos, setPhotos] = useState([]);
  // The picker has closed but hasn't handed the photos back yet (it can take
  // a few seconds for ten): the strip shows "Adding photos…" meanwhile.
  const [addingPhotos, setAddingPhotos] = useState(false);
  // "2 photos were already added" (picked again), for a few seconds.
  const [photoNotice, setPhotoNotice] = useState('');
  const noticeTimer = useRef(null);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const [title, setTitle] = useState('');
  const [story, setStory] = useState('');
  const [destination, setDestination] = useState(''); // city text saved on the story
  // The chosen destination as shown: { kind: 'region'|'trip', name, secondary }.
  const [where, setWhere] = useState(null);
  // Around the main destination: { name, lat, lng, radius } or null.
  const [area, setArea] = useState(null);
  // More destinations after the main one, in order (up to MAX_DESTINATIONS
  // in all): { name (shown), value (saved), lat?, lng? }.
  const [extraDests, setExtraDests] = useState([]);
  const [addingDest, setAddingDest] = useState(false); // the "add another" search is open
  // Where "Places you went" searches: around every destination.
  const searchArea = useMemo(() => areaCovering(area, extraDests), [area, extraDests]);
  const [trip, setTrip] = useState(null); // picked trip (fills dates etc.)
  // Tagged places: { placeName, googlePlaceId, category, fromTrip? }.
  const [places, setPlaces] = useState([]);
  // Your trips: the ones saved on the phone at once, then fresh ones.
  const [myTrips, setMyTrips] = useState(() => peekMyTrips() || []);
  const [tripsLoaded, setTripsLoaded] = useState(() => !!peekMyTrips());
  const [tips, setTips] = useState('');
  const [budget, setBudget] = useState('');
  const [visibility, setVisibility] = useState('public');

  const [error, setError] = useState('');
  const [errorShake, shakeError] = useShake(); // "Add a title to share"

  // Editing: the story as loaded, its trip (kept unless you pick another or
  // clear it) and what the form looked like, to know if anything changed.
  const [original, setOriginal] = useState(null);
  const [keptTrip, setKeptTrip] = useState(null);
  const [editLoading, setEditLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const startSnapshot = useRef(null);

  // Editing: fill the form from the story.
  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    (async () => {
      try {
        const j = await getJournal(editId);
        if (cancelled) return;
        setOriginal(j);
        setPhotos((j.photos || []).map((p) => ({ uri: p.url, existingId: p.id })));
        setTitle(j.title || '');
        setStory(j.body || '');
        setDestination(j.destination || '');
        setExtraDests((j.destinations || []).slice(1).map((v) => ({ name: v.split(',')[0].trim(), value: v })));
        if (j.destination) {
          setWhere({ kind: j.tripId ? 'trip' : 'region', name: j.destination, secondary: j.tripId ? 'From your trip' : '' });
        }
        if (j.tripId) setKeptTrip({ id: j.tripId });
        setPlaces((j.places || []).map((p) => ({
          placeName: p.placeName,
          googlePlaceId: p.googlePlaceId,
          category: p.category || 'other',
        })));
        setTips(j.proTips || '');
        setBudget(j.budget ? groupDigits(String(j.budget), j.currency || '₹') : '');
        setVisibility(j.visibility || 'public');
        // Keep "Places you went" searching around the destination.
        if (j.destination) {
          const matches = await searchAnyPlace(j.destination, { regionsOnly: true });
          const m = matches[0];
          const radius = m && searchRadiusFor(m.types);
          if (m && radius && !cancelled) {
            const coords = placeCoords(await getPlaceDetails(m.placeId));
            if (coords && !cancelled) setArea({ name: m.name, ...coords, radius });
          }
        }
        // And around the other destinations (best effort, in the background).
        (j.destinations || []).slice(1).forEach(async (v) => {
          try {
            const [m] = await searchAnyPlace(v, { regionsOnly: true });
            const coords = m && placeCoords(await getPlaceDetails(m.placeId));
            if (coords && !cancelled) {
              setExtraDests((prev) => prev.map((e) => (e.value === v ? { ...e, ...coords } : e)));
            }
          } catch { /* that one just isn't in the search area */ }
        });
      } catch (e) {
        if (!cancelled) {
          showAlert('Couldn\'t open this story', e?.message || 'Please try again.');
          navigation.goBack();
        }
      } finally {
        if (!cancelled) setEditLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [editId]); // eslint-disable-line

  // Your trips, for one-tap "where was it".
  useEffect(() => {
    getMyTrips()
      .then((t) => setMyTrips(Array.isArray(t) ? t : []))
      .catch(() => {})
      .finally(() => setTripsLoaded(true));
  }, []);

  // Opened from a place's "Share a story": tag the place, and set its city as
  // the destination (the phone's geocoder, else the address), matched to
  // Google's city so the place search is limited to it like a normal pick.
  useEffect(() => {
    if (!prefillPlace?.placeId) return;
    let cancelled = false;
    addPlaces([{
      placeName: prefillPlace.name,
      googlePlaceId: prefillPlace.placeId,
      category: categoryFromPlacePage(prefillPlace.category),
    }]);
    (async () => {
      const c = prefillPlace.coords;
      const city = (c && await reverseGeocode(c.lat, c.lng)) || cityFromAddress(prefillPlace.address);
      if (!city || cancelled) return;
      const near = c ? { lat: c.lat, lng: c.lng, radius: 50000 } : null;
      const matches = await searchAnyPlace(city, { regionsOnly: true, near });
      if (cancelled) return;
      if (matches[0]) {
        pickWhere(matches[0]);
      } else {
        // No match: still show the city, searching around the place itself.
        setWhere({ kind: 'region', name: city, secondary: '' });
        setDestination(city);
        if (c) setArea({ name: city, lat: c.lat, lng: c.lng, radius: 50000 });
      }
    })();
    return () => { cancelled = true; };
  }, []); // eslint-disable-line

  async function pickPhotos() {
    if (addingPhotos) return;
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      showAlert('That\'s the limit', `A story can have up to ${MAX_PHOTOS} photos.`);
      return;
    }
    setAddingPhotos(true);
    let assets = [];
    try {
      // The system photo picker needs no permission (Android and iOS), so we don't ask for photo access.
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        orderedSelection: true,
        selectionLimit: room,
        quality: 1,
        // iPhone: hand photos back as they are (often HEIC) instead of first
        // converting each to a full-size JPEG, which made picking ten slow.
        // prepareForUpload resizes and converts them when posting.
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
      });
      if (!result.canceled) assets = (result.assets || []).slice(0, room);
    } catch {
      showAlert('Couldn\'t add photos', 'Something went wrong opening your photos. Please try again.');
    }
    if (!mounted.current) return;
    setAddingPhotos(false);
    // The system picker can't show what's already in the story as picked,
    // so photos chosen again are skipped here (with a note).
    const have = new Set(photos.map(photoIdentity).filter(Boolean));
    const fresh = [];
    assets.forEach((a) => {
      const id = photoIdentity(a);
      if (id && have.has(id)) return;
      if (id) have.add(id);
      fresh.push(a);
    });
    const skipped = assets.length - fresh.length;
    if (skipped) {
      clearTimeout(noticeTimer.current);
      setPhotoNotice(skipped === 1 ? '1 photo was already added' : `${skipped} photos were already added`);
      noticeTimer.current = setTimeout(() => mounted.current && setPhotoNotice(''), 3500);
    }
    assets = fresh;
    if (!assets.length) return;
    setPhotos((prev) => [...prev, ...assets].slice(0, MAX_PHOTOS));

    // Thumbnails one at a time, in order, so the tiles fill in left to right
    // without decoding every original at once.
    for (const asset of assets) {
      let thumbUri;
      try {
        thumbUri = await makeThumb(asset);
      } catch {
        thumbUri = asset.uri; // fall back to the original
      }
      if (!mounted.current) return;
      setPhotos((prev) => prev.map((p) => (p.uri === asset.uri && !p.thumbUri ? { ...p, thumbUri } : p)));
    }
  }

  // Photos by key (the story's photo id, else the picked file).
  const photoKey = (p) => p.existingId || p.uri;
  const removePhoto = (key) => setPhotos((prev) => prev.filter((p) => photoKey(p) !== key));
  const makeCover = (key) => setPhotos((prev) => {
    const p = prev.find((x) => photoKey(x) === key);
    return p ? [p, ...prev.filter((x) => x !== p)] : prev;
  });
  const reorderPhotos = (keys) => setPhotos((prev) => keys
    .map((k) => prev.find((p) => photoKey(p) === k))
    .filter(Boolean));

  // Add places to the tagged list, skipping ones already there.
  const addPlaces = (list) => setPlaces((prev) => {
    const seen = new Set(prev.map((p) => p.googlePlaceId || p.placeName));
    const fresh = list.filter((p) => !seen.has(p.googlePlaceId || p.placeName));
    return [...prev, ...fresh].slice(0, MAX_PLACES);
  });
  const removePlace = (key) => setPlaces((prev) => prev.filter((p) => (p.googlePlaceId || p.placeName) !== key));

  const clearWhere = () => {
    // Removing the main destination of a searched story with others: the
    // next one becomes the main one.
    if (!trip && extraDests.length) {
      const [next, ...rest] = extraDests;
      setWhere({ kind: 'region', name: next.name, secondary: next.value !== next.name ? next.value : '' });
      setDestination(next.value);
      setArea(Number.isFinite(next.lat) ? { name: next.name, lat: next.lat, lng: next.lng, radius: next.radius || AROUND_EACH } : null);
      setExtraDests(rest);
      return;
    }
    if (trip) setPlaces((prev) => prev.filter((p) => !p.fromTrip));
    setWhere(null);
    setTrip(null);
    setKeptTrip(null);
    setArea(null);
    setDestination('');
    setExtraDests([]);
    setAddingDest(false);
  };

  // "+ Add another destination": a city or region after the main one.
  const addDestination = async (r) => {
    setAddingDest(false);
    const country = countryOf(r.secondary);
    const value = country && country !== r.name ? `${r.name}, ${country}` : r.name;
    const taken = [destination, ...extraDests.map((e) => e.value)].map((v) => v.toLowerCase());
    if (taken.includes(value.toLowerCase())) return;
    setExtraDests((prev) => [...prev, { name: r.name, value }].slice(0, MAX_DESTINATIONS - 1));
    const radius = searchRadiusFor(r.types);
    if (!radius) return; // a whole country: no point to search around
    const coords = placeCoords(await getPlaceDetails(r.placeId));
    if (coords) setExtraDests((prev) => prev.map((e) => (e.value === value ? { ...e, ...coords, radius } : e)));
  };
  const removeDestination = (value) => setExtraDests((prev) => prev.filter((e) => e.value !== value));

  // A destination from the search: a city or region. Its coordinates then
  // keep the "Places you went" search inside it.
  const pickWhere = async (r) => {
    if (trip) {
      setPlaces((prev) => prev.filter((p) => !p.fromTrip));
      setExtraDests([]); // the trip's stops
    }
    setTrip(null);
    setKeptTrip(null);
    const country = countryOf(r.secondary);
    // placeId: its photo stands in on a draft card with no photos yet.
    setWhere({ kind: 'region', name: r.name, secondary: r.secondary, placeId: r.placeId });
    setDestination(country && country !== r.name ? `${r.name}, ${country}` : r.name);
    setArea(null);
    const radius = searchRadiusFor(r.types);
    if (!radius) return; // a whole country: search places anywhere
    const coords = placeCoords(await getPlaceDetails(r.placeId));
    if (coords) setArea({ name: r.name, ...coords, radius });
  };

  // One of your trips: fills where, dates, travellers and the trip's saved places.
  const pickTrip = async (t) => {
    if (trip?.id === t.id) {
      clearWhere();
      return;
    }
    setPlaces((prev) => prev.filter((p) => !p.fromTrip));
    setArea(null);
    setExtraDests([]);
    setAddingDest(false);
    setKeptTrip(null);
    setTrip(t);
    setWhere({ kind: 'trip', name: t.primaryDestination || t.name, secondary: `From your trip · ${t.name}` });
    setDestination(t.primaryDestination || t.name || '');
    if (!title.trim()) setTitle(t.name || '');
    try {
      const full = await getTripById(t.id);
      const stops = [...(full?.destinations || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const first = stops[0];
      if (first && Number.isFinite(first.latitude) && Number.isFinite(first.longitude)) {
        setArea({ name: t.primaryDestination || first.name, lat: first.latitude, lng: first.longitude, radius: AROUND_EACH });
      }
      // The trip's other stops are the story's other destinations, in order.
      const mainName = (t.primaryDestination || first?.name || '').split(',')[0].trim().toLowerCase();
      const seen = new Set([mainName]);
      const more = [];
      stops.forEach((d) => {
        const name = (d.name || '').split(',')[0].trim();
        if (!name || seen.has(name.toLowerCase())) return;
        seen.add(name.toLowerCase());
        more.push({
          name,
          value: d.name,
          ...(Number.isFinite(d.latitude) && Number.isFinite(d.longitude) ? { lat: d.latitude, lng: d.longitude } : {}),
        });
      });
      setExtraDests(more.slice(0, MAX_DESTINATIONS - 1));
      const saved = stops.flatMap((d) => d.places || []).map((p) => ({
        placeName: p.placeName,
        googlePlaceId: p.placeId,
        category: categoryFromTrip(p.category),
        fromTrip: true,
      }));
      addPlaces(saved);
    } catch {
      // The trip still sets where and when; places can be added by hand.
    }
  };

  // What the form holds, to tell whether an edit changed anything.
  const snapshot = () => JSON.stringify([
    photos.map(photoKey), title, story, destination, extraDests.map((e) => e.value),
    trip?.id || keptTrip?.id || null, places.map((p) => p.googlePlaceId || p.placeName),
    tips, budget, visibility,
  ]);
  useEffect(() => {
    if (isEdit && !editLoading && startSnapshot.current === null) startSnapshot.current = snapshot();
  }); // eslint-disable-line

  // Closing: edits ask before throwing changes away; a new story with
  // anything in it asks whether to keep it as a draft.
  const close = async () => {
    if (isEdit) {
      const dirty = startSnapshot.current !== null && snapshot() !== startSnapshot.current;
      if (!dirty) {
        navigation.goBack();
        return;
      }
      showAlert('Discard your changes?', 'The story stays as it was.', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => navigation.goBack() },
      ]);
      return;
    }
    if (!hasContent) {
      finished.current = true;
      deleteStoryDraft(draftId); // emptied out: nothing to keep
      navigation.goBack();
      return;
    }
    showAlert('Save this story as a draft?', 'You can finish it later from New story or My Stories.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          finished.current = true;
          deleteStoryDraft(draftId);
          navigation.goBack();
        },
      },
      {
        text: 'Save draft',
        onPress: async () => {
          finished.current = true;
          await saveStoryDraft(draftId, draftForm());
          showAppToast({ text: 'Saved to drafts', icon: 'edit-3' });
          navigation.goBack();
        },
      },
    ]);
  };

  const missing = !title.trim() ? 'a title' : !story.trim() ? 'your experience' : !destination.trim() ? 'where it was' : null;

  // ── Steps: 1 Where, 2 Photos, 3 Your story. Editing opens on the story. ──
  const [step, setStep] = useState(isEdit ? 3 : 1);
  const scrollRef = useRef(null);
  const goTo = (n) => {
    setStep(n);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };
  // A later step needs a destination; going back is always fine.
  const canGoTo = (n) => n <= step || !!destination.trim();

  // ── Drafts: each new story is kept on the phone as you write ──
  const hasContent = !!(photos.length || title.trim() || story.trim() || destination.trim());
  const finished = useRef(false); // shared / closed: stop saving
  const [draftId, setDraftId] = useState(() => route?.params?.draftId || newStoryDraftId());
  const [draftReady, setDraftReady] = useState(isEdit); // opening a draft (if any) is done
  const draftForm = () => ({
    step,
    photos: photos.map((p) => ({
      uri: p.uri, thumbUri: p.thumbUri, width: p.width, height: p.height,
      assetId: p.assetId, fileName: p.fileName, fileSize: p.fileSize, // to spot repeats
    })),
    title, story, destination, where, area, extraDests, trip, places, tips, budget, visibility,
  });
  const restoreDraft = (d) => {
    setPhotos(d.photos || []);
    setTitle(d.title || '');
    setStory(d.story || '');
    setDestination(d.destination || '');
    setWhere(d.where || null);
    setArea(d.area || null);
    setExtraDests(d.extraDests || []);
    setAddingDest(false);
    setTrip(d.trip || null);
    setPlaces(d.places || []);
    setTips(d.tips || '');
    setBudget(d.budget || '');
    setVisibility(d.visibility || 'public');
    setStep(d.step || 1);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };
  // "Continue a draft": keep what you'd written here as its own draft, then
  // carry on with the one you picked.
  const openDraft = async (d) => {
    if (hasContent) await saveStoryDraft(draftId, draftForm());
    setDraftId(d.id);
    restoreDraft(d);
  };
  // Opened on a draft (My Stories), or for a trip you already have a draft
  // about (the "How was your trip?" notification): open that draft.
  const restoredForTrip = useRef(false);
  useEffect(() => {
    if (isEdit) return;
    let cancelled = false;
    (async () => {
      const byId = route?.params?.draftId ? await getStoryDraft(route.params.draftId) : null;
      const byTrip = !byId && route?.params?.tripId ? await findStoryDraftForTrip(route.params.tripId) : null;
      const d = byId || byTrip;
      if (!cancelled && d) {
        if (byTrip) restoredForTrip.current = true;
        setDraftId(d.id);
        restoreDraft(d);
      }
      if (!cancelled) setDraftReady(true);
    })();
    return () => { cancelled = true; };
  }, []); // eslint-disable-line
  // Save as you go (a moment after you stop typing).
  useEffect(() => {
    if (isEdit || !draftReady || finished.current || !hasContent) return undefined;
    const timer = setTimeout(() => {
      if (!finished.current) saveStoryDraft(draftId, draftForm());
    }, 800);
    return () => clearTimeout(timer);
  }); // eslint-disable-line

  // Opened for a trip (e.g. "How was Coorg?" after it ended): pick it and
  // go straight to the photos.
  const openedTripId = route?.params?.tripId || null;
  const pickedOpenedTrip = useRef(false);
  useEffect(() => {
    if (!openedTripId || pickedOpenedTrip.current || isEdit || !draftReady || restoredForTrip.current) return;
    const t = myTrips.find((x) => String(x.id) === String(openedTripId));
    if (!t) return;
    pickedOpenedTrip.current = true;
    pickTrip(t);
    setStep(2);
  }, [myTrips, openedTripId, draftReady]); // eslint-disable-line

  // Trips to choose from in step 1: ones that have started, newest first,
  // then ones without dates. (Not trips that haven't begun yet.)
  const [showAllTrips, setShowAllTrips] = useState(false);
  const pickableTrips = (() => {
    const now = Date.now();
    const started = myTrips
      .filter((t) => t.startDate && new Date(t.startDate).getTime() <= now)
      .sort((a, b) => new Date(b.startDate) - new Date(a.startDate));
    const undated = myTrips.filter((t) => !t.startDate);
    return [...started, ...undated];
  })();
  const shownTrips = showAllTrips ? pickableTrips : pickableTrips.slice(0, 4);

  // Step 1 is one or the other: "My trips" or "Somewhere else" (a search).
  // Starts on your trips when you have some; a city you searched (an edit,
  // a draft, a place page) opens on the search.
  const [whereMode, setWhereMode] = useState('trips');
  useEffect(() => {
    if (where?.kind === 'region') setWhereMode('search');
    else if (where?.kind === 'trip') setWhereMode('trips');
  }, [where?.kind]);
  const noTrips = tripsLoaded && pickableTrips.length === 0;
  const mode = noTrips ? 'search' : whereMode;

  // A search field scrolls to the top when tapped, so its suggestions (shown
  // under it) aren't hidden behind the keyboard.
  const fieldY = useRef({});
  const trackField = (key) => (e) => { fieldY.current[key] = e.nativeEvent.layout.y; };
  // While a search field is focused the page gets extra room at the bottom,
  // so even a short page can scroll the field up to the top.
  const [searching, setSearching] = useState(false);
  const scrollToField = (key) => {
    setSearching(true);
    const y = fieldY.current[key];
    if (y != null) setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - SIZES.spacing_md), animated: true }), 250);
  };
  // The keyboard is up: the Back / Next bar steps aside to leave room for
  // the suggestions. Down again: the extra room goes too.
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      setKeyboardOpen(false);
      setSearching(false);
    });
    return () => { show.remove(); hide.remove(); };
  }, []);
  const tripCover = (t) => {
    const placeId = t.primaryPlaceId || (Array.isArray(t.placeIds) ? t.placeIds[0] : null);
    return placePhotoUrl(placeId) || normalizePhotoUrl(t.coverPhotoUrl);
  };

  // Step 2: the photo shown in the big preview, and its size.
  const [activeKey, setActiveKey] = useState(null);
  // Sized so the preview and the photo row fit on screen together: the
  // biggest 4:5 frame that leaves room for the heading and the row.
  const [viewport, setViewport] = useState({ w: 0, h: 0 }); // the scroll area
  const [photoHeadH, setPhotoHeadH] = useState(0);
  const [photoStripH, setPhotoStripH] = useState(0);
  const FORM_PAD = SIZES.spacing_base;
  const fullW = Math.max(0, viewport.w - FORM_PAD * 2);
  const roomH = viewport.h - photoHeadH - photoStripH - FORM_PAD - SIZES.spacing_xl;
  const carouselH = fullW ? Math.max(220, Math.min(fullW * 1.25, roomH)) : 0;
  const carouselWidth = Math.round(carouselH * 0.8);
  const carouselRef = useRef(null);
  // Reordered (or cover changed): keep the same photo on show.
  const orderKey = photos.map(photoKey).join('|');
  useEffect(() => {
    if (!carouselWidth || !activeKey) return;
    const i = photos.findIndex((p) => photoKey(p) === activeKey);
    if (i >= 0) carouselRef.current?.scrollToOffset({ offset: i * carouselWidth, animated: false });
  }, [orderKey]); // eslint-disable-line

  // "Preview": the feed card as it will look.
  const [previewOpen, setPreviewOpen] = useState(false);
  const [me, setMe] = useState(null);
  useEffect(() => { getStoredUser().then(setMe).catch(() => {}); }, []);
  const previewJournal = {
    id: 'preview',
    title: title.trim() || 'Your title',
    body: story,
    destination: destination || where?.name || '',
    destinations: [destination, ...extraDests.map((e) => e.value)].filter(Boolean),
    startDate: trip?.startDate || original?.startDate || null,
    endDate: trip?.endDate || original?.endDate || null,
    photos: photos.map((p) => ({ url: p.uri })),
    author: { id: me?.id, name: me?.name || 'You', photoUrl: me?.photoUrl || me?.profilePhotoUrl || null },
    likesCount: original?.likesCount || 0,
    commentsCount: original?.commentsCount || 0,
    publishedAt: original?.publishedAt || new Date().toISOString(),
  };
  const [moreOpen, setMoreOpen] = useState(() => false);

  // Editing: save the changes to the story, then back to it.
  const saveEdit = async () => {
    if (missing) {
      setError(`Add ${missing} to save.`);
      shakeError();
      return;
    }
    if (saving || !original) return;
    setSaving(true);
    setError('');
    try {
      const amount = parseFloat(budget.replace(/[^\d.]/g, ''));
      const hasBudget = Number.isFinite(amount) && amount > 0;
      const changes = {
        title: title.trim(),
        body: story.trim(),
        destination: destination.trim(),
        // Always sent, so removing the others clears them.
        destinations: [destination.trim(), ...extraDests.map((e) => e.value)],
        proTips: tips.trim(), // '' clears it
        visibility,
        places: places.map((p) => ({ placeName: p.placeName, category: p.category, googlePlaceId: p.googlePlaceId || null })),
        ...(hasBudget ? { budget: amount, currency: original.currency || trip?.currency || '₹' } : {}),
      };
      if (trip) {
        Object.assign(changes, {
          tripId: trip.id,
          startDate: trip.startDate || undefined,
          endDate: trip.endDate || undefined,
          travelersCount: trip.travelersCount || undefined,
        });
      } else if (!keptTrip && original.tripId) {
        changes.tripId = '00000000-0000-0000-0000-000000000000'; // no longer linked to a trip
      }
      await updateJournal(original.id, changes);

      // Photos: delete the ones taken out, upload the new ones, then put them
      // in order with the cover first.
      const kept = new Set(photos.filter((p) => p.existingId).map((p) => p.existingId));
      for (const p of original.photos || []) {
        if (!kept.has(p.id)) await deleteJournalPhoto(original.id, p.id);
      }
      const ordered = photos; // cover first
      const ids = [];
      for (let i = 0; i < ordered.length; i += 1) {
        const p = ordered[i];
        if (p.existingId) {
          ids.push(p.existingId);
        } else {
          const uploaded = await uploadJournalPhoto(original.id, await prepareForUpload(p), i);
          const id = Array.isArray(uploaded) ? uploaded[0]?.id : uploaded?.id;
          if (id) ids.push(id);
        }
      }
      const before = (original.photos || []).map((p) => p.id).filter((id) => kept.has(id));
      if (ids.length && JSON.stringify(ids) !== JSON.stringify(before)) {
        await reorderJournalPhotos(original.id, ids);
      }
      navigation.goBack();
    } catch (e) {
      setSaving(false);
      showAlert('Couldn\'t save your changes', e?.message || 'Please try again.');
    }
  };

  const share = () => {
    if (isEdit) {
      saveEdit();
      return;
    }
    if (missing) {
      setError(`Add ${missing} to share.`);
      shakeError();
      return;
    }
    if (isStoryUploading()) {
      showAlert('Still posting', 'Your last story is still uploading. Try again once it\'s posted.');
      return;
    }
    const amount = parseFloat(budget.replace(/[^\d.]/g, ''));
    const hasBudget = Number.isFinite(amount) && amount > 0;
    startStoryUpload({
      title: title.trim(),
      body: story.trim(),
      destination: destination.trim(),
      destinations: [destination.trim(), ...extraDests.map((e) => e.value)],
      tripId: trip?.id || null,
      startDate: trip?.startDate || null,
      endDate: trip?.endDate || null,
      travelersCount: trip?.travelersCount || null,
      budget: hasBudget ? amount : null,
      currency: hasBudget ? (trip?.currency || '₹') : null,
      proTips: tips.trim() || null,
      visibility,
      places: places.map((p) => ({ placeName: p.placeName, category: p.category, googlePlaceId: p.googlePlaceId || null })),
    }, photos);
    finished.current = true; // no more draft saves
    deleteStoryDraft(draftId);
    // A story posted: a good moment to ask for a review, once the feed is up.
    askForReviewAfter('story_posted');
    // Back to the feed at once; it shows the upload's progress. Stories are
    // personal: in agency mode, the app switches to the personal side first.
    if (isAgencyMode()) {
      setAgencyMode(false);
      setTimeout(() => navigation.navigate('Main', { screen: 'Community', params: { screen: 'CommunityHome' } }), 60);
      return;
    }
    navigation.navigate('Main', { screen: 'Community', params: { screen: 'CommunityHome' } });
  };

  const STEPS = ['Where', 'Photos', 'Your story'];
  // Step 2's preview: the photo on show follows the photo (not the spot), so
  // it stays put while you reorder.
  const activeKeyResolved = photos.some((p) => photoKey(p) === activeKey)
    ? activeKey
    : (photos[0] ? photoKey(photos[0]) : null);
  const activeIndex = Math.max(0, photos.findIndex((p) => photoKey(p) === activeKeyResolved));
  const showPhoto = (key) => {
    setActiveKey(key);
    const i = photos.findIndex((p) => photoKey(p) === key);
    if (i >= 0) carouselRef.current?.scrollToIndex({ index: i, animated: true });
  };
  const photoItems = photos.map((p) => ({
    key: photoKey(p),
    uri: p.existingId ? cloudinarySized(p.uri, IMAGE_WIDTH.COVER) : (p.thumbUri || null),
  }));

  // Footer button: Next, or Share / Save on the last step.
  const last = step === 3;
  const nextLabel = last ? (isEdit ? 'Save changes' : 'Share story') : step === 2 && !photos.length ? 'Skip for now' : 'Next';
  const nextDisabled = (step === 1 && !destination.trim()) || saving || editLoading;
  const onNext = () => {
    if (last) share();
    else goTo(step + 1);
  };

  return (
    <View style={[styles.light, { paddingTop: insets.top }]}>
      <StatusBar barStyle={statusBar} />
      <View style={styles.topBar}>
        <TouchableOpacity onPress={close} hitSlop={10} accessibilityLabel="Close">
          <Feather name="x" size={24} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topTitle}>{isEdit ? 'Edit story' : 'New story'}</Text>
        {last ? (
          <TouchableOpacity onPress={() => setPreviewOpen(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Preview">
            <Text style={styles.previewText}>Preview</Text>
          </TouchableOpacity>
        ) : <View style={styles.topSpacer} />}
      </View>

      {/* Progress: three steps; tap one to go there. */}
      <View style={styles.steps}>
        {STEPS.map((label, i) => {
          const n = i + 1;
          const on = n === step;
          const done = n < step;
          return (
            <TouchableOpacity
              key={label}
              style={styles.stepItem}
              onPress={() => canGoTo(n) && goTo(n)}
              disabled={!canGoTo(n)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Step ${n} of 3, ${label}`}
            >
              <View style={[styles.stepBar, (on || done) && styles.stepBarOn]} />
              <Text style={[styles.stepLabel, on && styles.stepLabelOn]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          onLayout={(e) => {
            const { width: w, height: h } = e.nativeEvent.layout;
            setViewport((v) => (v.w === w && v.h === h ? v : { w, h }));
          }}
          contentContainerStyle={[styles.form, searching && { paddingBottom: viewport.h }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── Step 1: Where ── */}
          {/* Opening a story to edit: its shape while it loads. */}
          {editLoading && (
            <View style={styles.editLoading} accessible accessibilityLabel="Opening your story">
              <Skeleton width="55%" height={22} />
              <Skeleton width="100%" height={52} radius={SIZES.radius_md} style={styles.editLoadingGap} />
              <Skeleton width="100%" height={52} radius={SIZES.radius_md} style={styles.editLoadingGap} />
              <Skeleton width="100%" height={140} radius={SIZES.radius_md} style={styles.editLoadingGap} />
            </View>
          )}
          {!editLoading && step === 1 && (
            <>
              {!isEdit && (
                <DraftsRow onOpen={openDraft} excludeId={draftId} style={styles.drafts} />
              )}
              <Text style={styles.stepTitle}>Where did you go?</Text>
              <Text style={styles.stepSub}>
                {mode === 'trips'
                  ? 'Pick the trip. We\'ll fill in where you went, the dates and the places you saved.'
                  : 'Search the city or region your story is about.'}
              </Text>

              {/* One or the other: your trips, or a place you search. */}
              {!noTrips && (
                <View style={styles.modeSwitch} accessibilityRole="tablist">
                  {[
                    { key: 'trips', icon: 'briefcase', label: 'My trips' },
                    { key: 'search', icon: 'search', label: 'Somewhere else' },
                  ].map((o) => {
                    const on = mode === o.key;
                    return (
                      <TouchableOpacity
                        key={o.key}
                        style={[styles.modeOption, on && styles.modeOptionOn]}
                        onPress={() => setWhereMode(o.key)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: on }}
                      >
                        <Feather name={o.icon} size={15} color={on ? COLORS.textPrimary : COLORS.textSecondary} />
                        <Text style={[styles.modeText, on && styles.modeTextOn]}>{o.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* My trips */}
              {mode === 'trips' && (
                <View style={styles.tripList}>
                  {!tripsLoaded && pickableTrips.length === 0 && [0, 1, 2].map((i) => (
                    <View key={i} style={styles.tripRow} accessible accessibilityLabel="Loading your trips">
                      <Skeleton width={52} height={52} radius={SIZES.radius_md} />
                      <View style={styles.flex}>
                        <Skeleton width="60%" height={14} />
                        <Skeleton width="40%" height={11} style={styles.skeletonGap} />
                      </View>
                    </View>
                  ))}
                  {shownTrips.map((t) => {
                    const on = trip?.id === t.id;
                    const img = tripCover(t);
                    const dates = formatDateRange(t.startDate, t.endDate);
                    return (
                      <TouchableOpacity
                        key={t.id}
                        style={[styles.tripRow, on && styles.tripRowOn]}
                        onPress={() => pickTrip(t)}
                        activeOpacity={0.85}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`${t.name}${dates ? `, ${dates}` : ''}`}
                      >
                        <View style={styles.tripImg}>
                          {img
                            ? <Image source={{ uri: img }} style={styles.fill} contentFit="cover" />
                            : <Feather name="briefcase" size={18} color={COLORS.primary} />}
                        </View>
                        <View style={styles.flex}>
                          <Text style={styles.tripName} numberOfLines={1}>{t.name}</Text>
                          <Text style={styles.tripMeta} numberOfLines={1}>
                            {[t.primaryDestination, dates].filter(Boolean).join(' · ') || 'No dates yet'}
                          </Text>
                        </View>
                        <View style={[styles.radio, on && styles.radioOn]}>
                          {on && <Feather name="check" size={13} color={COLORS.white} />}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                  {pickableTrips.length > shownTrips.length && (
                    <TouchableOpacity onPress={() => setShowAllTrips(true)} style={styles.showAll} accessibilityRole="button">
                      <Text style={styles.showAllText}>Show all {pickableTrips.length} trips</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* Somewhere else: search a city or region */}
              {mode === 'search' && (!where || where.kind === 'trip') && (
                <View onLayout={trackField('where')}>
                  <PlaceSearchField
                    icon="map-pin"
                    placeholder="Search a city or region"
                    regionsOnly
                    onSelect={pickWhere}
                    onFocus={() => scrollToField('where')}
                  />
                </View>
              )}

              {/* The destinations chosen (a trip's stops, or what you searched). */}
              {!!where && (mode === 'search' ? where.kind === 'region' : where.kind === 'trip') && (
                <>
                  <Text style={styles.label}>Destinations</Text>
                  <Text style={styles.hint}>Went to more than one place? Add up to {MAX_DESTINATIONS} in all</Text>
                  <View style={styles.whereCard}>
                    <View style={styles.whereIcon}>
                      <Feather name="map-pin" size={16} color={COLORS.accentText} />
                    </View>
                    <View style={styles.whereText}>
                      <Text style={styles.whereName} numberOfLines={1}>{where.name}</Text>
                      {!!where.secondary && <Text style={styles.whereSub} numberOfLines={1}>{where.secondary}</Text>}
                    </View>
                    <TouchableOpacity onPress={clearWhere} hitSlop={10} accessibilityLabel="Remove destination">
                      <Feather name="x" size={18} color={COLORS.textSecondary} />
                    </TouchableOpacity>
                  </View>

                  {extraDests.length > 0 && (
                    <View style={[styles.placeChips, styles.destChips]}>
                      {extraDests.map((e) => (
                        <View key={e.value} style={styles.placeChip}>
                          <Feather name="map-pin" size={13} color={COLORS.accentText} />
                          <Text style={styles.placeChipText} numberOfLines={1}>{e.name}</Text>
                          <TouchableOpacity onPress={() => removeDestination(e.value)} hitSlop={8} accessibilityLabel={`Remove ${e.name}`}>
                            <Feather name="x" size={14} color={COLORS.textSecondary} />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                  {extraDests.length < MAX_DESTINATIONS - 1 && (
                    addingDest ? (
                      <View style={styles.addDestField} onLayout={trackField('another')}>
                        <PlaceSearchField
                          icon="map-pin"
                          placeholder="Another city or region"
                          regionsOnly
                          clearOnSelect
                          autoFocus
                          onSelect={addDestination}
                          onFocus={() => scrollToField('another')}
                        />
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={styles.addDest}
                        onPress={() => setAddingDest(true)}
                        hitSlop={{ top: 6, bottom: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel="Add another destination"
                      >
                        <Feather name="plus" size={15} color={COLORS.accentText} />
                        <Text style={styles.addDestText}>Add another destination</Text>
                      </TouchableOpacity>
                    )
                  )}
                </>
              )}
            </>
          )}

          {/* ── Step 2: Photos ── */}
          {!editLoading && step === 2 && (
            <>
              <View onLayout={(e) => setPhotoHeadH(e.nativeEvent.layout.height)}>
                <Text style={styles.stepTitle}>Add your photos</Text>
                <Text style={styles.stepSub}>
                  {photos.length
                    ? 'Swipe to see each photo. The first one is the cover.'
                    : `Up to ${MAX_PHOTOS}. Stories with photos get far more views.`}
                </Text>
              </View>

              {photos.length === 0 ? (
                <TouchableOpacity
                  style={styles.addPhotos}
                  onPress={pickPhotos}
                  disabled={addingPhotos}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={addingPhotos ? 'Adding photos' : `Add photos, up to ${MAX_PHOTOS}`}
                >
                  <View style={styles.addPhotosIcon}>
                    {addingPhotos
                      ? <ActivityIndicator color={COLORS.accentText} />
                      : <Feather name="camera" size={24} color={COLORS.accentText} />}
                  </View>
                  <Text style={styles.addPhotosTitle}>{addingPhotos ? 'Adding photos…' : 'Choose photos'}</Text>
                  <Text style={styles.addPhotosHint}>
                    {addingPhotos ? 'This takes a moment for lots of photos' : 'From your trip'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <>
                  {/* The post as it'll look: full width, 4:5, swipe through. */}
                  <View style={[styles.carousel, { width: carouselWidth, height: carouselH }]}>
                    {carouselWidth > 0 && (
                      <FlatList
                        ref={carouselRef}
                        data={photos}
                        keyExtractor={photoKey}
                        horizontal
                        pagingEnabled
                        showsHorizontalScrollIndicator={false}
                        getItemLayout={(_, i) => ({ length: carouselWidth, offset: carouselWidth * i, index: i })}
                        onMomentumScrollEnd={(e) => {
                          const i = Math.round(e.nativeEvent.contentOffset.x / carouselWidth);
                          if (photos[i]) setActiveKey(photoKey(photos[i]));
                        }}
                        initialNumToRender={1}
                        windowSize={3}
                        renderItem={({ item }) => (
                          <Image
                            source={{ uri: item.existingId ? cloudinarySized(item.uri, IMAGE_WIDTH.PHOTO) : item.uri }}
                            style={{ width: carouselWidth, height: '100%' }}
                            contentFit="cover"
                            transition={150}
                            recyclingKey={photoKey(item)}
                          />
                        )}
                      />
                    )}
                    {/* Top: cover badge (or "Make cover"), and where you are. */}
                    <View style={styles.carouselTop} pointerEvents="box-none">
                      {activeIndex === 0 ? (
                        <View style={styles.carouselPill} pointerEvents="none">
                          <Feather name="star" size={12} color={COLORS.white} />
                          <Text style={styles.carouselPillText}>Cover</Text>
                        </View>
                      ) : (
                        <TouchableOpacity
                          style={[styles.carouselPill, styles.carouselPillButton]}
                          onPress={() => makeCover(activeKeyResolved)}
                          accessibilityRole="button"
                          accessibilityLabel="Make this photo the cover"
                        >
                          <Feather name="star" size={12} color={COLORS.textPrimary} />
                          <Text style={[styles.carouselPillText, styles.carouselPillTextDark]}>Make cover</Text>
                        </TouchableOpacity>
                      )}
                      {photos.length > 1 && (
                        <View style={styles.carouselPill} pointerEvents="none">
                          <Text style={styles.carouselCount}>{activeIndex + 1}/{photos.length}</Text>
                        </View>
                      )}
                    </View>
                    {photos.length > 1 && (
                      <View style={styles.carouselDots} pointerEvents="none">
                        <PagerDots count={photos.length} index={activeIndex} />
                      </View>
                    )}
                  </View>

                  {/* All photos in one row: tap to view, hold and drag to reorder. */}
                  <View onLayout={(e) => setPhotoStripH(e.nativeEvent.layout.height)}>
                  <View style={styles.stripHead}>
                    <Text style={styles.stripTitle}>{photos.length} of {MAX_PHOTOS} photos</Text>
                    <Text style={[styles.stripHint, !!photoNotice && styles.stripNotice]} accessibilityLiveRegion="polite">
                      {photoNotice || 'Hold and drag to reorder'}
                    </Text>
                  </View>
                  <SortablePhotoGrid
                    row
                    tileSize={64}
                    items={photoItems}
                    activeKey={activeKeyResolved}
                    onPressItem={showPhoto}
                    onReorder={reorderPhotos}
                    onRemove={removePhoto}
                    onAdd={photos.length < MAX_PHOTOS ? pickPhotos : undefined}
                    adding={addingPhotos}
                  />
                  </View>
                </>
              )}
            </>
          )}

          {/* ── Step 3: Your story ── */}
          {!editLoading && step === 3 && (
            <>
              <Text style={[styles.label, styles.firstLabel]}>Title</Text>
              <TextInput
                style={styles.box}
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. 4 days chasing waterfalls in Coorg"
                placeholderTextColor={COLORS.textMuted}
                maxLength={120}
                accessibilityLabel="Title"
              />

              <Text style={styles.label}>Your experience</Text>
              <TextInput
                style={[styles.box, styles.storyInput]}
                value={story}
                onChangeText={setStory}
                placeholder="What was it like? The moments you loved, what surprised you, where you ate, anything you'd do differently…"
                placeholderTextColor={COLORS.textMuted}
                multiline
                textAlignVertical="top"
                accessibilityLabel="Your experience"
              />

              {/* Places you went */}
              <Text style={styles.label}>Places you went <Text style={styles.optional}>(optional)</Text></Text>
              <Text style={styles.hint}>
                {searchArea ? `Cafés, stays and sights in ${searchArea.name}` : 'Cafés, stays and sights'}
              </Text>
              {places.length > 0 && (
                <View style={styles.placeChips}>
                  {places.map((p) => {
                    const key = p.googlePlaceId || p.placeName;
                    return (
                      <View key={key} style={styles.placeChip}>
                        <Feather name={PLACE_ICONS[p.category] || 'map-pin'} size={13} color={COLORS.accentText} />
                        <Text style={styles.placeChipText} numberOfLines={1}>{p.placeName}</Text>
                        <TouchableOpacity onPress={() => removePlace(key)} hitSlop={8} accessibilityLabel={`Remove ${p.placeName}`}>
                          <Feather name="x" size={14} color={COLORS.textSecondary} />
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}
              {places.length < MAX_PLACES && (
                <View onLayout={trackField('places')}>
                <PlaceSearchField
                  // New area -> fresh field (clears any half-typed search).
                  key={searchArea ? `${searchArea.lat},${searchArea.lng},${searchArea.radius}` : 'anywhere'}
                  icon="plus"
                  placeholder={searchArea && !extraDests.length ? `Search places in ${searchArea.name}` : 'Add a café, stay or sight'}
                  near={searchArea}
                  clearOnSelect
                  onSelect={(r) => addPlaces([{ placeName: r.name, googlePlaceId: r.placeId, category: journalCategoryFor(r.types) }])}
                  onFocus={() => scrollToField('places')}
                />
                </View>
              )}

              {/* More details: tucked away, optional. */}
              <TouchableOpacity
                style={styles.moreRow}
                onPress={() => setMoreOpen((o) => !o)}
                accessibilityRole="button"
                accessibilityState={{ expanded: moreOpen }}
              >
                <View style={styles.flex}>
                  <Text style={styles.moreTitle}>More details</Text>
                  <Text style={styles.moreSub}>
                    {[tips.trim() && 'Pro tip', budget && 'Budget'].filter(Boolean).join(' · ') || 'A pro tip and your budget, if you like'}
                  </Text>
                </View>
                <Feather name={moreOpen ? 'chevron-up' : 'chevron-down'} size={20} color={COLORS.textSecondary} />
              </TouchableOpacity>
              {moreOpen && (
                <>
                  <Text style={styles.label}>Pro tip</Text>
                  <TextInput
                    style={[styles.box, styles.tipsInput]}
                    value={tips}
                    onChangeText={setTips}
                    placeholder="Something you'd tell a friend going there"
                    placeholderTextColor={COLORS.textMuted}
                    multiline
                    textAlignVertical="top"
                    accessibilityLabel="Pro tip"
                  />
                  <Text style={styles.label}>Total budget</Text>
                  <View style={styles.inputRow}>
                    <Text style={styles.currency}>{trip?.currency || '₹'}</Text>
                    <TextInput
                      style={styles.rowInput}
                      value={budget}
                      onChangeText={(t) => setBudget(formatAmountInput(t, trip?.currency || '₹', true))}
                      placeholder="0"
                      placeholderTextColor={COLORS.textMuted}
                      keyboardType="decimal-pad"
                      accessibilityLabel="Total budget"
                    />
                  </View>
                </>
              )}

              {/* Who can see it */}
              <Text style={styles.label}>Who can see it</Text>
              <View style={styles.audience}>
                {[
                  { key: 'public', icon: 'globe', label: 'Everyone' },
                  { key: 'private', icon: 'lock', label: 'Only me' },
                ].map((o) => {
                  const on = visibility === o.key;
                  return (
                    <TouchableOpacity
                      key={o.key}
                      style={[styles.audienceOption, on && styles.audienceOptionOn]}
                      onPress={() => setVisibility(o.key)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <Feather name={o.icon} size={16} color={on ? COLORS.accentDeep : COLORS.textSecondary} />
                      <Text style={[styles.audienceLabel, on && styles.audienceLabelOn]}>{o.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {!!error && <Reanimated.Text style={[styles.error, errorShake]}>{error}</Reanimated.Text>}
            </>
          )}
        </ScrollView>

        {/* Footer: Back + Next / Share (out of the way while typing). */}
        {!keyboardOpen && (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, SIZES.spacing_md) }]}>
          {step > 1 && (
            <TouchableOpacity style={styles.backButton} onPress={() => goTo(step - 1)} accessibilityRole="button">
              <Feather name="arrow-left" size={18} color={COLORS.textPrimary} />
              <Text style={styles.backText}>Back</Text>
            </TouchableOpacity>
          )}
          <WhyDisabled
            reason={step === 1 && !destination.trim() && !saving && !editLoading ? 'Add where it was first' : null}
            label={nextLabel}
            style={styles.nextWrap}
          >
            <TouchableOpacity
              style={[styles.nextButton, (nextDisabled || (last && !!missing)) && styles.nextButtonOff]}
              onPress={onNext}
              disabled={nextDisabled}
              activeOpacity={0.9}
              accessibilityRole="button"
              accessibilityState={{ disabled: nextDisabled }}
            >
              {saving
                ? <ActivityIndicator color={COLORS.white} />
                : <Text style={styles.nextText}>{nextLabel}</Text>}
            </TouchableOpacity>
          </WhyDisabled>
        </View>
        )}
      </KeyboardAvoidingView>

      {/* Preview: the feed card as it'll look. */}
      <Modal visible={previewOpen} transparent animationType="fade" onRequestClose={() => setPreviewOpen(false)}>
        <Pressable style={styles.previewBackdrop} onPress={() => setPreviewOpen(false)} accessibilityLabel="Close preview">
          <Text style={styles.previewTitle}>How it'll look in Community</Text>
          <Pressable style={styles.previewCard} onPress={() => {}}>
            <JournalCard journal={previewJournal} onPress={() => {}} onToggleLike={() => {}} />
          </Pressable>
          <Text style={styles.previewClose}>Tap anywhere to close</Text>
        </Pressable>
      </Modal>

      {/* Saving an edited story: the animated logo over the form. */}
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  flex: { flex: 1 },
  light: { flex: 1, backgroundColor: COLORS.surface },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SIZES.spacing_base,
    height: 52,
  },
  topTitle: { fontSize: SIZES.lg, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  topSpacer: { width: 52 },
  previewText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText, includeFontPadding: false },

  form: { padding: SIZES.spacing_base, paddingBottom: SIZES.spacing_xl },
  // Written out (RN 0.88: spreading absoluteFillObject does nothing).
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },

  // Step progress
  steps: {
    flexDirection: 'row', gap: SIZES.spacing_sm, paddingHorizontal: SIZES.spacing_base,
    paddingTop: 4, paddingBottom: SIZES.spacing_sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.border,
  },
  stepItem: { flex: 1 },
  stepBar: { height: 4, borderRadius: 2, backgroundColor: isDark ? '#1F2B36' : '#ECEFF2' },
  stepBarOn: { backgroundColor: COLORS.accent },
  stepLabel: { marginTop: 6, fontSize: SIZES.xs, fontFamily: 'Poppins_500Medium', color: COLORS.textMuted, includeFontPadding: false },
  stepLabelOn: { color: COLORS.textPrimary, fontFamily: 'Poppins_600SemiBold', includeFontPadding: false },
  stepTitle: { marginTop: SIZES.spacing_sm, fontSize: 22, lineHeight: 30, fontFamily: 'Poppins_700Bold', color: COLORS.textPrimary, includeFontPadding: false },
  stepSub: {
    marginTop: 4, marginBottom: SIZES.spacing_base, fontSize: SIZES.md, lineHeight: 20,
    fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  firstLabel: { marginTop: SIZES.spacing_sm },

  drafts: { marginTop: SIZES.spacing_sm, marginBottom: SIZES.spacing_sm },

  // Step 1: "My trips" / "Somewhere else"
  modeSwitch: {
    flexDirection: 'row', padding: 4, marginBottom: SIZES.spacing_base,
    borderRadius: SIZES.radius_full, backgroundColor: isDark ? '#1F2B36' : '#EEF1F4',
  },
  modeOption: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    height: 40, borderRadius: SIZES.radius_full,
  },
  modeOptionOn: {
    backgroundColor: COLORS.surface,
    shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 3, elevation: 2,
  },
  modeText: { fontSize: SIZES.md, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },
  modeTextOn: { fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  skeletonGap: { marginTop: 6 },

  // Step 1: trips
  tripList: { gap: SIZES.spacing_sm },
  tripRow: {
    flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md, padding: SIZES.spacing_sm,
    borderRadius: SIZES.radius_lg, borderWidth: 1.5, borderColor: COLORS.border,
  },
  tripRowOn: { borderColor: COLORS.accent, backgroundColor: isDark ? '#3A2119' : '#FEF9F7' },
  tripImg: {
    width: 52, height: 52, borderRadius: SIZES.radius_md, overflow: 'hidden',
    justifyContent: 'center', alignItems: 'center', backgroundColor: isDark ? '#1F2B36' : '#ECF1F5',
  },
  tripName: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  tripMeta: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  radio: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: COLORS.border,
    justifyContent: 'center', alignItems: 'center', marginRight: 4,
  },
  radioOn: { borderColor: COLORS.accent, backgroundColor: COLORS.accent },
  showAll: { alignSelf: 'flex-start', paddingVertical: 6 },
  showAllText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText, includeFontPadding: false },

  // Step 2: photos
  // Width and height set to fit the screen (see carouselH).
  carousel: {
    alignSelf: 'center', borderRadius: SIZES.radius_xl, overflow: 'hidden',
    backgroundColor: '#1E2A35',
  },
  carouselTop: {
    position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', padding: SIZES.spacing_md,
  },
  carouselPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 11,
    borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.45)',
  },
  carouselPillButton: { backgroundColor: isDark ? 'rgba(23, 33, 42, 0.9)' : 'rgba(255,255,255,0.94)' },
  carouselPillText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  carouselPillTextDark: { color: COLORS.textPrimary },
  carouselCount: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'], color: COLORS.white },
  carouselDots: { position: 'absolute', left: 0, right: 0, bottom: SIZES.spacing_md, alignItems: 'center' },
  stripHead: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline',
    marginTop: SIZES.spacing_base, marginBottom: SIZES.spacing_sm,
  },
  stripNotice: { fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText, includeFontPadding: false },
  stripTitle: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },

  // Step 3: more details
  moreRow: {
    flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_sm, marginTop: SIZES.spacing_lg,
    paddingVertical: SIZES.spacing_md, paddingHorizontal: SIZES.spacing_base,
    borderRadius: SIZES.radius_md, backgroundColor: isDark ? '#1F2B36' : '#F5F7F9',
  },
  moreTitle: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  moreSub: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },

  // Footer
  footer: {
    flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base, paddingTop: SIZES.spacing_md,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.border, backgroundColor: COLORS.surface,
  },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 52, paddingHorizontal: SIZES.spacing_sm },
  backText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  // Next's wrapper (says why it's grey) takes the row's room; the button fills it.
  nextWrap: { flex: 1, height: 52 },
  editLoading: { paddingTop: SIZES.spacing_base },
  editLoadingGap: { marginTop: SIZES.spacing_base },
  nextButton: {
    flex: 1, height: 52, borderRadius: SIZES.radius_full,
    justifyContent: 'center', alignItems: 'center', backgroundColor: COLORS.accentDeep,
  },
  nextButtonOff: { opacity: 0.45 },
  nextText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },

  // Preview
  previewBackdrop: {
    flex: 1, justifyContent: 'center', paddingHorizontal: SIZES.spacing_lg, backgroundColor: 'rgba(10,16,22,0.82)',
  },
  previewTitle: {
    marginBottom: SIZES.spacing_md, textAlign: 'center', fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold', color: COLORS.white,
    includeFontPadding: false,
  },
  previewCard: { width: '100%' },
  previewClose: {
    marginTop: SIZES.spacing_md, textAlign: 'center', fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular', color: 'rgba(255,255,255,0.7)',
    includeFontPadding: false,
  },
  addPhotos: {
    alignItems: 'center', justifyContent: 'center', height: 260, borderRadius: SIZES.radius_xl,
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: isDark ? '#6A3424' : '#F6C1B1', backgroundColor: isDark ? '#3A2119' : '#FEF6F4',
  },
  addPhotosIcon: {
    width: 48, height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center',
    backgroundColor: isDark ? '#4A2A1F' : '#FBE4DD', marginBottom: SIZES.spacing_sm,
  },
  addPhotosTitle: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  addPhotosHint: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  destChips: { marginTop: SIZES.spacing_sm, marginBottom: 0 },
  addDest: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6,
    marginTop: SIZES.spacing_sm, paddingVertical: 4,
  },
  addDestText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText, includeFontPadding: false },
  addDestField: { marginTop: SIZES.spacing_sm },
  stripHint: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  storyInput: { minHeight: 170, lineHeight: 21 },

  label: {
    marginTop: SIZES.spacing_lg, marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  optional: { fontFamily: 'Poppins_400Regular', color: COLORS.textMuted, includeFontPadding: false },
  hint: {
    marginTop: -4,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  whereCard: {
    flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md, minHeight: 56,
    paddingHorizontal: SIZES.spacing_md, borderRadius: SIZES.radius_md,
    borderWidth: 1, borderColor: isDark ? '#4A2A1F' : '#F9D3C8', backgroundColor: isDark ? '#3A2119' : '#FEF9F7',
  },
  whereIcon: {
    width: 34, height: 34, borderRadius: 17, justifyContent: 'center', alignItems: 'center', backgroundColor: isDark ? '#4A2A1F' : '#FBE4DD',
  },
  whereText: { flex: 1, minWidth: 0 },
  whereName: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  whereSub: { fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  placeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.spacing_sm, marginBottom: SIZES.spacing_sm },
  placeChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%',
    paddingLeft: SIZES.spacing_md, paddingRight: SIZES.spacing_sm, paddingVertical: 7,
    borderRadius: SIZES.radius_full, backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  placeChipText: { flexShrink: 1, fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
  inputRow: {
    flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_sm, height: 48,
    paddingHorizontal: SIZES.spacing_base, borderRadius: SIZES.radius_md, borderWidth: 1, borderColor: COLORS.border,
  },
  rowInput: { flex: 1, fontSize: SIZES.base, fontFamily: 'Poppins_400Regular', color: COLORS.textPrimary, includeFontPadding: false },
  currency: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textSecondary, includeFontPadding: false },
  box: {
    borderRadius: SIZES.radius_md, borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: SIZES.spacing_base, paddingVertical: SIZES.spacing_md,
    fontSize: SIZES.md, fontFamily: 'Poppins_400Regular', color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  tipsInput: { minHeight: 80 },
  audience: { flexDirection: 'row', gap: SIZES.spacing_sm },
  audienceOption: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SIZES.spacing_sm,
    height: 46, borderRadius: SIZES.radius_full, borderWidth: 1.5, borderColor: COLORS.border,
  },
  audienceOptionOn: { borderColor: COLORS.accent, backgroundColor: isDark ? '#3A2119' : '#FEF9F7' },
  audienceLabel: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  audienceLabelOn: { color: COLORS.accentText },
  error: { marginTop: SIZES.spacing_base, fontSize: SIZES.sm, fontFamily: 'Poppins_500Medium', color: '#D33F2F', includeFontPadding: false },
}));
