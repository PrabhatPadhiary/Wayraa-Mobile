import { File } from 'expo-file-system';
import { API_URL, auth } from '../config';
import { getAuthToken } from './authService';
import { AuthRequiredError } from './errors';
import { seedLikes, resetLikes, setLikesSignedIn, setLikeSender } from './likesStore';

/**
 * Community trip journals. Backend: JournalsController.
 * Reading the feed and a journal works signed out; liking and commenting
 * need an account (AuthRequiredError otherwise).
 */

/** Vibes offered when writing a journal (same list as the website). */
export const JOURNAL_VIBES = ['Adventure', 'Relaxing', 'Foodie', 'Cultural', 'Budget', 'Luxury', 'Solo', 'Group', 'Road Trip', 'Nature'];

/** "road trip" -> "Road Trip" (vibes are stored lower-case). */
export function vibeLabel(vibe) {
  const v = (vibe || '').trim().toLowerCase();
  return JOURNAL_VIBES.find((x) => x.toLowerCase() === v)
    || v.replace(/\b\w/g, (c) => c.toUpperCase());
}

// An outline icon for each vibe (Ionicons), e.g. on a traveller's profile.
const VIBE_ICONS = {
  adventure: 'trail-sign-outline',
  relaxing: 'sunny-outline',
  foodie: 'restaurant-outline',
  cultural: 'library-outline',
  budget: 'wallet-outline',
  luxury: 'diamond-outline',
  solo: 'person-outline',
  group: 'people-outline',
  'road trip': 'car-outline',
  nature: 'leaf-outline',
};

/** "foodie" -> "restaurant-outline" (a compass for anything unknown). */
export function vibeIcon(vibe) {
  return VIBE_ICONS[(vibe || '').trim().toLowerCase()] || 'compass-outline';
}

/** Most destinations a story can tag (the backend allows the same). */
export const MAX_DESTINATIONS = 5;

/**
 * A story's destinations in order: its list when it covers several, else
 * just its one destination (older stories, and the website, only have that).
 */
export function destinationsOf(journal) {
  const list = Array.isArray(journal?.destinations) ? journal.destinations.filter(Boolean) : [];
  if (list.length) return list;
  return journal?.destination ? [journal.destination] : [];
}

/** "Jaipur", or "Jaipur +2" when there are more: for one-line spots. */
export function destinationShort(journal) {
  const all = destinationsOf(journal);
  if (all.length <= 1) return all[0] || '';
  return `${all[0]} +${all.length - 1}`;
}

/** "Jaipur → Udaipur → Jodhpur": every destination, for the story page. */
export function destinationRoute(journal) {
  return destinationsOf(journal).join(' → ');
}

/** Feed sends vibes as "a,b,c"; detail sends an array. Normalise to an array. */
function vibesOf(raw) {
  if (Array.isArray(raw)) return raw.filter(Boolean);
  return (raw || '').split(',').map((v) => v.trim()).filter(Boolean);
}

