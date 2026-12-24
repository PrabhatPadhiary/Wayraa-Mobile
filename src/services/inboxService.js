import { useSyncExternalStore } from 'react';
import { API_URL } from '../config';
import { getAuthToken } from './authService';
import { AuthRequiredError } from './errors';
import { isAgencyMode } from './agencyMode';

/**
 * The bell on Home: your in-app notifications (the same ones that are
 * pushed: friends joining, places, expenses, itinerary, announcements).
 * Backend: /api/notifications.
 *
 * Two sides, like the app: the agency side's bell has the agency trips you
 * run; the personal side's has the rest (your trips, stories, moderation).
 * `side` defaults to the side you're on.
 */

const sideNow = () => (isAgencyMode() ? 'agency' : 'personal');

async function request(path, options = {}) {
  const token = await getAuthToken();
  if (!token) throw new AuthRequiredError();
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  if (response.status === 401) throw new AuthRequiredError();
  if (!response.ok) throw new Error(`Notifications request failed (${response.status})`);
  return response.status === 204 ? null : response.json();
}

/**
 * Newest first. For the next page pass the last item's `createdAt` (as the
 * server sent it, unparsed) as `before`.
 * Each: { id, type, title, body, tripId, journalId, createdAt, isRead, actor: { id, name, photoUrl } | null }
 */
export async function getNotifications({ before, limit = 30, side = sideNow() } = {}) {
  const params = new URLSearchParams({ limit: String(limit), side });
  if (before) params.set('before', before);
  const data = await request(`/notifications?${params}`);
  return Array.isArray(data) ? data : [];
}

// ── Unread counts: this side's (the bell) and the other side's (a dot on
// the Profile tab, like Instagram's other account) ──

let unread = { count: 0, otherCount: 0 };
const unreadListeners = new Set();
const setUnread = (next) => {
  if (next.count === unread.count && next.otherCount === unread.otherCount) return;
  unread = next;
  unreadListeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
};

/** Fetches both counts (zeros when signed out or offline: they're just dots). */
export async function refreshUnreadNotifications() {
  try {
    const data = await request(`/notifications/unread-count?side=${sideNow()}`);
    setUnread({ count: data?.count || 0, otherCount: data?.otherCount || 0 });
  } catch {
    setUnread({ count: 0, otherCount: 0 });
  }
  return unread;
}

/** Signed out: no dots. */
export function clearUnreadNotifications() {
  setUnread({ count: 0, otherCount: 0 });
}

const subscribeUnread = (fn) => {
  unreadListeners.add(fn);
  return () => unreadListeners.delete(fn);
};
const peekUnread = () => unread;

/** { count, otherCount }; re-renders when they change. */
export function useUnreadCounts() {
  return useSyncExternalStore(subscribeUnread, peekUnread, peekUnread);
}

/** How many are unread on the side you're on. */
export async function getUnreadNotificationCount() {
  return (await refreshUnreadNotifications()).count;
}

/** Mark this side's up to `upTo` (the newest seen item's createdAt) as read. */
export async function markNotificationsRead(upTo, side = sideNow()) {
  await request('/notifications/read', {
    method: 'POST',
    body: JSON.stringify(upTo ? { upTo, side } : { side }),
  });
  if (side === sideNow()) setUnread({ ...unread, count: 0 });
}
