import { API_URL } from '../config';
import { getAuthToken } from './authService';
import { peekCache, setCache, cacheAge, CacheKeys } from './cache';

/**
 * Trip weather: GET /api/trips/{tripId}/weather (Firebase auth).
 *
 * { destinations: [{ destinationId, timeZone, forecastAt,
 *     now: { sky, text, temp, isDaytime, at, fetchedAt } | null,  only while there
 *     days: [{ date: 'YYYY-MM-DD', sky, text, nightSky, high, low,
 *              rainChance, sunrise, sunset }] }] }              next ~10 days
 * sky: clear | partly | cloudy | rain | storm | snow | fog
 *
 * The server only asks Google for stops being visited now or soon, and
 * keeps answers for hours. Here the last answer is saved on the phone, so a
 * trip opens with its sky at once, and it's asked again after 20 minutes.
 *
 * Google's terms limit how long weather may be kept, counted from when the
 * server got it: current conditions 1 hour, daily forecasts 24 hours. Older
 * parts of a saved copy are dropped (fresh()). Never throws: no weather is fine.
 */
const ASK_AGAIN_MS = 20 * 60 * 1000;
const NOW_MAX_MS = 55 * 60 * 1000; // Google: 1 hour
const FORECAST_MAX_MS = 23 * 60 * 60 * 1000; // Google: 24 hours

/**
 * An ISO time in ms. Google and .NET write up to 9 decimals of a second
 * ("…T06:39:39.216164253Z"), which the phone's JavaScript may not read:
 * cut to milliseconds first.
 */
export function parseTime(iso) {
  if (!iso) return NaN;
  return Date.parse(String(iso).replace(/(\.\d{3})\d+/, '$1'));
}

const ageOf = (iso) => {
  const t = parseTime(iso);
  return Number.isFinite(t) ? Date.now() - t : Infinity;
};

/** Only what may still be kept and shown; null if nothing is left. */
function fresh(data) {
  if (!data?.destinations) return null;
  const destinations = data.destinations
    .map((d) => ({
      ...d,
      now: d.now && ageOf(d.now.fetchedAt) < NOW_MAX_MS ? d.now : null,
      days: ageOf(d.forecastAt) < FORECAST_MAX_MS ? d.days || [] : [],
    }))
    .filter((d) => d.now || d.days.length);
  return { destinations };
}

/** The saved weather for a trip, right away (null if none or too old). */
export function peekTripWeather(tripId) {
  const saved = fresh(peekCache(CacheKeys.weather(tripId)));
  return saved?.destinations.length ? saved : null;
}

const inflight = new Map(); // tripId -> Promise

/**
 * Weather for a trip: the saved copy if it was asked for in the last 20
 * minutes, else the server's. Calls at the same time share one request.
 */
export function getTripWeather(tripId) {
  const key = CacheKeys.weather(tripId);
  // A recent copy with weather in it: no need to ask. (An empty one is asked
  // again: the server answers that without calling Google.)
  if (cacheAge(key) < ASK_AGAIN_MS && peekTripWeather(tripId)) return Promise.resolve(peekTripWeather(tripId));
  if (inflight.has(tripId)) return inflight.get(tripId);
  const request = (async () => {
    try {
      const token = await getAuthToken();
      if (!token) return peekTripWeather(tripId);
      const res = await fetch(`${API_URL}/trips/${encodeURIComponent(tripId)}/weather`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return peekTripWeather(tripId);
      const data = fresh(await res.json()) || { destinations: [] };
      setCache(key, data);
      return data.destinations.length ? data : null;
    } catch {
      return peekTripWeather(tripId);
    } finally {
      inflight.delete(tripId);
    }
  })();
  inflight.set(tripId, request);
  return request;
}
