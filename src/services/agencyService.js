import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { API_URL } from '../config';
import { CacheKeys, peekCache, setCache } from './cache';
import { getAuthToken } from './authService';
import { AuthRequiredError } from './errors';
import { agencyModeChanged, setAgencyMode } from './agencyMode';

/**
 * Agency accounts and trips' public links.
 *
 * - Your agency profile (name, logo, phone, WhatsApp…): having one makes this
 *   an agency account; its new trips are agency trips.
 * - A trip's public link (wayraa.com/t/<id>) opened in the app: the plan, and
 *   for agency trips, joining as a viewer for live updates.
 * Backend: AgencyController, PublicTripsController.
 */

const LOGO_SIZE = 512;

async function authed(path, options = {}) {
  const token = await getAuthToken();
  if (!token) throw new AuthRequiredError();
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  if (response.status === 401) throw new AuthRequiredError();
  return response;
}

async function errorFrom(response, fallback) {
  let message = '';
  try { message = (await response.text()).replace(/^"|"$/g, '').trim(); } catch { /* ignore */ }
  const err = new Error(message && message.length < 200 ? message : `${fallback} (${response.status})`);
  err.status = response.status;
  return err;
}

// ── Reporting an agency (from its card on a trip) ──

export const AGENCY_REPORT_REASONS = [
  { key: 'fake', label: 'Not a real agency' },
  { key: 'impersonation', label: 'Using another company\'s name' },
  { key: 'scam', label: 'Scam or asked for money' },
  { key: 'other', label: 'Something else' },
];

/** Report the agency on a trip: { tripId } or { shareId } (public link), reason key. */
export async function reportAgency({ tripId, shareId }, reason, details) {
  const response = await authed('/agencies/report', {
    method: 'POST',
    body: JSON.stringify({ tripId: tripId || null, shareId: shareId || null, reason, details: details || null }),
  });
  if (!response.ok) throw await errorFrom(response, 'Couldn\'t send the report');
  return response.json();
}

// ── Your agency profile ──

// The last one seen, saved on the phone for this account (like the profile),
// so Profile shows the right card at once and refreshes it behind.
// No agency any more (deleted, or removed by a moderator): agency mode goes off.
const remember = (a) => {
  setCache(CacheKeys.agency, a || null);
  if (!a && peekCache(CacheKeys.agencyMode)) setAgencyMode(false);
  else agencyModeChanged();
  return a || null;
};

/** The agency last loaded: the profile, null (personal) or undefined (not known yet). */
export function peekMyAgency() {
  return peekCache(CacheKeys.agency);
}

/** Your agency profile, or null for a personal account. */
export async function getMyAgency() {
  const response = await authed('/users/me/agency');
  if (!response.ok) throw await errorFrom(response, 'Could not load your agency');
  return remember((await response.json())?.agency);
}

/** Create or update it. { name, city, phone, whatsApp, email, website } */
export async function saveMyAgency(form) {
  const response = await authed('/users/me/agency', { method: 'PUT', body: JSON.stringify(form) });
  if (!response.ok) throw await errorFrom(response, 'Could not save your agency');
  return remember((await response.json())?.agency);
}

/** Delete the agency profile: a personal account again (trips stay, without the agency on them). */
export async function deleteMyAgency() {
  const response = await authed('/users/me/agency', { method: 'DELETE' });
  if (!response.ok) throw await errorFrom(response, 'Could not delete the agency');
  return remember(null);
}

/** Upload a picked logo (resized to 512 px, PNG keeps transparency). */
export async function uploadAgencyLogo(asset) {
  const ctx = ImageManipulator.manipulate(asset.uri);
  if (!asset.width || asset.width > LOGO_SIZE) ctx.resize({ width: LOGO_SIZE });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.PNG });
  const form = new FormData();
  form.append('file', new File(saved.uri), 'logo.png');
  const response = await authed('/users/me/agency/logo', { method: 'POST', body: form });
  if (!response.ok) throw await errorFrom(response, 'Could not upload the logo');
  return remember((await response.json())?.agency);
}

export async function removeAgencyLogo() {
  const response = await authed('/users/me/agency/logo', { method: 'DELETE' });
  if (!response.ok) throw await errorFrom(response, 'Could not remove the logo');
  return remember((await response.json())?.agency);
}

// ── Verifying agencies (moderators only) ──

