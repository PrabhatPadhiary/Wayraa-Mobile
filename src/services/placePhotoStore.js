import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';

/**
 * Google's place photos, held in memory while the app is open and nowhere
 * else: their terms don't allow saving them (phone storage included).
 *
 * Each load is also a paid request, so a place's photo is downloaded once and
 * every page shows that copy. expo-image's own memory cache can't do this:
 * Android keeps one copy per size shown, so without its disk copy the same
 * photo would be downloaded again for a card and for a full-width picture.
 *
 * Links carry the place id (utils/placePhotos), so all links to a place's
 * main photo share one copy, whichever list or page they came from.
 */

const MAX_PHOTOS = 120; // about 100 KB each; the longest unused go first
const TIMEOUT_MS = 20000;

const photos = new Map(); // key -> data URI, least recently used first
const loading = new Map(); // key -> promise of the data URI

/** True for our backend's links to Google photos. */
export function isPlacePhoto(uri) {
  return typeof uri === 'string' && /\/Destinations\/(place-)?photo\?/i.test(uri);
}

function keyFor(uri) {
  const placeId = uri.match(/[?&]placeId=([^&]+)/);
  return placeId ? `place:${placeId[1]}` : uri;
}

// ── Who took each photo (shown with it: Google's terms, see PhotoCredit) ──

const MAX_CREDITS = 500;
const credits = new Map(); // key -> { name, url }, oldest first
const creditListeners = new Set();

/** Remember who took a photo. Nothing happens without a name. */
export function rememberPhotoCredit(uri, name, url) {
  if (!name || !isPlacePhoto(uri)) return;
  const key = keyFor(uri);
  const known = credits.get(key);
  if (known && known.name === name && known.url === (url || null)) return;
  credits.set(key, { name, url: url || null });
  if (credits.size > MAX_CREDITS) credits.delete(credits.keys().next().value);
  creditListeners.forEach((listener) => listener());
}

/** Who took a photo: { name, url }, or null if not known (yet). */
export function photoCredit(uri) {
  return (isPlacePhoto(uri) && credits.get(keyFor(uri))) || null;
}

export function subscribePhotoCredits(listener) {
  creditListeners.add(listener);
  return () => creditListeners.delete(listener);
}

function creditFromHeaders(xhr, uri) {
  try {
    const name = xhr.getResponseHeader('X-Photo-Credit');
    const url = xhr.getResponseHeader('X-Photo-Credit-Url');
    if (name) rememberPhotoCredit(uri, decodeURIComponent(name), url && decodeURIComponent(url));
  } catch {
    // Unreadable: the photo still shows.
  }
}

/** The photo if it's already here (a data URI), else null. */
export function peekPlacePhoto(uri) {
  if (!isPlacePhoto(uri)) return null;
  const key = keyFor(uri);
  const photo = photos.get(key);
  if (!photo) return null;
  photos.delete(key);
  photos.set(key, photo);
  return photo;
}

// XMLHttpRequest rather than fetch: React Native reads its blobs natively.
function download(uri) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const fail = () => reject(new Error("Couldn't load the photo"));
    xhr.open('GET', uri);
    xhr.responseType = 'blob';
    xhr.timeout = TIMEOUT_MS;
    xhr.onerror = fail;
    xhr.ontimeout = fail;
    xhr.onload = () => {
      const blob = xhr.response;
      if (xhr.status !== 200 || !blob?.size) {
        blob?.close?.();
        fail();
        return;
      }
      creditFromHeaders(xhr, uri);
      const reader = new FileReader();
      reader.onerror = () => { blob.close?.(); fail(); };
      reader.onload = () => { blob.close?.(); resolve(reader.result); };
      reader.readAsDataURL(blob);
    };
    xhr.send();
  });
}

/** The photo as a data URI, downloaded unless it's already here or on its way. */
export function loadPlacePhoto(uri) {
  const ready = peekPlacePhoto(uri);
  if (ready) return Promise.resolve(ready);
  const key = keyFor(uri);
  if (loading.has(key)) return loading.get(key);
  const task = download(uri)
    .then((photo) => {
      photos.set(key, photo);
      if (photos.size > MAX_PHOTOS) photos.delete(photos.keys().next().value);
      return photo;
    })
    .finally(() => loading.delete(key));
  loading.set(key, task);
  return task;
}

/** Load pictures ahead of showing them: Google's into memory, others as usual. */
export function prefetchPhotos(uris) {
  const google = uris.filter(isPlacePhoto);
  const others = uris.filter((u) => !isPlacePhoto(u));
  return Promise.all([
    ...google.map((u) => loadPlacePhoto(u).catch(() => {})),
    others.length ? Image.prefetch(others, 'memory-disk').catch(() => {}) : null,
  ]);
}

// Earlier versions saved Google's photos on the phone. Clears saved pictures
// once; the app's other pictures are simply fetched again.
const CLEARED_KEY = 'wayraa_google_photos_cleared_v1';
export async function clearSavedPlacePhotos() {
  try {
    if (await AsyncStorage.getItem(CLEARED_KEY)) return;
    if (await Image.clearDiskCache()) await AsyncStorage.setItem(CLEARED_KEY, '1');
  } catch {
    // Tried again on the next start.
  }
}
