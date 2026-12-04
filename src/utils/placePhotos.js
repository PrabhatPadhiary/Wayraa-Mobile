import { API_URL } from '../config';
import { isPlacePhoto } from '../services/placePhotoStore';

/**
 * The one size place photos are asked for, small thumbnails included. Google
 * charges for each size of the same photo: one size means it's paid for once
 * and reused on every page.
 */
const PLACE_PHOTO_WIDTH = 800;

/**
 * Direct image URL for a place's main photo, built from its (stable) Google
 * place id. The backend looks up the photo itself, so no details request is
 * needed first. Returns null without a place id.
 * Backend: GET /api/Destinations/place-photo?placeId=&maxWidth=
 */
export function placePhotoUrl(placeId) {
  if (!placeId) return null;
  return `${API_URL}/Destinations/place-photo?placeId=${encodeURIComponent(placeId)}&maxWidth=${PLACE_PHOTO_WIDTH}`;
}

/**
 * Our backend photo-proxy URL for a Google photo_reference. For a place's main
 * photo give its id too: all links to that photo then share one download (see
 * services/placePhotoStore).
 */
export function proxyPhotoUrl(reference, placeId) {
  const url = `${API_URL}/Destinations/photo?reference=${encodeURIComponent(reference)}&maxWidth=${PLACE_PHOTO_WIDTH}`;
  return placeId ? `${url}&placeId=${encodeURIComponent(placeId)}` : url;
}

/**
 * The main photo of a place from the places API ({ placeId, photos: [{ url }] }),
 * or null. The link is rebuilt on the current API_URL.
 */
export function mainPhotoUrl(place, placeId = place?.placeId) {
  const refMatch = place?.photos?.[0]?.url?.match(/photo_reference=([^&]+)/);
  return refMatch ? proxyPhotoUrl(decodeURIComponent(refMatch[1]), placeId) : null;
}

/** A picture's link for saving: none for Google's photos (found again by place id). */
export function storablePhotoUrl(url) {
  return url && !isPlacePhoto(url) ? url : null;
}

/**
 * Normalise a stored photo URL for display. Stored proxy URLs can point at an
 * old host or a small size, so the photo reference is pulled out and the URL
 * is rebuilt against the current API_URL at the one size we use. Other
 * absolute URLs are used as-is. Returns null when there is nothing usable.
 */
export function normalizePhotoUrl(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const refMatch = raw.match(/[?&]reference=([^&]+)/);
  if (refMatch) {
    const idMatch = raw.match(/[?&]placeId=([^&]+)/);
    return proxyPhotoUrl(decodeURIComponent(refMatch[1]), idMatch && decodeURIComponent(idMatch[1]));
  }
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return proxyPhotoUrl(raw);
}
