import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStoredUser } from './authService';
import { placePhotoUrl, normalizePhotoUrl } from '../utils/placePhotos';

/**
 * Stories you started writing but haven't shared, kept on the phone as you
 * go (each new story is its own draft), so closing the composer or the app
 * doesn't lose them. They show as "Continue a draft" on New story and in My
 * Stories.
 *
 * Per account: up to MAX_DRAFTS, newest first (a new one past the limit
 * replaces the oldest). Each expires 30 days after it was last changed, and
 * is removed once its story is shared.
 *
 * Photos are kept as the picker's local files; any the phone has since
 * cleared just don't come back.
 *
 * Draft: { id, ownerId, savedAt, step, photos, title, story, destination,
 *          where, area, extraDests, trip, places, tips, budget, visibility }
 */
const KEY = 'wayraa_story_drafts_v2';
const OLD_KEY = 'wayraa_story_draft_v1'; // the single draft kept before
const MAX_DRAFTS = 5;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const newStoryDraftId = () => `s-${Date.now()}-${Math.round(Math.random() * 1e6)}`;

// One read-modify-write at a time, so an autosave still writing can't bring
// back a draft that was just deleted.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

const listeners = new Set();
/** Called after any change (save / delete). Returns an unsubscribe. */
export function subscribeStoryDrafts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const changed = () => listeners.forEach((l) => { try { l(); } catch { /* ignore */ } });

async function me() {
  const user = await getStoredUser().catch(() => null);
  return user?.id ? String(user.id) : null;
}

async function readAll() {
  try {
    let all = JSON.parse((await AsyncStorage.getItem(KEY)) || '[]');
    if (!Array.isArray(all)) all = [];
    // The one draft from before: becomes the first of the list.
    const old = await AsyncStorage.getItem(OLD_KEY);
    if (old) {
      try {
        const d = JSON.parse(old);
        if (d?.ownerId) all.push({ ...d, id: newStoryDraftId() });
      } catch { /* drop it */ }
      await AsyncStorage.removeItem(OLD_KEY);
      await AsyncStorage.setItem(KEY, JSON.stringify(all));
    }
    const now = Date.now();
    return all.filter((d) => d?.id && now - (d.savedAt || 0) <= MAX_AGE_MS);
  } catch {
    return [];
  }
}

async function writeAll(all) {
  await AsyncStorage.setItem(KEY, JSON.stringify(all));
  changed();
}

/** Your drafts, newest first. */
export async function listStoryDrafts() {
  const owner = await me();
  if (!owner) return [];
  return (await readAll())
    .filter((d) => d.ownerId === owner)
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** One of your drafts, or null. */
export async function getStoryDraft(id) {
  return (await listStoryDrafts()).find((d) => d.id === id) || null;
}

/** Your newest draft about this trip, or null. */
export async function findStoryDraftForTrip(tripId) {
  if (!tripId) return null;
  return (await listStoryDrafts()).find((d) => String(d.trip?.id) === String(tripId)) || null;
}

/** Save (or update) a draft by id. */
export function saveStoryDraft(id, form) {
  return serial(async () => {
    const ownerId = await me();
    if (!ownerId || !id) return;
    const all = (await readAll()).filter((d) => d.id !== id);
    all.push({ ...form, id, ownerId, savedAt: Date.now() });
    // Keep this account's newest MAX_DRAFTS (others' drafts stay as they are).
    const mine = all.filter((d) => d.ownerId === ownerId).sort((a, b) => b.savedAt - a.savedAt);
    const drop = new Set(mine.slice(MAX_DRAFTS).map((d) => d.id));
    await writeAll(all.filter((d) => !drop.has(d.id)));
  }).catch(() => {});
}

/** Put a deleted draft back as it was (Undo). */
export function restoreStoryDraft(draft) {
  return serial(async () => {
    if (!draft?.id) return;
    const all = (await readAll()).filter((d) => d.id !== draft.id);
    all.push(draft);
    await writeAll(all);
  }).catch(() => {});
}

/** Delete a draft; returns it (for Undo), or null. */
export function deleteStoryDraft(id) {
  return serial(async () => {
    const all = await readAll();
    const gone = all.find((d) => d.id === id) || null;
    if (gone) await writeAll(all.filter((d) => d.id !== id));
    return gone;
  }).catch(() => null);
}

/**
 * What a draft card shows: { title, coverUri, place, savedAt, done, total }
 * (done of total: where, photos, title and your experience filled in). The cover is
 * its first photo; with none yet, a photo of where it's about (the city you
 * searched, else the trip's cover). `place` (for a colour fallback) when
 * there's no picture at all.
 */
export function draftSummary(d) {
  const first = d?.photos?.[0];
  const trip = d?.trip;
  const tripPlaceId = trip?.primaryPlaceId || (Array.isArray(trip?.placeIds) ? trip.placeIds[0] : null);
  const coverUri = first?.thumbUri || first?.uri
    || placePhotoUrl(d?.where?.placeId, 300)
    || placePhotoUrl(tripPlaceId, 300)
    || normalizePhotoUrl(trip?.coverPhotoUrl, 300)
    || null;
  // How far along it is: where, photos, title, your experience.
  const parts = [!!d?.destination, !!d?.photos?.length, !!d?.title?.trim(), !!d?.story?.trim()];
  return {
    title: d?.title?.trim() || d?.where?.name || 'Untitled story',
    coverUri,
    place: d?.destination || d?.where?.name || '',
    savedAt: d?.savedAt,
    done: parts.filter(Boolean).length,
    total: parts.length,
  };
}
