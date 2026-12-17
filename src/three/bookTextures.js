import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Image, StyleSheet, PixelRatio, Platform } from 'react-native';
import * as THREE from 'three';
import { captureRef } from 'react-native-view-shot';
import { decode as decodeJpeg } from 'jpeg-js';
import ShelfCover, { COVER_W, COVER_H } from '../components/ShelfCover';
import { isPlacePhoto, loadPlacePhoto } from '../services/placePhotoStore';

/**
 * The covers on the 3D books. Each is a ShelfCover (plain views), drawn off
 * screen by <CoverPrinter> and captured as raw pixels for three.js. Nothing
 * is written to disk: the capture comes back as a string in memory, so a
 * Google photo on a cover stays in memory, as everywhere else in the app
 * (see placePhotoStore).
 *
 * Pixels are kept per trip while the app is open, so a book isn't drawn
 * twice.
 */

export { COVER_W, COVER_H };

const cache = new Map(); // key -> Promise<{ cover }>
const queue = []; // covers waiting to be drawn: { key, trip, tint, photoUri, resolve, reject }
const printers = new Set(); // mounted CoverPrinters' "look at the queue" callbacks

const keyOf = (trip, tint, photoUri) => `${trip.id}:${tint}:${photoUri || ''}:${trip.name}`;

// Which cover to draw next: `order(job)` is how soon it's wanted (lower
// first), or null when it's no longer wanted at all (a book swiped far
// past). No order: first asked, first drawn.
let order = null;
// While the shelf is moving, no new cover is started: drawing one is work
// on the same thread as the shelf, and swiping would stutter.
let held = false;

const poke = () => printers.forEach((p) => p());

/** How the shelf wants its covers ordered (null: in the order asked). */
export function setCoverOrder(fn) {
  order = fn;
  poke();
}

/** Hold new covers while the shelf moves; let them go when it stops. */
export function holdCovers(on) {
  if (held === on) return;
  held = on;
  if (!on) poke();
}

/** The shelf moved on: look at the queue again (order changed). */
export const nudgeCovers = poke;

/** A cover nobody wants any more: out of the queue, and its promise fails. */
function drop(j) {
  j.settled = true;
  j.reject(new Error('Cover no longer needed'));
}

/** The next cover to draw, best first; unwanted ones dropped on the way. */
function takeNext() {
  if (!order) return queue.shift();
  let best = -1;
  let bestRank = Infinity;
  for (let i = queue.length - 1; i >= 0; i -= 1) {
    const rank = order(queue[i]);
    if (rank == null) {
      drop(queue[i]);
      queue.splice(i, 1);
      if (best > i) best -= 1;
    } else if (rank <= bestRank) {
      best = i;
      bestRank = rank;
    }
  }
  return best < 0 ? undefined : queue.splice(best, 1)[0];
}

/**
 * Start a cover's photo downloading now, not when its turn to be drawn
 * comes: covers are drawn one at a time, but their photos can all load at
 * once, so each is there by its turn. Into the caches the cover reads from:
 * Google's photos into memory (placePhotoStore, never saved), the rest into
 * React Native's own image cache (ShelfCover uses React Native's Image, which
 * doesn't share expo-image's cache, so a story photo the app has already
 * shown would otherwise download again).
 */
function warmPhoto(uri) {
  if (!uri) return;
  if (isPlacePhoto(uri)) loadPlacePhoto(uri).catch(() => {});
  else Image.prefetch(uri).catch(() => {});
}

/**
 * One trip's book art: { cover } as raw pixels ({ pixels, width, height },
 * RGBA, top row first). `photoUri` is the cover photo (a story photo, or the
 * trip's Google cover). Drawn by a mounted <CoverPrinter>.
 */
export function bookArt(trip, tint, photoUri) {
  const key = keyOf(trip, tint, photoUri);
  if (!cache.has(key)) {
    const job = new Promise((resolve, reject) => {
      queue.push({ key, trip, tint, photoUri, resolve, reject });
    }).catch((e) => {
      cache.delete(key);
      throw e;
    });
    cache.set(key, job);
    warmPhoto(photoUri);
    poke();
  }
  return cache.get(key);
}

