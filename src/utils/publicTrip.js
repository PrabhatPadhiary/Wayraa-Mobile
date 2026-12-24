/**
 * A trip's plan as its public page shows it (PublicTripScreen, TripIdeaView):
 * the days with their plans, times and stays' nights.
 */

export const DAY = 86400000;
export const CATEGORY = {
  stay: { label: 'Stay', color: '#2B3F51', colorDark: '#C9D6E2' },
  food: { label: 'Food', color: '#C8352B', colorDark: '#E8695F' },
  activity: { label: 'Activity', color: '#3E8E63', colorDark: '#5DB585' },
  transport: { label: 'Travel', color: '#5E7A93', colorDark: '#9DB2C5' },
  custom: { label: 'Plan', color: '#7F8D99', colorDark: '#8594A1' },
};
export const SLOT_RANK = { morning: 0, afternoon: 1, evening: 2, anytime: 3 };

export const ymd = (iso) => String(iso || '').slice(0, 10);
export const dayLabel = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export function clock(t) {
  const [h, m] = String(t).split(':').map(Number);
  if (!Number.isFinite(h)) return t;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
export function slotOf(item) {
  const s = (item.slot || '').toLowerCase();
  if (SLOT_RANK[s] != null) return s;
  if (item.startTime) {
    const h = Number(item.startTime.split(':')[0]);
    return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
  }
  return 'anytime';
}
export function timeLabel(item) {
  if (item.startTime) return clock(item.startTime);
  const s = slotOf(item);
  return s === 'anytime' ? 'Any time' : s[0].toUpperCase() + s.slice(1);
}

/** Ready-made trips: a stay as nights of the trip ("Nights 2–3"), not dates. */
export function nightsLabel(stay, startDate) {
  if (!stay.checkIn || !startDate) return null;
  const night = (iso) => Math.round((Date.parse(ymd(iso)) - Date.parse(ymd(startDate))) / DAY) + 1;
  const first = night(stay.checkIn);
  const last = stay.checkOut ? night(stay.checkOut) - 1 : first;
  return last > first ? `Nights ${first}–${last}` : `Night ${first}`;
}

/** Every day of the trip with its plans (as the website's /t/<id> page). */
export function buildDays(trip) {
  const byDate = new Map();
  (trip.itinerary || []).forEach((i) => {
    const d = ymd(i.scheduledDate);
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(i);
  });
  let dates = [...byDate.keys()];
  if (trip.startDate && trip.endDate) {
    dates = [];
    const end = Date.parse(ymd(trip.endDate));
    for (let at = Date.parse(ymd(trip.startDate)); at <= end && dates.length < 120; at += DAY) {
      dates.push(new Date(at).toISOString().slice(0, 10));
    }
    byDate.forEach((_, d) => { if (!dates.includes(d)) dates.push(d); });
  }
  dates.sort();
  const stops = trip.destinations || [];
  return dates.map((date, i) => {
    const items = (byDate.get(date) || []).slice().sort((a, b) =>
      (a.stayRole === 'checkout' ? -1 : SLOT_RANK[slotOf(a)]) - (b.stayRole === 'checkout' ? -1 : SLOT_RANK[slotOf(b)])
      || (a.startTime || '99').localeCompare(b.startTime || '99'));
    const dated = stops.find((s) => s.startDate && s.endDate && ymd(s.startDate) <= date && date <= ymd(s.endDate));
    const id = items.find((x) => !x.stayRole)?.destinationId || items[0]?.destinationId;
    const stop = dated || stops.find((s) => s.id === id) || (stops.length === 1 ? stops[0] : null);
    return { n: i + 1, date, items, stop };
  });
}
