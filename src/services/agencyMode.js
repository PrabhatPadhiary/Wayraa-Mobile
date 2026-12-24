import { useSyncExternalStore } from 'react';
import { CacheKeys, onClearAllCaches, peekCache, setCache } from './cache';

/**
 * Agency mode: an agency account switches between its personal side and its
 * agency side, like switching accounts on Instagram (Profile → the switch).
 *
 * - Personal: Home, My trips, Favourites, Community, Profile; new trips are
 *   personal trips.
 * - Agency: Dashboard, Trips (agency trips only), Profile (the agency); new
 *   trips are agency trips, with the link to send customers.
 *
 * Saved on the phone for this account (wiped on log out). Only on while the
 * account has an agency profile: deleting it turns agency mode off.
 */

const listeners = new Set();
const notify = () => listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });

/** On, and the account still has an agency (or it isn't known yet). */
export function isAgencyMode() {
  return peekCache(CacheKeys.agencyMode) === true && peekCache(CacheKeys.agency) !== null;
}

export function setAgencyMode(on) {
  setCache(CacheKeys.agencyMode, !!on);
  notify();
}

/** Something agency mode depends on changed (the agency was loaded or deleted). */
export function agencyModeChanged() {
  notify();
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** True while in agency mode; re-renders when it switches. */
export function useAgencyMode() {
  return useSyncExternalStore(subscribe, isAgencyMode, isAgencyMode);
}

// ── Switching (the Profile switch) ──
// A short cover ("Switching to …") while the tabs change underneath.

const SWAP_AFTER_MS = 420; // the cover is fully in
const COVER_FOR_MS = 1100; // then it fades away
let switching = null; // { toAgency, name, image }
const switchListeners = new Set();
const notifySwitch = () => switchListeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });

/**
 * Switch to the agency side (toAgency) or the personal side, with the cover
 * showing `name` and `image` (the agency's logo, or your photo).
 */
export function switchAccount(toAgency, { name, image } = {}) {
  if (switching || isAgencyMode() === !!toAgency) return;
  switching = { toAgency: !!toAgency, name: name || '', image: image || null };
  notifySwitch();
  setTimeout(() => setAgencyMode(toAgency), SWAP_AFTER_MS);
  setTimeout(() => { switching = null; notifySwitch(); }, COVER_FOR_MS);
}

/**
 * Opening something on the other side (a notification for an agency trip
 * while on the personal side, or the other way): switch, with the cover.
 * Returns how long to wait before navigating (0: already on that side, or
 * there's no agency to switch to).
 */
export function switchToSide(toAgency) {
  if (isAgencyMode() === !!toAgency) return 0;
  const agency = peekCache(CacheKeys.agency);
  if (toAgency && !agency) return 0;
  if (toAgency) {
    switchAccount(true, { name: agency.name, image: agency.logoUrl ? { logo: agency.logoUrl } : null });
  } else {
    const me = peekCache(CacheKeys.profile);
    switchAccount(false, { name: me?.name || 'You', image: { photo: me?.photoUrl || null } });
  }
  // The tabs change at SWAP_AFTER_MS; a little after, they're there to navigate in.
  return SWAP_AFTER_MS + 180;
}

function subscribeSwitch(fn) {
  switchListeners.add(fn);
  return () => switchListeners.delete(fn);
}
const peekSwitching = () => switching;

/** The switch in progress ({ toAgency, name, image }), or null. */
export function useAccountSwitching() {
  return useSyncExternalStore(subscribeSwitch, peekSwitching, peekSwitching);
}

// ── Which side a trip belongs to ──

/**
 * A trip your agency runs: an agency trip you own or edit. Agency trips
 * you joined as a customer (viewer) are personal.
 */
export function isAgencySideTrip(trip) {
  const role = String(trip?.myRole || '').toLowerCase();
  return !!trip?.isAgencyTrip && role !== 'viewer';
}

/** Only the trips for the side you're on: the two sides never mix. */
export function tripsForSide(trips, agencyMode = isAgencyMode()) {
  if (!Array.isArray(trips)) return [];
  return trips.filter((t) => isAgencySideTrip(t) === agencyMode);
}

/** The first tab: Dashboard in agency mode, else Home. */
export function homeTabName() {
  return isAgencyMode() ? 'Dashboard' : 'Explore';
}

// Log out: everything is wiped, so agency mode is off.
onClearAllCaches(notify);