/** Forget one cover's pixels (asked for again, it's drawn again). */
export function forgetArt(trip, tint, photoUri) {
  cache.delete(keyOf(trip, tint, photoUri));
}

/** Forget every book's art (memory only; it's drawn again when needed). */
export function forgetBookArt() {
  cache.clear();
}

/** Raw pixels as a three.js texture (top row first, so flipped on upload). */
export function toTexture(art, { repeat = false, srgb = true } = {}) {
  if (!art) return null;
  const tex = new THREE.DataTexture(art.pixels, art.width, art.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.flipY = true;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

// base64 → bytes, without building a big intermediate string.
const B64 = new Uint8Array(128);
'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((c, i) => { B64[c.charCodeAt(0)] = i; });
function decodeBase64(str, from) {
  let end = str.length;
  while (end > from && str.charCodeAt(end - 1) === 61) end -= 1; // '='
  const n = end - from;
  const out = new Uint8Array(Math.floor((n * 3) / 4));
  let o = 0;
  let i = from;
  for (; i + 3 < end; i += 4) {
    const v = (B64[str.charCodeAt(i)] << 18) | (B64[str.charCodeAt(i + 1)] << 12) | (B64[str.charCodeAt(i + 2)] << 6) | B64[str.charCodeAt(i + 3)];
    out[o++] = v >> 16;
    out[o++] = (v >> 8) & 255;
    out[o++] = v & 255;
  }
  const rest = end - i;
  if (rest >= 2) {
    const v = (B64[str.charCodeAt(i)] << 18) | (B64[str.charCodeAt(i + 1)] << 12) | (rest > 2 ? B64[str.charCodeAt(i + 2)] << 6 : 0);
    out[o++] = v >> 16;
    if (rest > 2) out[o++] = (v >> 8) & 255;
  }
  return out;
}

// Work on a cover's bytes for at most this long per frame.
const SLICE_MS = 6;
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

/**
 * decodeBase64, a few milliseconds at a time with a frame drawn in between:
 * a cover is ~2 MB of text, and decoding it in one go (100+ ms on a phone)
 * froze the shelf mid-swipe. Same bytes, just spread out.
 */
async function decodeBase64Sliced(str, from) {
  let end = str.length;
  while (end > from && str.charCodeAt(end - 1) === 61) end -= 1; // '='
  const n = end - from;
  const out = new Uint8Array(Math.floor((n * 3) / 4));
  let o = 0;
  let i = from;
  while (i + 3 < end) {
    const stop = Date.now() + SLICE_MS;
    // Checking the clock every 4096 characters, not every one.
    while (i + 3 < end && Date.now() < stop) {
      const chunkEnd = Math.min(end, i + 4096);
      for (; i + 3 < chunkEnd; i += 4) {
        const v = (B64[str.charCodeAt(i)] << 18) | (B64[str.charCodeAt(i + 1)] << 12) | (B64[str.charCodeAt(i + 2)] << 6) | B64[str.charCodeAt(i + 3)];
        out[o++] = v >> 16;
        out[o++] = (v >> 8) & 255;
        out[o++] = v & 255;
      }
    }
    if (i + 3 < end) await nextFrame();
  }
  const rest = end - i;
  if (rest >= 2) {
    const v = (B64[str.charCodeAt(i)] << 18) | (B64[str.charCodeAt(i + 1)] << 12) | (rest > 2 ? B64[str.charCodeAt(i + 2)] << 6 : 0);
    out[o++] = v >> 16;
    if (rest > 2) out[o++] = (v >> 8) & 255;
  }
  return out;
}

/**
 * A raw capture ("width:height|" then base64 RGBA, Android's bitmap bytes)
 * as pixels. The covers are opaque, so the bitmap's premultiplied alpha
 * changes nothing.
 */
async function parseRaw(data) {
  const head = /^(\d+):(\d+)\|/.exec(data);
  if (!head) throw new Error('Cover capture had no size');
  const width = Number(head[1]);
  const height = Number(head[2]);
  const pixels = await decodeBase64Sliced(data, head[0].length);
  if (pixels.length < width * height * 4) throw new Error('Cover capture was short');
  return { pixels: pixels.length === width * height * 4 ? pixels : pixels.subarray(0, width * height * 4), width, height };
}

/**
 * A JPEG capture (base64, iPhone: view-shot gives raw pixels only on
 * Android) as pixels, decoded in JS.
 */
function parseJpeg(data) {
  const { data: pixels, width, height } = decodeJpeg(decodeBase64(data, 0), { useTArray: true, formatAsRGBA: true });
  return { pixels, width, height };
}

// Android hands back raw pixels; iPhones a JPEG.
const RAW = Platform.OS === 'android';

// Drawn this wide (points), captured at COVER_W × COVER_H pixels.
const DRAW_W = COVER_W / PixelRatio.get();
// Give up waiting for a cover's photo after this long; draw it without.
const PHOTO_WAIT_MS = 12000;

/**
 * Draws the waiting covers one at a time and captures each. Mount it
 * under something opaque (the 3D shelf's GL view), so it's drawn as usual
 * but never seen; far off screen it could be skipped.
 */
export function CoverPrinter() {
  const [job, setJob] = useState(null);
  const ref = useRef(null);
  const current = useRef(null); // the job being drawn
  const alive = useRef(true);

  const next = useCallback(() => {
    if (!alive.current) return;
    const now = current.current;
    if (now) {
      // Still waiting for its photo, and the shelf has moved on: let it go
      // (it can wait up to PHOTO_WAIT_MS, holding up the books you're on).
      if (!now.taken && !now.settled && order && order(now) == null) {
        current.current = null;
        drop(now);
        setJob(null);
        setTimeout(next, 0);
      }
      return;
    }
    if (held) return;
    const j = takeNext();
    if (!j) return;
    current.current = j;
    setJob(j);
  }, []);

  useEffect(() => {
    alive.current = true;
    printers.add(next);
    next();
    return () => {
      alive.current = false;
      printers.delete(next);
      // A cover not yet captured goes back in line for the next printer.
      const j = current.current;
      current.current = null;
      if (j && !j.settled) {
        j.taken = false;
        queue.unshift(j);
      }
    };
  }, [next]);

  const done = useCallback((j) => {
    if (current.current !== j) return;
    current.current = null;
    if (!alive.current) return;
    setJob(null);
    setTimeout(next, 0);
  }, [next]);

  const capture = useCallback((j) => {
    if (j.taken || j.settled) return;
    j.taken = true;
    // Two frames, so the words and the photo are on screen before the picture.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!ref.current || current.current !== j) {
        j.taken = false;
        return;
      }
      captureRef(ref, { format: RAW ? 'raw' : 'jpg', quality: 0.92, result: 'base64', width: COVER_W, height: COVER_H })
        .then(async (data) => j.resolve({ cover: RAW ? await parseRaw(data) : parseJpeg(data) }))
        .catch((e) => j.reject(e))
        .then(() => { j.settled = true; })
        .finally(() => done(j));
    }));
  }, [done]);

  // A photo that never says it loaded: draw the cover anyway.
  useEffect(() => {
    if (!job) return undefined;
    const t = setTimeout(() => capture(job), PHOTO_WAIT_MS);
    return () => clearTimeout(t);
  }, [job, capture]);

  if (!job) return null;
  return (
    <View pointerEvents="none" style={styles.under} importantForAccessibility="no-hide-descendants">
      <View ref={ref} collapsable={false}>
        <ShelfCover
          key={job.key}
          trip={job.trip}
          tint={job.tint}
          photoUri={job.photoUri}
          width={DRAW_W}
          onReady={() => capture(job)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Top left, under the view it's mounted beneath.
  under: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
});
