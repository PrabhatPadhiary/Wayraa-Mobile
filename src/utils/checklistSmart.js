/**
 * The checklist's helpers for adding things quickly: guessing the category
 * from what you type, suggestions for the trip's place and month, spotting
 * something already on the list, and due dates / reminders that know the
 * trip's dates.
 */
import { isoToDay, dayToIso, todayDay } from '../components/DateRangeCalendar';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Words that say an item's category. Checked in this order, so "train
// tickets" is Bookings and "ID card" Documents.
const CATEGORY_WORDS = [
  ['bookings', ['book ', 'booking', 'ticket', 'flight', 'train', 'bus ', 'hotel', 'stay', 'hostel', 'airbnb', 'oyo', 'reserv', 'cab', 'taxi', 'tour', 'check-in', 'check in', 'pnr', 'seat']],
  ['documents', ['passport', 'visa', 'id card', 'aadhaar', 'aadhar', 'adhaar', 'licen', 'pan card', 'insurance', 'document', 'photocop', 'xerox', 'voter', 'permit', 'itinerary print']],
  ['money', ['cash', 'currency', 'forex', 'atm', 'money', 'wallet', 'upi', 'card', 'rupee', 'dollar', 'euro', 'budget', 'coins']],
  ['safety', ['first-aid', 'first aid', 'medicine', 'meds', 'tablet', 'mask', 'n95', 'sanitiz', 'vaccin', 'emergency', 'whistle', 'mosquito', 'repellent', 'bandage', 'ors', 'pills']],
  ['packing', ['charger', 'cable', 'power bank', 'adapter', 'clothes', 'jacket', 'layer', 'thermal', 'shoe', 'sock', 'toothbrush', 'toothpaste', 'bag', 'umbrella', 'raincoat', 'sunglass', 'sunscreen', 'cap', 'hat', 'towel', 'shampoo', 'soap', 'bottle', 'headphone', 'earphone', 'camera', 'book', 'snack', 'pillow', 'blanket', 'lock', 'torch', 'glasses', 'lens', 'razor', 'comb', 'shirt', 'jeans', 'sweater', 'gloves', 'scarf', 'slipper', 'sandal']],
];

/** The category its words point to, or null. */
export function guessChecklistCategory(text) {
  const t = ` ${(text || '').toLowerCase()} `;
  for (const [key, words] of CATEGORY_WORDS) {
    if (words.some((w) => t.includes(w))) return key;
  }
  return null;
}

const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Something already on the list that looks like what you're typing
 * ("Phone charger" vs "Phone charger + cable"), or null.
 */
export function findSimilarItem(text, items) {
  const t = norm(text);
  if (t.length < 4) return null;
  return items.find((i) => {
    const n = norm(i.title);
    return n && (n === t || (n.includes(t) && t.length >= 5) || (t.includes(n) && n.length >= 5));
  }) || null;
}

/**
 * Completions for what you're typing: from your other trips first ("from
 * your Kyoto trip"), then the suggestions. Up to `max`, none already on the
 * list, none exactly what's typed.
 */
export function completionsFor(text, { history = [], suggestions = [], items = [], max = 2 }) {
  const t = norm(text);
  if (t.length < 2) return [];
  const taken = new Set(items.map((i) => norm(i.title)));
  const out = [];
  const seen = new Set();
  const consider = (title, extra) => {
    const n = norm(title);
    if (!n || n === t || taken.has(n) || seen.has(n)) return;
    if (!(n.startsWith(t) || n.includes(` ${t}`))) return;
    seen.add(n);
    out.push({ title, ...extra });
  };
  history.forEach((h) => consider(h.title, { category: h.category, from: h.tripName }));
  suggestions.forEach((s) => consider(s.title, { category: s.category }));
  return out.slice(0, max);
}

// Smoggy in winter: masks worth suggesting.
const SMOG_CITIES = ['delhi', 'noida', 'gurgaon', 'gurugram', 'ghaziabad', 'faridabad', 'lucknow', 'kanpur', 'agra', 'patna', 'chandigarh', 'amritsar', 'lahore'];

/**
 * Starters for this trip: for its place and month first, then the usual ones.
 * Returns { title: "Suggested for Delhi in December", items: [{ title, category }] }.
 */
