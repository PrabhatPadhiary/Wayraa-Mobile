/**
 * Friendlier offline errors, and waiting out a server that's waking up, for
 * every request in the app.
 *
 * A fetch that never gets an answer rejects (HTTP errors like 404 or 500 come
 * back as normal responses, not rejections). How it's worded depends on the
 * fetch in use and the platform: "Network request failed", "Fetch failed: The
 * Internet connection appears to be offline", "Unable to resolve host"... and
 * screens showed that text as is. Here every such failure (except a request
 * we cancelled on purpose) becomes one clear message. It stays a TypeError and
 * is marked `isNetworkError`, so code can tell it apart from server errors.
 * When the phone itself is online, the wording says Wayraa can't be reached
 * instead (`isOffline` false): the server is down, not the internet.
 *
 * Waking up: the server (Render) sleeps or restarts now and then (redeploys,
 * free plan restarts). For about a minute, Render itself then answers 502,
 * 503 or 504, or the connection fails. Requests to our API are retried for up
 * to ~60 s meanwhile, and the "Waking up Wayraa…" pill shows (useIsWakingServer),
 * so screens see the real answer instead of an error. Only Render's own
 * answers are retried: our server's 502/503 (photo upload failed, Google
 * failed) carry Render's x-render-origin-server header and pass straight
 * through. A failed connection is retried only for requests that are safe to
 * send twice (GET, PUT, DELETE...) and sign-in, so a POST that may have
 * arrived never runs twice.
 */

import { isOffline } from '../hooks/useNetwork';
import { useEffect, useState } from 'react';
import { API_URL } from './index';

export const OFFLINE_MESSAGE = "You're offline. Connect to the internet and try again.";
// The phone is online but our server didn't answer (down, restarting).
export const SERVER_MESSAGE = "Can't reach Wayraa right now. Try again in a moment.";

/** True for an error from a request that never reached the server. */
export function isNetworkFailure(error) {
  return error?.isNetworkError === true;
}

// Waits between tries: ~60 s in all.
const RETRY_DELAYS_MS = [1500, 2500, 4000, 5000, 7000, 10000, 10000, 10000, 10000];
const WAKING_STATUSES = new Set([502, 503, 504]);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);

// --- "Waking up" state, shared with the pill -------------------------------
let wakingCount = 0; // requests now waiting for the server
const wakingListeners = new Set();
function setWaking(delta) {
  const before = wakingCount > 0;
  wakingCount = Math.max(0, wakingCount + delta);
  const after = wakingCount > 0;
  if (before !== after) wakingListeners.forEach((l) => l(after));
}

/** True while some request is waiting for the server to wake up. */
export function useIsWakingServer() {
  const [waking, setState] = useState(wakingCount > 0);
  useEffect(() => {
    wakingListeners.add(setState);
    setState(wakingCount > 0);
    return () => { wakingListeners.delete(setState); };
  }, []);
  return waking;
}

// --- The wrapper -------------------------------------------------------------
function requestInfo(args) {
  const [input, init] = args;
  const url = typeof input === 'string' ? input : input?.url || '';
  const method = (init?.method || input?.method || 'GET').toUpperCase();
  return { url, method, signal: init?.signal || input?.signal };
}

/** Render answered for a sleeping or restarting server (not our own 50x). */
function isWakingResponse(response) {
  return WAKING_STATUSES.has(response.status) && !response.headers?.get?.('x-render-origin-server');
}

function wait(ms, signal) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener?.('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

function friendlyError(error) {
  if (error?.name === 'AbortError' || error?.isNetworkError) return error;
  // Only "offline" when the phone really is; else it's our server.
  const offline = isOffline();
  const friendly = new TypeError(offline ? OFFLINE_MESSAGE : SERVER_MESSAGE);
  friendly.isNetworkError = true;
  friendly.isOffline = offline;
  friendly.cause = error;
  return friendly;
}

const originalFetch = global.fetch;

if (originalFetch && !originalFetch.__wayraaOffline) {
  const wrapped = async (...args) => {
    const { url, method, signal } = requestInfo(args);
    // Only our API, and only when the body can be sent again (not a stream).
    const retryable = !!API_URL && url.startsWith(API_URL) && typeof args[0] === 'string';
    const retryOnFailure = retryable && (SAFE_METHODS.has(method) || /\/Auth\/login$/i.test(url));

    let waiting = false;
    try {
      for (let attempt = 0; ; attempt++) {
        let response;
        try {
          response = await originalFetch(...args);
        } catch (error) {
          const canRetry = retryOnFailure && error?.name !== 'AbortError' && !isOffline()
            && attempt < RETRY_DELAYS_MS.length && !signal?.aborted;
          if (!canRetry) throw friendlyError(error);
        }
        if (response) {
          const canRetry = retryable && isWakingResponse(response)
            && attempt < RETRY_DELAYS_MS.length && !signal?.aborted && !isOffline();
          if (!canRetry) return response;
        }
        // Show the pill from the second try on, so a single blip doesn't flash it.
        if (!waiting && attempt >= 1) { waiting = true; setWaking(1); }
        await wait(RETRY_DELAYS_MS[attempt], signal);
        if (signal?.aborted) {
          const abort = new Error('Aborted');
          abort.name = 'AbortError';
          throw abort;
        }
      }
    } finally {
      if (waiting) setWaking(-1);
    }
  };
  wrapped.__wayraaOffline = true;
  global.fetch = wrapped;
}
