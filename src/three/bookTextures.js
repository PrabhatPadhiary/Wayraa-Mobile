import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, PixelRatio, Platform } from 'react-native';
import * as THREE from 'three';
import { captureRef } from 'react-native-view-shot';
import { decode as decodeJpeg } from 'jpeg-js';
import ShelfCover, { COVER_W, COVER_H } from '../components/ShelfCover';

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
    printers.forEach((poke) => poke());
  }
  return cache.get(key);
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

/**
 * A raw capture ("width:height|" then base64 RGBA, Android's bitmap bytes)
 * as pixels. The covers are opaque, so the bitmap's premultiplied alpha
 * changes nothing.
 */
function parseRaw(data) {
  const head = /^(\d+):(\d+)\|/.exec(data);
  if (!head) throw new Error('Cover capture had no size');
  const width = Number(head[1]);
  const height = Number(head[2]);
  const pixels = decodeBase64(data, head[0].length);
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
    if (current.current || !alive.current) return;
    const j = queue.shift();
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
    if (j.taken) return;
    j.taken = true;
    // Two frames, so the words and the photo are on screen before the picture.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!ref.current || current.current !== j) {
        j.taken = false;
        return;
      }
      captureRef(ref, { format: RAW ? 'raw' : 'jpg', quality: 0.92, result: 'base64', width: COVER_W, height: COVER_H })
        .then((data) => j.resolve({ cover: RAW ? parseRaw(data) : parseJpeg(data) }))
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
