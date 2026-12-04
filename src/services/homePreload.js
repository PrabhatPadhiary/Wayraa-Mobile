import { Image } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getMyTrips } from './tripsService';
import { getFavourites } from './favouritesService';
import { getJournalFeed } from './journalsService';
import { auth } from '../config';
import { getLocationPermission, getCurrentLocation, getNearbyPlaces, reverseGeocode } from './locationService';
import { pickActiveTrips } from '../utils/tripDates';
import { cloudinarySized, IMAGE_WIDTH } from '../utils/cloudinary';
import { onClearAllCaches } from './cache';
import { prefetchPhotos } from './placePhotoStore';
import { withoutGoogleContent } from './savedCopy';
import { getDestinationActivities, savedDestinationActivities, restoreDestinationActivities } from './offersService';

/**
 * Home page preload: started while the logo screen is up, so the Explore page
 * opens with its rows already filled instead of showing skeletons. Photos at
 * the top are cached too; Google's further down load when you get there.
 *
 *  - preloadPublic()     journals feed, plus nearby places when location is
 *                        already allowed (never prompts on the logo screen)
 *  - preloadSignedIn()   your trips and favourites
 *  - waitForHomePreload(ms)  resolves when everything started has finished,
 *                        or after `ms`, whichever comes first
 *
 * The Explore screen reads each result once (peekPreloaded on first render,
 * takePreloaded when its loader runs); later refreshes fetch as usual.
 *
 * Saved copy ("snapshot"): every result but nearby is also saved on the phone. When the
 * app starts again (e.g. Android closed it in the background),
 * restoreHomeSnapshot() puts the saved copy in place at once, so Home opens
 * filled straight away; the fresh results replace it as they arrive. Your
 * trips and favourites are only restored for the same signed-in account.
 *
 * Things to do (Viator tours) come slowly, so they're asked for here too, as
 * soon as the nearby location and your trips are known: around you, and at
 * your next trips' main stops. They don't hold the logo up. The last ones
 * found are saved in the snapshot too, so the row is filled at once next time.
 */

const SNAPSHOT_KEY = 'wayraa_home_snapshot_v1';
const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // older than this: start fresh
// Not 'nearby': Google's terms don't allow saving its places.
const PUBLIC_KEYS = ['journals'];
const PRIVATE_KEYS = ['trips', 'favourites', 'tours'];
const savedPart = (key, value) => (value && (key === 'trips' || key === 'favourites')
  ? JSON.parse(JSON.stringify(value), withoutGoogleContent)
  : value);
const MAX_SAVED_TOURS = 4;
let snapshotOwner = null; // signed-in account the private results belong to
let saveTimer = null;
let runId = 0; // bumped on log out: answers for the last account are dropped

const tasks = {};   // key -> promise of the value
const results = {}; // key -> { value } once settled successfully
const latest = {};  // key -> { value } fetched this run (kept for the saved copy)
const tourSources = new Map(); // "name|lat|lng" -> source, asked for this run

// Log out: drop this run's results and the saved copy, so the next account
// never opens Home with the last person's trips or favourites.
onClearAllCaches(() => {
  runId += 1;
  clearTimeout(saveTimer);
  snapshotOwner = null;
  [tasks, results, latest].forEach((map) => Object.keys(map).forEach((key) => { delete map[key]; }));
  tourSources.clear();
  AsyncStorage.removeItem(SNAPSHOT_KEY).catch(() => {});
});

function run(key, load, imagesFor) {
  if (tasks[key]) return tasks[key];
  const id = runId;
  tasks[key] = (async () => {
    const value = await load();
    if (id !== runId) return undefined; // logged out meanwhile
    results[key] = { value };
    latest[key] = { value };
    scheduleSnapshotSave();
    // Warm the image cache; errors (a missing photo) don't matter here.
    const urls = (imagesFor?.(value) || []).filter(Boolean);
    if (urls.length) await prefetchPhotos(urls);
    return value;
  })().catch(() => {
    delete results[key];
    return undefined;
  });
  return tasks[key];
}

// Through getJournalFeed, which keeps the whole feed for Community to show
// at once; Home's row uses the newest six. Waits (briefly) for the saved
// sign-in to come back first: loaded as a guest, every story would say
// "not liked" until the next refresh.
const AUTH_WAIT_MS = 2500;
async function loadJournals() {
  await Promise.race([
    auth.authStateReady?.() ?? Promise.resolve(),
    new Promise((resolve) => setTimeout(resolve, AUTH_WAIT_MS)),
  ]).catch(() => {});
  return (await getJournalFeed()).slice(0, 6);
}

async function loadNearby() {
  // Only when already allowed: the permission prompt belongs on the home page.
  const perm = await getLocationPermission();
  if (!perm.granted) throw new Error('Location not allowed yet');
  const loc = await getCurrentLocation();
  if (!loc.granted) throw new Error('No location');
  const [places, label] = await Promise.all([
    getNearbyPlaces(loc.lat, loc.lng),
    reverseGeocode(loc.lat, loc.lng),
  ]);
  return { loc, places, label };
}

// ── Things to do ─────────────────────────────────────────────────────────

const hasCoords = (p) => Number.isFinite(Number(p?.latitude)) && Number.isFinite(Number(p?.longitude));

/**
 * Start loading tours for these areas ({ name, lat, lng }, as Home asks for
 * them, so it finds them in the cache), without waiting. Found ones are kept
 * for the saved copy, and their first photos cached.
 */
