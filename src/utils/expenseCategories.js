/** Expense categories (the website's colours) and guessing one from a name. */

export const EXPENSE_CATEGORIES = [
  { key: 'stay', label: 'Stay', icon: 'bed', color: '#6089B0', tint: '#EEF3F7' },
  { key: 'food', label: 'Food', icon: 'restaurant', color: '#D33F2F', tint: '#FBEFEE' },
  { key: 'activity', label: 'Activity', icon: 'ticket', color: '#36835D', tint: '#E8F5EE' },
  // Purple, not blue: next to Stay's blue the two read as one in the budget bars.
  { key: 'transport', label: 'Transport', icon: 'car', color: '#8A63B8', tint: '#F3EEF8' },
  { key: 'other', label: 'Other', icon: 'pricetag', color: '#6B7980', tint: '#EFF1F2' },
];

// Words in an expense's name that say its category, for guessing it as you
// type (Indian trips first: auto, oyo, chai…). Checked in this order, so
// "train ticket" is Transport and "museum ticket" Activity.
const CATEGORY_WORDS = [
  ['stay', ['hotel', 'hotels', 'oyo', 'airbnb', 'hostel', 'room', 'rooms', 'resort', 'stay', 'homestay', 'lodge', 'guesthouse', 'villa', 'checkin', 'booking']],
  ['transport', ['cab', 'cabs', 'taxi', 'uber', 'ola', 'rapido', 'auto', 'rickshaw', 'tuktuk', 'train', 'trains', 'flight', 'flights', 'airline', 'bus', 'metro', 'ferry', 'boat', 'petrol', 'diesel', 'fuel', 'toll', 'parking', 'bike', 'scooty', 'scooter', 'car', 'rental', 'irctc', 'airport', 'transfer']],
  ['food', ['food', 'dinner', 'lunch', 'breakfast', 'brunch', 'snack', 'snacks', 'chai', 'tea', 'coffee', 'cafe', 'restaurant', 'dhaba', 'zomato', 'swiggy', 'drinks', 'drink', 'beer', 'bar', 'pub', 'juice', 'icecream', 'dessert', 'biryani', 'pizza', 'thali', 'meal', 'meals', 'groceries', 'grocery']],
  ['activity', ['ticket', 'tickets', 'entry', 'entrance', 'museum', 'tour', 'trek', 'trekking', 'safari', 'show', 'park', 'fort', 'palace', 'temple', 'guide', 'rafting', 'paragliding', 'scuba', 'diving', 'cruise', 'activity', 'game', 'concert', 'spa', 'massage']],
];

/** The category an expense's name points to, or '' if it doesn't say. */
export function guessCategory(name) {
  const words = String(name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (!words.length) return '';
  const found = CATEGORY_WORDS.find(([, list]) => words.some((w) => list.includes(w)));
  return found ? found[0] : '';
}