export function tripSuggestions({ place, startDate, items = [] }) {
  const start = startDate ? new Date(startDate) : null;
  const month = start ? start.getUTCMonth() : null;
  const city = (place || '').toLowerCase();
  const seasonal = [];
  if (month != null) {
    if ([11, 0, 1].includes(month)) seasonal.push(['Warm layers', 'packing'], ['Thermals', 'packing'], ['Lip balm', 'packing']);
    else if ([2, 3, 4, 5].includes(month)) seasonal.push(['Sunscreen', 'packing'], ['Sunglasses', 'packing'], ['Water bottle', 'packing']);
    else if ([6, 7, 8].includes(month)) seasonal.push(['Umbrella', 'packing'], ['Raincoat', 'packing'], ['Mosquito repellent', 'safety']);
    else seasonal.push(['Light jacket', 'packing']);
    if ([10, 11, 0].includes(month) && SMOG_CITIES.some((c) => city.includes(c))) seasonal.push(['N95 masks', 'safety']);
  }
  const usual = [
    ['ID card', 'documents'], ['Train tickets', 'bookings'], ['Book stays', 'bookings'], ['Power bank', 'packing'],
    ['Phone charger', 'packing'], ['Travel insurance', 'documents'], ['Local cash', 'money'], ['First-aid kit', 'safety'],
  ];
  const taken = new Set(items.map((i) => norm(i.title)));
  const list = [...seasonal, ...usual]
    .map(([title, category]) => ({ title, category }))
    .filter((s) => !taken.has(norm(s.title)))
    .slice(0, 7);
  const placeName = (place || '').split(',')[0].trim();
  let title = 'Suggested for this trip';
  if (placeName && month != null) title = `Suggested for ${placeName} in ${MONTHS[month]}`;
  else if (placeName) title = `Suggested for ${placeName}`;
  return { title, items: list };
}

/** "12 Dec" / "Tue 12 Dec" for a day number. */
export function shortDay(day, withWeekday = false) {
  const d = new Date(dayToIso(day));
  const base = `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
  return withWeekday ? `${WEEKDAYS[d.getUTCDay()]} ${base}` : base;
}

/**
 * The trip's days, for due dates: { today, start, end, days } (start/end
 * null without dates; days = number of trip days).
 */
export function tripDays(startDate, endDate) {
  const today = todayDay();
  const start = isoToDay(startDate);
  const end = isoToDay(endDate) ?? start;
  return { today, start, end, days: start != null && end != null ? end - start + 1 : 0 };
}

/** What a due day is, in the trip's terms: "Day before you leave", "Day 2", "Tue 12 Dec". */
export function dueLabel(day, startDate, endDate) {
  if (day == null) return 'No date';
  const { today, start, end } = tripDays(startDate, endDate);
  if (start != null && day === start - 1 && start - 1 >= today) return 'Day before you leave';
  if (start != null && end != null && day >= start && day <= end) return `Day ${day - start + 1}`;
  if (day === today) return 'Today';
  if (day === today + 1) return 'Tomorrow';
  return shortDay(day, true);
}

/**
 * The evening before a due day, 7 pm on this phone, as an ISO instant (what
 * the server sends the reminder at), or null when that's already passed.
 */
export function eveningBefore(day) {
  if (day == null) return null;
  const d = new Date(dayToIso(day - 1));
  const local = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 19, 0, 0);
  return local.getTime() > Date.now() ? local.toISOString() : null;
}

/** Everyone who can tick things off (owners and editors): { userId, name, photoUrl }. */
export function editorsOf(members) {
  return (members || [])
    .filter((m) => m.userId && ['owner', 'member'].includes((m.role || 'member').toLowerCase()))
    .map((m) => ({ userId: m.userId, name: m.name, photoUrl: m.photoUrl }));
}

/** An item's "who" as the sheet keeps it: { mode: 'anyone'|'people'|'everyone', ids: [] }. */
export function whoOf(item) {
  if (!item) return { mode: 'anyone', ids: [] };
  if (item.assignMode === 'everyone') return { mode: 'everyone', ids: [] };
  if (item.assignees?.length && item.assignMode === 'people') return { mode: 'people', ids: item.assignees.map((a) => a.userId) };
  if (item.assignedToUserId) return { mode: 'people', ids: [item.assignedToUserId] };
  return { mode: 'anyone', ids: [] };
}

/** The API fields for a "who". */
export function whoFields(who) {
  if (who.mode === 'everyone') return { assignMode: 'everyone', assigneeUserIds: [] };
  if (who.mode === 'people' && who.ids.length) return { assignMode: 'people', assigneeUserIds: who.ids };
  return { assignMode: 'anyone', assigneeUserIds: [] };
}
