import { isoToDay, placeToItineraryCategory } from './itinerary';

/**
 * Stays: saved places of the "stay" kind (hotels from Google, or made by hand:
 * an Airbnb, a friend's flat). With nights booked (checkIn → checkOut, whole
 * days) they show in the itinerary: "Check in" / "Check out" entries (made by
 * the server) and "Tonight" on each night in between.
 */

export function isStay(place) {
  return placeToItineraryCategory(place?.category) === 'stay';
}

/** { from, to } whole-day numbers (to = the day you leave), or null without nights. */
export function stayNights(place) {
  const from = isoToDay(place?.checkIn);
  const to = isoToDay(place?.checkOut);
  return from != null && to != null && to > from ? { from, to } : null;
}

export function nightCount(place) {
  const n = stayNights(place);
  return n ? n.to - n.from : 0;
}

/** Every stay on the trip, each with its stop: { ...place, destId, destName }. */
export function tripStays(sortedDests) {
  return (sortedDests || []).flatMap((d) => (d.places || [])
    .filter(isStay)
    .map((p) => ({ ...p, destId: d.id, destName: d.name })));
}

/** The stay you sleep at on the night of `day` (checked in, not yet out). */
export function stayForNight(stays, day) {
  return stays.find((s) => {
    const n = stayNights(s);
    return n && n.from <= day && day < n.to;
  }) || null;
}