/** Every agency, newest first: [{ userId, name, logoUrl, city, phone, whatsApp, email, website, verified, ownerName, ownerEmail, createdAt }] */
export async function getAllAgencies() {
  const response = await authed('/agencies');
  if (!response.ok) throw await errorFrom(response, 'Could not load agencies');
  return response.json();
}

/** Mark an agency verified (it shows on its trips) or not. */
export async function setAgencyVerified(userId, verified) {
  const response = await authed(`/agencies/${encodeURIComponent(userId)}/verified`, {
    method: 'PUT',
    body: JSON.stringify({ verified }),
  });
  if (!response.ok) throw await errorFrom(response, 'Could not change it');
  return response.json();
}

/** Make a trip an agency trip (its public link turns on) or a personal one. Owner only. */
export async function setAgencyTrip(tripId, isAgencyTrip) {
  const response = await authed(`/trips/${encodeURIComponent(tripId)}/agency`, {
    method: 'PUT',
    body: JSON.stringify({ isAgencyTrip }),
  });
  if (!response.ok) throw await errorFrom(response, 'Could not change the trip');
  return response.json(); // { isAgencyTrip, publicLinkId }
}

/**
 * An agency trip's package details, saved whole (empty clears them):
 * { price, currency, priceUnit: 'person'|'couple'|'group', included: [],
 *   excluded: [], pickupPoint, pickupTime: 'HH:mm',
 *   contacts: [{ role, name, phone }], terms }. Owners and editors.
 * Returns the package as saved (tidied), or null.
 */
export async function setTripPackage(tripId, pkg) {
  const response = await authed(`/trips/${encodeURIComponent(tripId)}/package`, {
    method: 'PUT',
    body: JSON.stringify(pkg || {}),
  });
  if (!response.ok) throw await errorFrom(response, 'Could not save the package');
  const data = await response.json();
  return data?.package || null;
}

// ── Ready-made trips (Explore's row) ──

/**
 * The ready-made trips, as cards (no sign-in):
 * [{ shareId, name, description, days, stops: [name], coverPhotoUrl, copies }].
 * Each opens on the PublicTrip screen with its shareId.
 */
export async function getReadyMadeTrips() {
  const response = await fetch(`${API_URL}/public/ready-made-trips`);
  if (!response.ok) throw await errorFrom(response, 'Could not load ready-made trips');
  return response.json();
}

/**
 * "Use this plan": a trip idea copied into your trips, on your dates, every
 * day planned. { name, startDate } → the new trip { id, name, ... }.
 */
export async function copyTripIdea(shareId, { name, startDate }) {
  const response = await authed(`/public/trips/${encodeURIComponent(shareId)}/use`, {
    method: 'POST',
    body: JSON.stringify({ name: name || null, startDate }),
  });
  if (!response.ok) throw await errorFrom(response, 'Could not add the trip');
  return response.json();
}

// ── A trip's public link, in the app ──

/** The plan as the public page shows it (no sign-in). 404 → err.status === 404. */
export async function getPublicTrip(shareId) {
  const response = await fetch(`${API_URL}/public/trips/${encodeURIComponent(shareId)}`);
  if (!response.ok) throw await errorFrom(response, 'Could not load the trip');
  return response.json();
}

/** Signed in: the trip's id if you're on it, else null. */
export async function getMyTripFromLink(shareId) {
  const response = await authed(`/public/trips/${encodeURIComponent(shareId)}/me`);
  if (!response.ok) throw await errorFrom(response, 'Could not check the trip');
  return (await response.json())?.tripId || null;
}

/** "Get live updates": join an agency trip from its link, as a viewer. { tripId, alreadyMember } */
export async function joinFromPublicLink(shareId) {
  const response = await authed(`/public/trips/${encodeURIComponent(shareId)}/join`, { method: 'POST' });
  if (!response.ok) throw await errorFrom(response, 'Could not join the trip');
  return response.json();
}

/** Links for an agency's contact buttons. */
export function agencyContactLinks(agency, tripName) {
  if (!agency) return {};
  const text = tripName ? `?text=${encodeURIComponent(`Hi ${agency.name}, about my trip "${tripName}": `)}` : '';
  return {
    call: agency.phone ? `tel:${agency.phone.replace(/[^\d+]/g, '')}` : null,
    whatsApp: agency.whatsApp ? `https://wa.me/${agency.whatsApp}${text}` : null,
    email: agency.email ? `mailto:${agency.email}` : null,
  };
}