function prefetchTours(sources) {
  const id = runId;
  sources.forEach((source) => {
    const k = `${(source.name || '').toLowerCase()}|${source.lat}|${source.lng}`;
    if (tourSources.has(k)) return;
    tourSources.set(k, source);
    getDestinationActivities(source).then((r) => {
      if (id !== runId || !r?.items?.length) return;
      const saved = [...tourSources.values()]
        .map((src) => ({ source: src, ...(savedDestinationActivities(src) || {}) }))
        .filter((t) => t.value?.items?.length)
        .slice(-MAX_SAVED_TOURS);
      latest.tours = { value: saved };
      scheduleSnapshotSave();
      const urls = r.items.slice(0, 3).map((o) => o.imageUrl).filter(Boolean);
      if (urls.length) Image.prefetch(urls, 'memory-disk').catch(() => {});
    });
  });
}

// Your next trips' main stops (Home shows tours for an upcoming or ongoing trip).
function tourSourcesForTrips(trips) {
  return pickActiveTrips(trips || []).slice(0, 2).map((trip) => {
    const stop = hasCoords(trip.primaryStop) ? trip.primaryStop : (trip.stops || []).find(hasCoords);
    if (!stop) return null;
    return { name: stop.name || trip.primaryDestination || '', lat: stop.latitude, lng: stop.longitude };
  }).filter(Boolean);
}

/**
 * @param {string[]} [staticImages]  fixed images on the home page (popular
 *                                   destinations, categories) to cache too
 */
export function preloadPublic(staticImages = []) {
  if (staticImages.length) Image.prefetch(staticImages, 'memory-disk').catch(() => {});
  run('journals', loadJournals, (list) => list.map((j) => cloudinarySized(j.photos?.[0]?.url, IMAGE_WIDTH.COVER)));
  // Not their photos: the row is down the page, and each photo is a paid
  // Google request. They load when you scroll to it.
  run('nearby', loadNearby);
  tasks.nearby?.then((n) => {
    if (n?.loc) prefetchTours([{ name: n.label || '', lat: n.loc.lat, lng: n.loc.lng }]);
  });
}

/**
 * @param {string|null} [profilePhoto]
 * @param {string} [userId]  the signed-in account (owner of the saved copy)
 */
export function preloadSignedIn(profilePhoto, userId) {
  snapshotOwner = userId || null;
  // The exact photo Home shows, in memory before the logo goes (the splash
  // waits for it).
  if (profilePhoto) tasks.profilePhoto = Image.prefetch(profilePhoto, 'memory-disk').catch(() => {});
  // Not the photos of trips and favourites: they're far down Home, and load
  // when you get there (each is a paid Google request).
  run('trips', getMyTrips);
  run('favourites', getFavourites);
  tasks.trips?.then((trips) => prefetchTours(tourSourcesForTrips(trips)));
}

export function waitForHomePreload(maxMs) {
  return Promise.race([
    Promise.all(Object.values(tasks)),
    new Promise((resolve) => setTimeout(resolve, maxMs)),
  ]);
}

/** A finished result, without using it up; undefined if not ready. */
export function peekPreloaded(key) {
  return results[key]?.value;
}

/**
 * Use a preloaded result once: its promise if one was started (resolves to
 * undefined if it failed), else null. Later calls return null, so refreshes
 * fetch fresh data.
 */
export function takePreloaded(key) {
  const task = tasks[key];
  if (!task) return null;
  delete tasks[key];
  delete results[key];
  return task;
}

// ── Saved copy on the phone ──────────────────────────────────────────────

function scheduleSnapshotSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const prev = JSON.parse((await AsyncStorage.getItem(SNAPSHOT_KEY)) || 'null');
      // Keep what's already saved for keys not reloaded this time, but never
      // carry one account's trips into another's copy.
      const sameOwner = prev?.owner === snapshotOwner;
      const data = {};
      [...PUBLIC_KEYS, ...PRIVATE_KEYS].forEach((key) => {
        if (latest[key]) data[key] = savedPart(key, latest[key].value);
        else if (prev?.data?.[key] !== undefined && (PUBLIC_KEYS.includes(key) || sameOwner)) data[key] = savedPart(key, prev.data[key]);
      });
      if (!snapshotOwner) PRIVATE_KEYS.forEach((key) => { delete data[key]; });
      await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ savedAt: Date.now(), owner: snapshotOwner, data }));
    } catch {
      // A failed save only means a slower next start.
    }
  }, 600);
}

/**
 * Put the saved copy in place for results that haven't arrived yet.
 * Returns true when it covers everything Home shows first (the feed, plus
 * your trips and favourites when signed in), so the logo can go quickly.
 *
 * @param {string|null} userId  signed-in account, or null for a guest
 */
export async function restoreHomeSnapshot(userId) {
  try {
    const snap = JSON.parse((await AsyncStorage.getItem(SNAPSHOT_KEY)) || 'null');
    if (!snap?.data || Date.now() - (snap.savedAt || 0) > SNAPSHOT_MAX_AGE_MS) return false;
    const keys = userId && snap.owner === userId ? [...PUBLIC_KEYS, ...PRIVATE_KEYS] : PUBLIC_KEYS;
    keys.forEach((key) => {
      if (!results[key] && snap.data[key] !== undefined) results[key] = { value: savedPart(key, snap.data[key]) };
    });
    // Last time's things to do: in the cache (as old as they are, so Home
    // still fetches fresh ones and swaps them in).
    if (keys.includes('tours') && Array.isArray(snap.data.tours)) {
      snap.data.tours.forEach((t) => restoreDestinationActivities(t.source, t.value, t.at || 0));
    }
    // Saved by another account (or a guest): its hearts aren't yours.
    if (snap.owner !== userId && Array.isArray(results.journals?.value) && results.journals.value === snap.data.journals) {
      results.journals = { value: results.journals.value.map((j) => ({ ...j, isLiked: false })) };
    }
    const needed = userId ? ['journals', ...PRIVATE_KEYS] : ['journals'];
    return needed.every((key) => results[key]);
  } catch {
    return false;
  }
}