async function headers(json = false) {
  const token = await getAuthToken();
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function requireToken() {
  const token = await getAuthToken();
  if (!token) throw new AuthRequiredError();
  return token;
}

/**
 * Public, published journals, newest first, with `isLiked` for the signed-in
 * user. Backend: GET /api/Journals/feed
 */
export async function getJournalFeed() {
  const h = await headers();
  const account = h.Authorization ? auth.currentUser?.uid || null : null;
  const response = await fetch(`${API_URL}/Journals/feed`, { headers: h });
  if (!response.ok) throw new Error(`Couldn't load the community feed (${response.status})`);
  const data = await response.json();
  lastFeed = (Array.isArray(data) ? data : []).map((j) => ({ ...j, vibes: vibesOf(j.vibes) }));
  lastFeedAccount = account;
  seedLikes(lastFeed, !!account);
  return lastFeed;
}

// The last feed loaded (by Home at startup, or Community), so Community can
// open showing it at once and refresh quietly.
let lastFeed = null;
let lastFeedAccount = null; // who it was loaded for (null: as a guest)

// ── Likes: one shared state for every screen (see likesStore) ─────────────

let likesAccount; // undefined until sign-in state is first known

/**
 * Sign-in state known or changed (App's auth listener). Another account, or
 * signed out: the old likes go. Signed in but the feed was loaded as a guest
 * (it started before sign-in was restored) or for someone else: reload it,
 * so the hearts are right everywhere.
 */
export function likesAccountChanged(uid) {
  const prev = likesAccount;
  likesAccount = uid || null;
  if (prev !== undefined && prev !== likesAccount) {
    resetLikes(!!likesAccount);
    // Comments differ per account (blocked people's are left out).
    storyCache.clear();
    storyRequests.clear();
  }
  else setLikesSignedIn(!!likesAccount);
  if (likesAccount && lastFeed && lastFeedAccount !== likesAccount) {
    getJournalFeed().catch(() => {});
  }
}

/** The last loaded feed, or null if none yet. */
export function peekJournalFeed() {
  return lastFeed;
}

/**
 * One journal with photos, places and comments.
 * Backend: GET /api/Journals/{id}
 */
async function fetchJournal(id) {
  const response = await fetch(`${API_URL}/Journals/${encodeURIComponent(id)}`, { headers: await headers() });
  if (response.status === 404) throw new Error('This journal is no longer available.');
  if (!response.ok) throw new Error(`Couldn't load this journal (${response.status})`);
  const j = await response.json();
  const journal = { ...j, vibes: vibesOf(j.vibes), isLiked: !!j.isLikedByMe };
  seedLikes([journal], !!(await getAuthToken()));
  return journal;
}

/*
 * Opening a story fast. A story the app has already seen is drawn straight
 * away from memory, and the full one replaces it when it arrives:
 *  - a list's copy (`primeJournal`, on tap), marked `partial`. The feed,
 *    your stories and liked stories carry everything but comments, "liked
 *    by" and captions; a traveller's profile and a place's stories carry
 *    less (no text or places), marked `thin` too: only the top of the story
 *    shows until the rest arrives;
 *  - a story opened before (the last few, kept whole).
 * The request can start before the screen does (`prefetchJournal`, when a
 * finger lands on the card); `getJournal` picks up that same request.
 */
const STORY_CACHE_MAX = 20;
const PREFETCH_FRESH_MS = 5000; // a prefetch this recent is reused, not repeated
const storyCache = new Map();   // id -> journal (newest last)
const storyRequests = new Map(); // id -> { promise, at }

function remember(journal) {
  const id = String(journal.id);
  storyCache.delete(id);
  storyCache.set(id, journal);
  while (storyCache.size > STORY_CACHE_MAX) storyCache.delete(storyCache.keys().next().value);
}

/** What we already have of a story to draw at once, or null. */
export function peekJournal(id) {
  return id == null ? null : storyCache.get(String(id)) || null;
}

/** A list's copy of a story, to show while the whole one loads. */
export function primeJournal(journal) {
  if (!journal?.id) return;
  const thin = !('body' in journal) || !('places' in journal);
  const have = storyCache.get(String(journal.id));
  if (have && !have.partial) return; // the whole story beats a list's copy
  if (have && thin && !have.thin) return; // so does a fuller copy
  // Lists without a visibility only hold public stories.
  remember({ visibility: 'public', ...journal, partial: true, thin });
}

/** Start loading a story (finger down on its card). Safe to call often. */
export function prefetchJournal(id) {
  if (id == null) return;
  const key = String(id);
  const pending = storyRequests.get(key);
  if (pending && Date.now() - pending.at < PREFETCH_FRESH_MS) return;
  const promise = fetchJournal(id);
  storyRequests.set(key, { promise, at: Date.now() });
  promise.catch(() => {}).finally(() => {
    if (storyRequests.get(key)?.promise === promise) storyRequests.delete(key);
  });
}

/**
 * The whole story, fresh from the server (or the request a prefetch just
 * started). Kept in memory for next time.
 */
export async function getJournal(id) {
  const key = String(id);
  const pending = storyRequests.get(key);
  const promise = pending && Date.now() - pending.at < PREFETCH_FRESH_MS ? pending.promise : fetchJournal(id);
  try {
    const journal = await promise;
    remember(journal);
    return journal;
  } catch (e) {
    // Gone: don't keep showing it.
    if (/no longer available/i.test(e?.message || '')) storyCache.delete(key);
    throw e;
  }
}

/**
 * Like / unlike. Returns { liked, likesCount }.
 * Backend: POST /api/Journals/{id}/like (toggles)
 *
 * Screens don't call this directly: they use toggleLike / setLiked from
 * likesStore, which shows the change at once and calls this behind it.
 */
export async function toggleJournalLike(id) {
  const token = await requireToken();
  const response = await fetch(`${API_URL}/Journals/${encodeURIComponent(id)}/like`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok) throw new Error(`Couldn't update the like (${response.status})`);
  return response.json();
}
setLikeSender(toggleJournalLike);

/**
 * Backend: POST /api/Journals/{id}/comments  { body, parentCommentId? }
 * With `parentCommentId` it's a reply (it lands under that comment's
 * top-level comment: replies are one level deep).
 */
export async function addJournalComment(id, body, parentCommentId = null) {
  const token = await requireToken();
  const response = await fetch(`${API_URL}/Journals/${encodeURIComponent(id)}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(parentCommentId ? { body, parentCommentId } : { body }),
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (response.status === 404 && parentCommentId) throw new Error('That comment was deleted.');
  if (!response.ok) throw new Error(`Couldn't post your comment (${response.status})`);
  return response.json();
}

/**
 * Edit one of your comments or replies.
 * Backend: PUT /api/Journals/{id}/comments/{commentId}  { body }
 * Resolves to { id, body, createdAt, updatedAt }.
 */
export async function updateJournalComment(id, commentId, body) {
  const token = await requireToken();
  const response = await fetch(
    `${API_URL}/Journals/${encodeURIComponent(id)}/comments/${encodeURIComponent(commentId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ body }),
    }
  );
  if (response.status === 401) throw new AuthRequiredError();
  if (response.status === 404) throw new Error('That comment was deleted.');
  if (!response.ok) throw new Error(`Couldn't save your comment (${response.status})`);
  return response.json();
}

/**
 * Backend: DELETE /api/Journals/{id}/comments/{commentId} (own comments; its
 * replies go too). Resolves to the story's new comment count when the server
 * says it (null when the comment was already gone).
 */
export async function deleteJournalComment(id, commentId) {
  const token = await requireToken();
  const response = await fetch(
    `${API_URL}/Journals/${encodeURIComponent(id)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
  );
  if (response.status === 401) throw new AuthRequiredError();
  if (response.status === 404) return { commentsCount: null };
  if (!response.ok) throw new Error(`Couldn't delete the comment (${response.status})`);
  try {
    const data = await response.json();
    return { commentsCount: typeof data?.commentsCount === 'number' ? data.commentsCount : null };
  } catch {
    return { commentsCount: null };
  }
}

async function errorText(response, fallback) {
  try {
    const t = (await response.text()).replace(/^"|"$/g, '').trim();
    if (t && t.length < 200) return t;
  } catch { /* ignore */ }
  return `${fallback} (${response.status})`;
}

/**
 * Create a journal. Backend: POST /api/Journals
 * Title, body and destination are required by the backend.
 *
 * @param {object} journal  { title, body, destination, startDate?, endDate?,
 *   travelersCount?, budget?, currency?, visibility: 'public'|'private',
 *   proTips?, vibes?: string[], status: 'draft'|'published', tripId?, places? }
 * @returns {Promise<{ id, title, status, visibility }>}
 */
export async function createJournal(journal) {
  const token = await requireToken();
  const response = await fetch(`${API_URL}/Journals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(journal),
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok) throw new Error(await errorText(response, 'Couldn\'t create your story'));
  return response.json();
}

/** Partial update (e.g. { status: 'published' }). Backend: PUT /api/Journals/{id} */
export async function updateJournal(id, changes) {
  const token = await requireToken();
  const response = await fetch(`${API_URL}/Journals/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(changes),
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok) throw new Error(await errorText(response, 'Couldn\'t update your story'));
  return true;
}

/**
 * Upload one photo (a local JPEG uri). Backend: POST /api/Journals/{id}/photos
 * (multipart "files"; max 5MB per image, so resize before calling).
 *
 * Expo's fetch (the global fetch in this SDK) only accepts strings, Blobs or
 * expo-file-system `File`s in FormData — not React Native's { uri, name,
 * type } objects ("Unsupported FormDataPart implementation"). A `File` is
 * Blob-like: its name and MIME type (image/jpeg from the .jpg extension) go
 * into the part headers the backend checks.
 */
export async function uploadJournalPhoto(id, uri, index = 0) {
  const token = await requireToken();
  const form = new FormData();
  form.append('files', new File(uri), `photo-${index + 1}.jpg`);
  const response = await fetch(`${API_URL}/Journals/${encodeURIComponent(id)}/photos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }, // fetch sets the multipart boundary
    body: form,
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok) throw new Error(await errorText(response, 'A photo failed to upload'));
  return response.json();
}

/** Delete one photo from your journal. Backend: DELETE /api/Journals/{id}/photos/{photoId} */
export async function deleteJournalPhoto(id, photoId) {
  const token = await requireToken();
  const response = await fetch(`${API_URL}/Journals/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok && response.status !== 404) throw new Error(await errorText(response, 'Couldn\'t remove a photo'));
  return true;
}

/**
 * Put your journal's photos in this order (the first is the cover).
 * Backend: PUT /api/Journals/{id}/photos/order with the photo ids.
 */
export async function reorderJournalPhotos(id, photoIds) {
  const token = await requireToken();
  const response = await fetch(`${API_URL}/Journals/${encodeURIComponent(id)}/photos/order`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(photoIds),
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok) throw new Error(await errorText(response, 'Couldn\'t set the cover photo'));
  return response.json();
}

/**
 * All your journals (public, hidden and drafts), most recently changed first,
 * in the feed's shape. Backend: GET /api/Journals/mine
 */
export async function getMyJournals() {
  const token = await requireToken();
  const response = await fetch(`${API_URL}/Journals/mine`, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok) throw new Error(`Couldn't load your stories (${response.status})`);
  const data = await response.json();
  const list = (Array.isArray(data) ? data : []).map((j) => ({ ...j, vibes: vibesOf(j.vibes) }));
  // Older servers don't say isLiked here: only counts then.
  seedLikes(list, list.some((j) => 'isLiked' in j));
  return list;
}

/**
 * Everyone who liked a story, most recent first: [{ id, name, photoUrl, likedAt }].
 * Backend: GET /api/Journals/{id}/likes
 */
export async function getJournalLikes(id) {
  const response = await fetch(`${API_URL}/Journals/${encodeURIComponent(id)}/likes`, { headers: await headers() });
  if (response.status === 404) throw new Error('The likes list needs the latest Wayraa server. Try again later.');
  if (!response.ok) throw new Error(`Couldn't load the likes (${response.status})`);
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

/**
 * Stories you liked, most recently liked first, in the feed's shape.
 * Backend: GET /api/Journals/liked
 */
export async function getLikedJournals() {
  const token = await requireToken();
  const response = await fetch(`${API_URL}/Journals/liked`, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) throw new AuthRequiredError();
  if (response.status === 404) throw new Error('Liked stories need the latest Wayraa server. Try again later.');
  if (!response.ok) throw new Error(`Couldn't load your liked stories (${response.status})`);
  const data = await response.json();
  const list = (Array.isArray(data) ? data : []).map((j) => ({ ...j, vibes: vibesOf(j.vibes) }));
  seedLikes(list, true);
  return list;
}

// ── Community safety ─────────────────────────────────────────────────────

/** Reasons someone can report a story for (key -> label). */
export const REPORT_REASONS = [
  { key: 'spam', label: 'Spam or advertising' },
  { key: 'inappropriate', label: 'Inappropriate content' },
  { key: 'harassment', label: 'Harassment or hate' },
  { key: 'false_info', label: 'False or misleading' },
  { key: 'other', label: 'Something else' },
];

async function safetyCall(path, method, body, fallback) {
  const token = await requireToken();
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok) throw new Error(await errorText(response, fallback));
  return response.json().catch(() => ({}));
}

/** Report a story (also hides it from your feed). Backend: POST /api/Journals/{id}/report */
export const reportJournal = (id, reason, details) =>
  safetyCall(`/Journals/${encodeURIComponent(id)}/report`, 'POST', { reason, details: details || null }, 'Couldn\'t send the report');

/** Report a comment or reply (also hides it from you). Backend: POST /api/Journals/{id}/comments/{commentId}/report */
export const reportComment = (journalId, commentId, reason, details) =>
  safetyCall(
    `/Journals/${encodeURIComponent(journalId)}/comments/${encodeURIComponent(commentId)}/report`,
    'POST',
    { reason, details: details || null },
    'Couldn\'t send the report',
  );

/** Report someone's profile (name, photo or bio). Backend: POST /api/users/{id}/report */
export const reportUser = (userId, reason, details) =>
  safetyCall(`/users/${encodeURIComponent(userId)}/report`, 'POST', { reason, details: details || null }, 'Couldn\'t send the report');

/** "Not interested": hide a story from your feed. Backend: POST /api/Journals/{id}/hide */
export const hideJournal = (id) => safetyCall(`/Journals/${encodeURIComponent(id)}/hide`, 'POST', null, 'Couldn\'t hide the story');

/** Undo "Not interested". Backend: DELETE /api/Journals/{id}/hide */
export const unhideJournal = (id) => safetyCall(`/Journals/${encodeURIComponent(id)}/hide`, 'DELETE', null, 'Couldn\'t undo that');

/** Block someone: their stories and comments are hidden from you. Backend: POST /api/users/{id}/block */
export const blockUser = (userId) => safetyCall(`/users/${encodeURIComponent(userId)}/block`, 'POST', null, 'Couldn\'t block them');

/** Unblock someone. Backend: DELETE /api/users/{id}/block */
export const unblockUser = (userId) => safetyCall(`/users/${encodeURIComponent(userId)}/block`, 'DELETE', null, 'Couldn\'t unblock them');

/** People you've blocked: [{ id, name, photoUrl, blockedAt }]. Backend: GET /api/users/me/blocked */
export async function getBlockedUsers() {
  const list = await safetyCall('/users/me/blocked', 'GET', null, 'Couldn\'t load blocked people');
  return Array.isArray(list) ? list : [];
}

// ── Moderation (moderators only: Role "Admin" on the backend) ─────────────

/**
 * Open reports, one per reported story or comment, newest first.
 * Backend: GET /api/moderation/reports
 * @returns {Promise<Array<{ kind: 'story'|'comment', targetId, journalId, journalTitle,
 *   content, authorId, authorName, reports, reasons: string[], details: string[], lastReportedAt }>>}
 */
export async function getOpenReports() {
  const list = await safetyCall('/moderation/reports', 'GET', null, 'Couldn\'t load reports');
  return Array.isArray(list) ? list : [];
}

/** Remove a reported story or comment. Backend: POST /api/moderation/reports/{kind}/{id}/remove */
export const removeReported = (kind, targetId) =>
  safetyCall(`/moderation/reports/${kind}/${encodeURIComponent(targetId)}/remove`, 'POST', null, 'Couldn\'t remove it');

/** Nothing wrong with it: close its reports. Backend: POST /api/moderation/reports/{kind}/{id}/dismiss */
export const dismissReports = (kind, targetId) =>
  safetyCall(`/moderation/reports/${kind}/${encodeURIComponent(targetId)}/dismiss`, 'POST', null, 'Couldn\'t dismiss it');

/**
 * Suspend an account: they can't use Wayraa signed in, and their stories and
 * comments are hidden from everyone. Backend: POST /api/moderation/users/{id}/suspend
 */
export const suspendUser = (userId) =>
  safetyCall(`/moderation/users/${encodeURIComponent(userId)}/suspend`, 'POST', null, 'Couldn\'t suspend the account');

/** The story's page on the website, for sharing. */
export function journalShareUrl(id) {
  return `https://wayraa.com/community/journal/${id}`;
}

/** Delete one of your journals. Backend: DELETE /api/Journals/{id} */
export async function deleteJournal(id) {
  const token = await requireToken();
  const response = await fetch(`${API_URL}/Journals/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok && response.status !== 404) throw new Error(await errorText(response, 'Couldn\'t delete the story'));
  return true;
}

/**
 * Public stories that tag a place: "Stories from Wayraa travellers" on its page.
 * Backend: GET /api/Journals/by-place/{googlePlaceId}
 */
export async function getJournalsForPlace(googlePlaceId, limit = 10) {
  if (!googlePlaceId) return [];
  const h = await headers();
  const response = await fetch(
    `${API_URL}/Journals/by-place/${encodeURIComponent(googlePlaceId)}?limit=${limit}`,
    { headers: h }
  );
  if (!response.ok) throw new Error(`Couldn't load stories (${response.status})`);
  const data = await response.json();
  const list = (Array.isArray(data) ? data : []).map((j) => ({ ...j, vibes: vibesOf(j.vibes) }));
  seedLikes(list, !!h.Authorization);
  return list;
}

/**
 * A traveller's public profile: { author: { id, name, photoUrl, joinedAt },
 * isBlocked, storyCount, photosCount, stories } — stories in the feed's shape.
 * Works signed out. Null when the account doesn't exist or is suspended.
 * Backend: GET /api/Journals/by-author/{userId}
 */
export async function getTravellerProfile(userId) {
  const h = await headers();
  const account = h.Authorization ? auth.currentUser?.uid || null : null;
  const response = await fetch(`${API_URL}/Journals/by-author/${encodeURIComponent(userId)}`, { headers: h });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Couldn't load this profile (${response.status})`);
  const data = await response.json();
  const stories = (Array.isArray(data?.stories) ? data.stories : []).map((j) => ({ ...j, vibes: vibesOf(j.vibes) }));
  seedLikes(stories, !!h.Authorization);
  const profile = { ...data, stories };
  travellerCache.set(userId, { account, profile });
  return profile;
}

// Profiles opened this session (memory only), for whoever was signed in.
const travellerCache = new Map();

/**
 * Something to show at once while a profile loads: the last copy opened
 * this session, else a partial one from the Community feed already in
 * memory (their stories there; `partial: true`, counts null). Null if
 * there's nothing (e.g. opened from a comment, no feed yet).
 */
export function peekTravellerProfile(userId) {
  const account = auth.currentUser?.uid || null;
  const cached = travellerCache.get(userId);
  if (cached && cached.account === account) return cached.profile;
  if (!lastFeed || lastFeedAccount !== account) return null;
  const theirs = lastFeed.filter((j) => j.author?.id === userId);
  if (!theirs.length) return null;
  return {
    author: { ...theirs[0].author },
    isBlocked: false,
    storyCount: null,
    photosCount: null,
    stories: theirs,
    partial: true,
  };
}
