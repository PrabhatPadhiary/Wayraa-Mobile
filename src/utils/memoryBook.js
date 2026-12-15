import { cloudinarySized, IMAGE_WIDTH } from './cloudinary';

/**
 * Memories: each finished trip is a book. Its sides, in reading order:
 *
 *   cover     the front cover (closed book)
 *   title     inside the front cover: the opening spread's left page (the
 *             trip's name, where you went, what you did, who came)
 *   collage   the opening spread's right page (photos, the year)
 *   day       one per planned day: that day's stops, and story photos
 *   photos    trips with no plan but a story: its photos, two a page
 *   crew      who came, the big vote, what it cost (trips with company)
 *   route     the stops in order (2+ cities, or 2+ planned stops)
 *   theend    the last page
 *   blank     filler, so the pages come out even
 *   endpaper  inside the back cover
 *   back      the back cover
 *
 * Side 2i is the front of leaf i and 2i+1 its back, so the list is always
 * even. The count comes only from the trip list and your stories, so it
 * doesn't change while a page's details (its stops, the polls) load.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
// Long trips: the first days only.
const MAX_DAY_PAGES = 12;
const MAX_PHOTO_PAGES = 3;

/** A date (ISO string or Date) as its UTC-midnight timestamp, or null. */
export function utcDayOf(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** "Day 3" for a planned day, counted from the trip's first day. */
export function dayNumber(trip, day) {
  const start = utcDayOf(trip?.startDate);
  if (start == null || day == null) return null;
  const n = Math.round((day - start) / DAY_MS) + 1;
  return n > 0 ? n : null;
}

/** Stops with a position, in route order. */
export function mappedStops(trip) {
  return (Array.isArray(trip?.stops) ? trip.stops : [])
    .filter((s) => s && s.latitude != null && s.longitude != null);
}

/**
 * Your own stories, by the trip they're about: { id, title, body, photos }.
 * A trip with more than one story keeps the one with the most photos.
 */
export function storiesByTrip(journals) {
  const map = new Map();
  (Array.isArray(journals) ? journals : []).forEach((j) => {
    if (!j?.tripId) return;
    const photos = [...(j.photos || [])]
      .sort((a, b) => (a?.order ?? 0) - (b?.order ?? 0))
      .map((p) => cloudinarySized(p?.url, IMAGE_WIDTH.COVER))
      .filter(Boolean);
    const key = String(j.tripId);
    const had = map.get(key);
    if (!had || photos.length > had.photos.length) {
      map.set(key, { id: j.id, title: j.title || '', body: j.body || '', photos });
    }
  });
  return map;
}

/** A short line from the story, or ''. */
export function storyLine(story, tripName) {
  if (!story) return '';
  const title = (story.title || '').trim();
  if (title && title.toLowerCase() !== (tripName || '').trim().toLowerCase()) return title;
  const body = (story.body || '').replace(/\s+/g, ' ').trim();
  const first = (body.match(/^.*?[.!?](?=\s|$)/) || [body])[0];
  return first.length > 80 ? `${first.slice(0, 77).trimEnd()}…` : first;
}

/**
 * One trip's book: its sides in order (see above).
 *
 * @param {object} trip
 * @param {number} tint     which colour the book is (its place on the shelf)
 * @param {object|null} story  from storiesByTrip
 */
export function buildTripBook(trip, tint, story) {
  const photos = story?.photos || [];
  // The cover takes the first photo; the rest go two to a page.
  const rest = photos.slice(1);
  const base = { trip, tint, story };
  const content = [];
  const plannedDays = Math.min(MAX_DAY_PAGES, trip.summary?.plannedDays || 0);
  if (plannedDays > 0) {
    for (let i = 0; i < plannedDays; i += 1) content.push({ type: 'day', slot: i, photos: rest.slice(i * 2, i * 2 + 2) });
  } else {
    const n = Math.min(MAX_PHOTO_PAGES, Math.ceil(rest.length / 2));
    for (let i = 0; i < n; i += 1) content.push({ type: 'photos', slot: i, photos: rest.slice(i * 2, i * 2 + 2) });
  }
  if ((trip.memberCount || trip.members?.length || 0) > 1) content.push({ type: 'crew' });
  if (mappedStops(trip).length >= 2 || (trip.summary?.itineraryItems || 0) >= 2) content.push({ type: 'route' });
  content.push({ type: 'theend' });
  // cover + title + collage + content + endpaper + back: even when the
  // content is odd.
  if (content.length % 2 === 0) content.push({ type: 'blank' });

  const sides = [
    { type: 'cover', photo: photos[0] || null },
    { type: 'title' },
    { type: 'collage', photos: photos.slice(0, 3) },
    ...content,
    { type: 'endpaper' },
    { type: 'back' },
  ];
  // Page numbers count the pages between the covers.
  let n = 0;
  return sides.map((s, i) => {
    const inside = i > 2 && i < sides.length - 2 && s.type !== 'blank';
    if (inside) n += 1;
    return { ...base, ...s, key: `${trip.id}:${i}`, side: i, number: inside ? n : null };
  });
}

/** How many pages a book has between its covers. */
export function bookPageCount(sides) {
  return sides.filter((s) => s.number != null).length;
}

/** What a page is called ("Day 3", "The crew"). */
export function pageLabel(page, dayN) {
  switch (page?.type) {
    case 'day': return dayN ? `Day ${dayN}` : `Day ${page.slot + 1}`;
    case 'photos': return 'Photos';
    case 'crew': return 'The crew';
    case 'route': return 'The route';
    case 'theend': return 'The end';
    default: return '';
  }
}
