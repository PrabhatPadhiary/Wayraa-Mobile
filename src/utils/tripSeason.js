/**
 * A trip idea's best time, as written ("Nov – Feb", "Mar – Jun, Oct – Dec"),
 * read into months, so a list can show the trips that are good right now.
 * Kept the same as the website's src/app/utils/trip-season.ts.
 */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const monthIndex = (word) => MONTHS.indexOf(String(word).trim().slice(0, 3).toLowerCase());

/** The months (0 = January) a best time covers; empty when it can't be read. */
export function bestMonths(bestTime) {
  const months = new Set();
  if (!bestTime) return months;
  for (const part of bestTime.split(',')) {
    const [from, to] = part.split(/[–—-]/).map(monthIndex);
    if (from < 0) continue;
    if (to === undefined || to < 0) { months.add(from); continue; }
    // Wraps past December: "Oct – Mar".
    for (let m = from; ; m = (m + 1) % 12) {
      months.add(m);
      if (m === to) break;
    }
  }
  return months;
}

export const goodInMonth = (bestTime, month = new Date().getMonth()) => bestMonths(bestTime).has(month);

/** The ones good this month first, otherwise in the order given. */
export function goodThisMonthFirst(trips, month = new Date().getMonth()) {
  const list = trips || [];
  return [
    ...list.filter((t) => goodInMonth(t.bestTime, month)),
    ...list.filter((t) => !goodInMonth(t.bestTime, month)),
  ];
}

/** How long, in the buckets the lists filter by. */
export const LENGTH_LABELS = { short: '2–3 days', mid: '4–5 days', long: '6+ days' };
export function lengthOf(days) {
  if (!days) return null;
  return days <= 3 ? 'short' : days <= 5 ? 'mid' : 'long';
}

/**
 * The trip ideas that go to a destination: one of their stops is the place
 * itself, or carries its name ("Goa" in "North Goa").
 */
export function ideasFor(trips, { placeId, name }) {
  const word = (name || '').split(',')[0].trim().toLowerCase();
  // The trip's own name says the place too: "Kerala in 6 days", "Andaman in 5 days".
  const first = word.split(/\s+/)[0];
  const named = first.length > 3 && !['new', 'north', 'south', 'east', 'west', 'old', 'port'].includes(first);
  return (trips || []).filter((t) =>
    (placeId && (t.stopPlaceIds || []).includes(placeId))
    || (named && String(t.name || '').toLowerCase().split(/[\s,:]+/).includes(first))
    || (word.length > 2 && (t.stops || []).some((s) => {
      const stop = String(s).toLowerCase();
      return stop === word || stop.split(/[\s,]+/).includes(word) || word.split(/[\s,]+/).includes(stop);
    })));
}

/** A trip idea's rough cost per person: { min: 12000, max: 22000 } → "₹12k – 22k". */
export function costText(cost) {
  if (!cost?.min) return null;
  const k = (n) => (n >= 100000 ? `${(n / 100000).toFixed(n % 100000 ? 1 : 0)}L` : `${Math.round(n / 1000)}k`);
  return cost.max > cost.min ? `₹${k(cost.min)} – ${k(cost.max)}` : `₹${k(cost.min)}`;
}
