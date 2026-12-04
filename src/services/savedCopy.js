/**
 * What may be saved on the phone of your trips and favourites. Google's terms
 * don't allow saving a place's rating, address or photo link, and its
 * coordinates for 30 days at most.
 */

const GOOGLE_FIELDS = new Set(['vicinity', 'rating', 'userRatingsTotal']);
const COORDINATES = new Set(['latitude', 'longitude']);
const PHOTO_LINK = /^\S*\/(Destinations|place)\/photo\?\S*$/i; // links by place id are fine: ids may be kept

// The server's coordinates can already be about 25 days old.
const COORDINATES_MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;

/** For JSON.stringify / JSON.parse: leaves out what may not be saved. */
export function withoutGoogleContent(key, value) {
  if (GOOGLE_FIELDS.has(key)) return undefined;
  if (typeof value === 'string' && PHOTO_LINK.test(value)) return null;
  return value;
}

/** Reads a saved copy: { at, value, ... }. Old coordinates are left out too. */
export function parseSavedCopy(raw) {
  const saved = JSON.parse(raw, withoutGoogleContent);
  if (!saved || Date.now() - (saved.at || 0) < COORDINATES_MAX_AGE_MS) return saved;
  return JSON.parse(raw, (key, value) => (
    COORDINATES.has(key) ? null : withoutGoogleContent(key, value)));
}
