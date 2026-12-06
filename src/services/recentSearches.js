import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStoredUser } from './authService';

/**
 * Places you searched for and opened (Explore and "Where to?"), newest first.
 *
 * Kept per account on this phone: logging out hides yours, logging back in
 * brings them back, and someone else signing in sees only their own. A
 * guest's list is the shared one, which log out clears (cache.js).
 * Not kept on the server: a new phone or a reinstall starts empty.
 *
 * Entry: { name, placeId, secondary } (very old entries are just a name).
 */
const GUEST_KEY = 'wayraa_recent_searches';
const MAX_KEPT = 8;

async function keyFor() {
  const user = await getStoredUser().catch(() => null);
  return user?.id ? `${GUEST_KEY}_${user.id}` : GUEST_KEY;
}

export async function getRecentSearches() {
  try {
    const key = await keyFor();
    const raw = await AsyncStorage.getItem(key);
    if (raw) return JSON.parse(raw) || [];
    if (key !== GUEST_KEY) {
      // Before lists were kept per account, or searched as a guest just
      // before signing in: the shared list becomes this account's.
      const shared = await AsyncStorage.getItem(GUEST_KEY);
      if (shared) {
        await AsyncStorage.setItem(key, shared);
        await AsyncStorage.removeItem(GUEST_KEY);
        return JSON.parse(shared) || [];
      }
    }
  } catch {
    // Nothing readable: start empty.
  }
  return [];
}

export async function setRecentSearches(list) {
  try {
    await AsyncStorage.setItem(await keyFor(), JSON.stringify(list.slice(0, MAX_KEPT)));
  } catch {
    // Not saved: they're only a shortcut.
  }
}

/** Puts a place you opened at the top (once). Returns the new list. */
export async function addRecentSearch(place) {
  const entry = { name: place.name, placeId: place.placeId, secondary: place.secondary || '' };
  const list = await getRecentSearches();
  const next = [entry, ...list.filter((s) => s?.placeId !== entry.placeId)].slice(0, MAX_KEPT);
  await setRecentSearches(next);
  return next;
}

export async function clearRecentSearches() {
  try {
    await AsyncStorage.removeItem(await keyFor());
  } catch {
    // Already gone.
  }
}
