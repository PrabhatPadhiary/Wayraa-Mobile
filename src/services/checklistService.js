import { API_URL } from '../config';
import { getAuthToken } from './authService';
import { cachedFetch, peekCache, CacheKeys } from './cache';
import { AuthRequiredError, ForbiddenError } from './errors';

/**
 * Trip checklist API. Backend: /api/trips/{tripId}/checklist (Firebase auth).
 * Everyone on the trip can read; owners and editors can change items.
 *
 * Item shape: { id, tripId, title, category, dueDate, assignedToUserId,
 *   assignedToName, assignedToPhotoUrl, assignMode, assignees, doneCount,
 *   assigneeCount, isCompleted, completedAt, completedByUserId,
 *   createdByUserId, createdAt, order, reminderAt }
 * Who's sorting it (`assignMode`): 'anyone' (nobody in particular), 'people'
 * (one person: assignedToUserId; several: `assignees`) or 'everyone' (all who
 * can edit). With `assignees`, each ticks their own ({ userId, name,
 * photoUrl, done }); the item is done once all have.
 * `category` is one of: packing | bookings | documents | money | safety | other.
 */

function base(tripId) {
  return `${API_URL}/trips/${encodeURIComponent(tripId)}/checklist`;
}

async function authHeaders(json = false) {
  const token = await getAuthToken();
  if (!token) throw new AuthRequiredError();
  return json
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { Authorization: `Bearer ${token}` };
}

async function toError(response, fallback) {
  if (response.status === 401) return new AuthRequiredError();
  if (response.status === 403) return new ForbiddenError('You can view this trip but not edit it.');
  if (response.status === 404) return new Error('That trip or item no longer exists.');
  if (response.status === 400) {
    const message = await response.text().catch(() => '');
    return new Error(message || fallback);
  }
  return new Error(`${fallback} (${response.status})`);
}

/** All checklist items for a trip, in display order. */
export function getChecklist(tripId) {
  return cachedFetch(CacheKeys.checklist(tripId), () => fetchChecklist(tripId));
}

/** As last loaded for this trip (instant), or undefined. */
export function peekChecklist(tripId) {
  return peekCache(CacheKeys.checklist(tripId));
}

async function fetchChecklist(tripId) {
  const response = await fetch(base(tripId), { headers: await authHeaders() });
  if (!response.ok) throw await toError(response, 'Could not load the checklist.');
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

/**
 * Create an item.
 * @param {{ title: string, category?: string, dueDate?: string|null,
 *   assignedToUserId?: string|null, assignMode?: 'anyone'|'people'|'everyone',
 *   assigneeUserIds?: string[], reminderAt?: string|null, order?: number }} item
 */
export async function createChecklistItem(tripId, item) {
  const body = {
    title: item.title,
    category: item.category || 'other',
    dueDate: item.dueDate || null,
    reminderAt: item.reminderAt || null,
    order: item.order ?? 0,
  };
  if (item.assignMode) {
    body.assignMode = item.assignMode;
    body.assigneeUserIds = item.assigneeUserIds || [];
  } else {
    body.assignedToUserId = item.assignedToUserId || null;
  }
  const response = await fetch(base(tripId), {
    method: 'POST',
    headers: await authHeaders(true),
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await toError(response, 'Could not add that item.');
  return response.json();
}

/** Flip an item between done and not done. Returns the updated item. */
export async function toggleChecklistItem(tripId, itemId) {
  const response = await fetch(`${base(tripId)}/${encodeURIComponent(itemId)}/toggle`, {
    method: 'PATCH',
    headers: await authHeaders(),
  });
  if (!response.ok) throw await toError(response, 'Could not update that item.');
  return response.json();
}

/**
 * Change an item. Only the fields given are changed.
 * @param {{ title?: string, category?: string, dueDate?: string|null,
 *   assignedToUserId?: string|null, assignMode?: string, assigneeUserIds?: string[],
 *   reminderAt?: string|null }} changes
 *   `dueDate: null` clears the due date; `assignedToUserId: null` unassigns;
 *   `reminderAt: null` removes the reminder. `assignMode` (with
 *   `assigneeUserIds`) replaces `assignedToUserId`.
 * Returns the updated item.
 */
export async function updateChecklistItem(tripId, itemId, changes) {
  const body = {};
  if (changes.title !== undefined) body.title = changes.title;
  if (changes.category !== undefined) body.category = changes.category;
  if (changes.dueDate !== undefined) {
    if (changes.dueDate) body.dueDate = changes.dueDate;
    else body.clearDueDate = true;
  }
  if (changes.reminderAt !== undefined) {
    if (changes.reminderAt) body.reminderAt = changes.reminderAt;
    else body.clearReminder = true;
  }
  if (changes.assignMode !== undefined) {
    body.assignMode = changes.assignMode;
    body.assigneeUserIds = changes.assigneeUserIds || [];
  } else if (changes.assignedToUserId !== undefined) {
    // The server reads the empty id as "nobody".
    body.assignedToUserId = changes.assignedToUserId || '00000000-0000-0000-0000-000000000000';
  }
  const response = await fetch(`${base(tripId)}/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    headers: await authHeaders(true),
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await toError(response, 'Could not save that item.');
  return response.json();
}

/** Delete an item. Resolves to true when it's gone (including if already gone). */
export async function deleteChecklistItem(tripId, itemId) {
  const response = await fetch(`${base(tripId)}/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    headers: await authHeaders(),
  });
  if (response.status === 404) return true;
  if (!response.ok) throw await toError(response, 'Could not delete that item.');
  return true;
}

// What you've had on your other trips' checklists, once per trip screen visit.
const fromOtherTrips = new Map();

/**
 * Items from your other trips' checklists (most recent first, one per name):
 * [{ title, category, tripName }]. For suggestions as you type ("from your
 * Kyoto trip"). Never throws: an empty list when it can't load.
 */
export async function getChecklistFromOtherTrips(tripId) {
  if (fromOtherTrips.has(tripId)) return fromOtherTrips.get(tripId);
  try {
    const response = await fetch(`${base(tripId)}/from-other-trips`, { headers: await authHeaders() });
    if (!response.ok) return [];
    const data = await response.json();
    const list = Array.isArray(data) ? data : [];
    fromOtherTrips.set(tripId, list);
    return list;
  } catch {
    return [];
  }
}
