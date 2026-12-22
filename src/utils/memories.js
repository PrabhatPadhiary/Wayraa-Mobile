import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { getMyJournals } from '../services/journalsService';
import { placeName } from '../components/TripBoardingPass';
import { cloudinaryFill } from '../components/MemoryReplay';
import { normalizePhotoUrl, placePhotoUrl } from './placePhotos';
import { dayCount } from './tripDates';

/**
 * Memories (finished trips), shared by My Trips' Memories section
 * (MemoryShelf) and the Memories page: your stories' photos by trip, a trip
 * as a memory (its photo, collage and story), what its replay needs, and
 * the totals.
 *
 * Photos: your story's photos, else the trip's cover. Never Google stop
 * photos (each is a paid request).
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The replay's collage shows this many photos at most (the rest as "+N").
const MAX_COLLAGE = 6;
const COLLAGE_PX = 500;
// A memory's main photo, cropped for the big cards.
const PHOTO_W = 800;
const PHOTO_H = Math.round(PHOTO_W * (446 / 358));

const dateOf = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** "8–15 Dec 2025", or ''. */
export function tripDates(trip) {
  const s = dateOf(trip.startDate);
  if (!s) return '';
  const e = dateOf(trip.endDate);
  const one = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  if (!e || e.getTime() === s.getTime()) return `${one(s)} ${s.getUTCFullYear()}`;
  const range = s.getUTCMonth() === e.getUTCMonth() ? `${s.getUTCDate()}–${one(e)}` : `${one(s)} – ${one(e)}`;
  return `${range} ${e.getUTCFullYear()}`;
}

/** The year a trip started, or null. */
export function tripYear(trip) {
  return dateOf(trip.startDate)?.getUTCFullYear() ?? null;
}

/**
 * A trip's cover: straight from the destination's place id (the backend
 * keeps it fresh), else its first saved place, else the stored cover.
 */
export function tripCover(trip) {
  const coverPlaceId = trip.primaryPlaceId || (Array.isArray(trip.placeIds) ? trip.placeIds[0] : null);
  return placePhotoUrl(coverPlaceId) || normalizePhotoUrl(trip.coverPhotoUrl);
}

/**
 * Your stories by trip: { photos: [{ url, caption }], story: { id, title } }.
 * Photos in upload order; a trip with several stories gets all their photos
 * (the fullest story's first) and is "about" the fullest one.
 */
function photosByTrip(journals) {
  const map = new Map();
  [...(Array.isArray(journals) ? journals : [])]
    .sort((a, b) => (b?.photos?.length || 0) - (a?.photos?.length || 0))
    .forEach((j) => {
      if (!j?.tripId) return;
      const key = String(j.tripId);
      const had = map.get(key);
      const list = had?.photos || [];
      [...(j.photos || [])]
        .sort((a, b) => (a?.order ?? 0) - (b?.order ?? 0))
        .forEach((p) => {
          if (p?.url && !list.some((x) => x.url === p.url)) list.push({ url: p.url, caption: (p.caption || '').trim() });
        });
      map.set(key, { photos: list, story: had?.story || { id: j.id, title: j.title || '' } });
    });
  return map;
}

/** At most `max` of `list`, spread evenly from first to last. */
function spread(list, max) {
  if (list.length <= max) return list;
  return Array.from({ length: max }, (_, i) => list[Math.round((i * (list.length - 1)) / (max - 1))]);
}

// Your stories' photos, once per app session (refreshed on focus).
let storiesCache = null;

/**
 * Your stories by trip (see photosByTrip). Loaded again each time the screen
 * comes back into view, so a story just written shows at once.
 */
export function useTripStories() {
  const [stories, setStories] = useState(() => storiesCache || new Map());
  useFocusEffect(useCallback(() => {
    let live = true;
    getMyJournals()
      .then((list) => {
        storiesCache = photosByTrip(list);
        if (live) setStories(storiesCache);
      })
      .catch(() => {});
    return () => { live = false; };
  }, []));
  return stories;
}

/**
 * A finished trip as a memory: { entry, trip, photo, collage, count, story }.
 * `photo`: its first story photo, else its cover.
 */
export function memoryOf(entry, stories, coverFor = tripCover) {
  const { trip } = entry;
  const mine = stories.get(String(trip.id));
  const photos = mine?.photos || [];
  return {
    entry,
    trip,
    photo: photos[0] ? cloudinaryFill(photos[0].url, PHOTO_W, PHOTO_H) : coverFor(trip),
    collage: spread(photos, MAX_COLLAGE).map((p) => cloudinaryFill(p.url, COLLAGE_PX, COLLAGE_PX)),
    count: photos.length,
    story: photos.length ? mine?.story || null : null,
  };
}

/** What MemoryReplay needs for a memory. */
export function replayOf(memory) {
  const { trip } = memory;
  return {
    trip,
    collage: memory.collage,
    photoCount: memory.count,
    cover: memory.photo || null,
    story: memory.story,
    empty: !memory.collage.length,
    place: placeName(trip) || trip.name,
    dates: tripDates(trip),
  };
}

/** Totals over finished trips: trips, distinct places, days away. */
export function memoryStats(trips) {
  const places = new Set();
  let days = 0;
  trips.forEach((trip) => {
    const stops = Array.isArray(trip.stops) ? trip.stops.map((st) => st?.name) : [];
    (stops.length ? stops : [placeName(trip)]).forEach((n) => {
      const key = (n || '').split(',')[0].trim().toLowerCase();
      if (key) places.add(key);
    });
    days += dayCount(trip.startDate, trip.endDate) || 0;
  });
  return [
    { key: 'trips', value: trips.length, label: trips.length === 1 ? 'trip' : 'trips' },
    { key: 'places', value: places.size, label: places.size === 1 ? 'place' : 'places' },
    { key: 'days', value: days, label: days === 1 ? 'day away' : 'days away' },
  ];
}

/** "5 trips, 10 places, 28 days away" (only the totals above zero). */
export function memoryLine(trips) {
  return memoryStats(trips).filter((st) => st.value > 0).map((st) => `${st.value} ${st.label}`).join(', ');
}
