import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';

/**
 * Asking for a Play Store review, inside the app (Google's own review box),
 * right after a good moment: a trip that just ended, or a story you posted.
 * Never from a button, and never while you're in the middle of something.
 *
 * Google decides whether the box really shows: it usually doesn't for people
 * who've reviewed already, and it limits how often anyone sees it. On top of
 * that we keep our own, stricter limits (on this phone):
 *  - not in the first 3 days of using the app,
 *  - at most once every 4 months, and 3 times ever,
 *  - once per app session.
 */

const KEY = 'wayraa_review_prompt_v1';
const DAY = 24 * 60 * 60 * 1000;
const MIN_DAYS_USING = 3;
const GAP_DAYS = 120;
const MAX_ASKS = 3;
const SETTLE_MS = 1500; // after the moment, once the screen has settled

let askedThisSession = false;

async function read() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const saved = raw ? JSON.parse(raw) : null;
    return { firstSeen: saved?.firstSeen || null, asks: Array.isArray(saved?.asks) ? saved.asks : [] };
  } catch {
    return { firstSeen: null, asks: [] };
  }
}

const write = (state) => AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});

/** Signed in, app open: remember when this phone first used the app. */
export async function noteAppUsed() {
  const state = await read();
  if (!state.firstSeen) await write({ ...state, firstSeen: Date.now() });
}

/**
 * A good moment just happened (`moment`: 'trip_ended' | 'story_posted').
 * Asks for a review a moment later, if our limits allow.
 */
export async function askForReviewAfter(moment) {
  if (askedThisSession) return;
  try {
    const state = await read();
    const now = Date.now();
    if (!state.firstSeen) { await write({ ...state, firstSeen: now }); return; }
    if (now - state.firstSeen < MIN_DAYS_USING * DAY) return;
    if (state.asks.length >= MAX_ASKS) return;
    const last = state.asks[state.asks.length - 1]?.at || 0;
    if (now - last < GAP_DAYS * DAY) return;
    if (!(await StoreReview.isAvailableAsync())) return;

    askedThisSession = true;
    await write({ ...state, asks: [...state.asks, { at: now, moment }] });
    setTimeout(() => { StoreReview.requestReview().catch(() => {}); }, SETTLE_MS);
  } catch {
    // Never in the way: no review box is fine.
  }
}

/**
 * Home's trips just loaded: a trip of yours that ended in the last 10 days
 * (not today: you may still be on the way home) is a good moment.
 */
export function askIfTripJustEnded(trips) {
  if (!Array.isArray(trips)) return;
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const ended = trips.some((t) => {
    if (!t?.endDate) return false;
    const end = new Date(t.endDate);
    const days = Math.round((today - Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate())) / DAY);
    return days >= 1 && days <= 10;
  });
  if (ended) askForReviewAfter('trip_ended');
}

/**
 * Moderators only (Settings): ask Google for the review box now, skipping
 * our limits. Google's own rules still apply: it only shows in a build
 * installed from Play, and not if this Google account has reviewed already.
 * Resolves to why it can't show, or null once asked.
 */
export async function testReviewBox() {
  if (!(await StoreReview.isAvailableAsync())) return 'This phone can\'t show Google\'s review box.';
  await StoreReview.requestReview();
  return null;
}
