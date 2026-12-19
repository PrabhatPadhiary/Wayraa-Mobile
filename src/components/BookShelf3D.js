import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { GLView } from 'expo-gl';
import * as THREE from 'three';
import { GestureDetector, usePanGesture, useTapGesture, useLongPressGesture, useCompetingGestures } from 'react-native-gesture-handler';
import { createRenderer, disposeScene } from '../three/glRenderer';
import { makeBook, dressBook, undressBook, addLights, setBookNight, BOOK } from '../three/bookModel';
import { bookArt, forgetArt, CoverPrinter, setCoverOrder, holdCovers, nudgeCovers } from '../three/bookTextures';
import { useTheme } from '../context/ThemeContext';

/**
 * expo-gl's GLView, but a GL that isn't there (expo-gl's "GL is currently
 * not available") goes to `onFail` instead of a red screen: GLView throws
 * it before onContextCreate, where our own try/catch can't see it.
 */
class SafeGLView extends GLView {
  constructor(props) {
    super(props);
    const create = this._onSurfaceCreate;
    this._onSurfaceCreate = (e) => {
      try {
        create(e);
      } catch (err) {
        this.props.onFail?.(err);
      }
    };
  }
}

// The camera: straight in front of the books.
const FOV = 30;
const CAM = new THREE.Vector3(0, 0.05, 5.7);
const LOOK = new THREE.Vector3(0, -0.2, 0);
// Spacing between books, in book units.
const GAP = 1.78;
const SIDE_GAP = 1.4;
// Books this far from the middle get their cover art.
const DRESS_AHEAD = 2;
// Books further than this from the middle give their cover art back (it's
// drawn again if you come back): a cover is ~3.5 MB, and a shelf of 50
// trips swiped end to end would otherwise keep them all.
const KEEP_NEAR = 4;
// The scene is cleared to the page background (frost, or night slate in
// dark mode), so the books stand on the page.

/**
 * Where book `d` places from the middle sits: the middle one faces you;
 * the ones beside it are a little smaller and set back, peeking in from
 * the sides.
 */
function place(group, d) {
  const ad = Math.abs(d);
  const s = d < 0 ? -1 : 1;
  group.position.x = s * (ad < 1 ? ad * GAP : GAP + (ad - 1) * SIDE_GAP);
  group.position.z = -Math.min(ad, 2) * 0.9;
  group.rotation.y = 0;
  const k = 1 - Math.min(ad, 1) * 0.12;
  group.scale.set(k, k, k);
  group.visible = ad < 4;
}

/**
 * The Memories shelf in real 3D: one book per finished trip, facing you,
 * each with a big soft shadow behind it. Swipe sideways along the shelf; tap
 * the middle book to open it (`onOpen(index, rect)`, `rect` where its cover
 * is in this view, for the story to grow out of), or another to bring it to the
 * middle; hold a book for its menu.
 *
 * Draws only while something moves. `onFail` (no WebGL 2, say) lets the
 * caller fall back to the flat shelf. `lifted`: a book that's off the
 * shelf (open), not drawn. `goToRef.current(i)` slides the shelf to book `i`
 * (the year chips under it).
 */
export default function BookShelf3D({ entries, photoFor, height = 380, lifted = -1, onOpen, onMenu, onMiddle, onFail, onDrawn, goToRef }) {
  const [size, setSize] = useState(null); // view size, in points
  const s = useRef({
    scene: null, camera: null, renderer: null, gl: null, books: [],
    x: 0, v: 0, target: 0, dragging: false, from: 0, raf: null, mid: 0, dressed: new Map(),
  }).current;
  const props = useRef({});
  props.current = { entries, photoFor, onOpen, onMenu, onMiddle, lifted, onFail, onDrawn };
  const { colors: { backgroundWarm: bg }, isDark } = useTheme();
  const bgRef = useRef(bg);
  bgRef.current = bg;
  const darkRef = useRef(isDark);
  darkRef.current = isDark;

  const draw = useCallback(() => {
    if (!s.renderer) return;
    s.books.forEach((b, i) => {
      place(b.group, i - s.x);
      if (i === props.current.lifted) b.group.visible = false;
    });
    s.renderer.render(s.scene, s.camera);
    s.gl.endFrameEXP();
    // The first frame is on screen: the graphics driver took it.
    if (!s.drawn) {
      s.drawn = true;
      props.current.onDrawn?.();
    }
  }, [s]);

  // Cover art for the books near the middle.
  const dressNear = useCallback(() => {
    const { entries: list, photoFor: photo } = props.current;
    const mid = Math.round(s.x);
    for (let i = Math.max(0, mid - DRESS_AHEAD); i <= Math.min(list.length - 1, mid + DRESS_AHEAD); i += 1) {
      const trip = list[i]?.trip;
      const book = s.books[i];
      if (!trip || !book) continue;
      // Drawn already with this photo? (A trip's story photo can arrive
      // after its cover was drawn: then it's drawn again, to match the
      // flat shelf and the open book.)
      const uri = photo(trip) || '';
      if (s.dressed.get(book.key) === uri) continue;
      s.dressed.set(book.key, uri);
      bookArt(trip, i, uri || null)
        .then((art) => {
          // Gone, or a newer photo asked for since.
          if (!s.books.includes(book) || s.failed || s.dressed.get(book.key) !== uri) return;
          try {
            dressBook(book.group, art);
          } catch (e) {
            fail(e);
            return;
          }
          kick();
        })
        .catch(() => { if (s.dressed.get(book.key) === uri) s.dressed.delete(book.key); });
    }
    // Books left far behind give their covers back.
    s.books.forEach((book, i) => {
      if (Math.abs(i - mid) <= KEEP_NEAR || !s.dressed.has(book.key)) return;
      const trip = list[i]?.trip;
      const uri = s.dressed.get(book.key);
      s.dressed.delete(book.key);
      if (trip) forgetArt(trip, i, uri || null);
      try {
        undressBook(book.group);
      } catch (e) {
        fail(e);
      }
    });
    // The shelf moved: covers for books left behind can be dropped.
    nudgeCovers();
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps

  // Something in the drawing failed (a graphics driver that won't do what
  // three.js asks, say): stop for good and let the caller show the flat
  // shelf. Uncaught, it would close the app.
  const fail = useCallback((e) => {
    if (s.failed) return;
    s.failed = true;
    if (s.raf) cancelAnimationFrame(s.raf);
    s.raf = null;
    holdCovers(false);
    props.current.onFail?.(e);
  }, [s]);

  // One frame of the slide toward `target` (a soft spring), then the next
  // while it's still moving.
  const step = useCallback(() => {
    s.raf = null;
    if (!s.renderer || s.failed) return;
    try {
      frame();
    } catch (e) {
      fail(e);
    }
  }, [s, fail]); // eslint-disable-line react-hooks/exhaustive-deps

  const frame = () => {
    if (!s.dragging) {
      const dt = 1 / 60;
      const k = 140;
      const c = 2 * Math.sqrt(k) * 0.92;
      s.v += (k * (s.target - s.x) - c * s.v) * dt;
      s.x += s.v * dt;
      if (Math.abs(s.target - s.x) < 0.0008 && Math.abs(s.v) < 0.002) {
        s.x = s.target;
        s.v = 0;
      }
    }
    draw();
    const mid = Math.max(0, Math.min(props.current.entries.length - 1, Math.round(s.x)));
    if (mid !== s.mid) {
      s.mid = mid;
      props.current.onMiddle?.(mid);
      dressNear();
    }
    const moving = s.dragging || s.x !== s.target;
    if (moving) s.raf = requestAnimationFrame(step);
    // No new cover is drawn while the shelf moves (see holdCovers).
    if (moving !== !!s.moving) {
      s.moving = moving;
      holdCovers(moving);
    }
  };

  const kick = useCallback(() => {
    if (!s.raf && !s.failed) s.raf = requestAnimationFrame(step);
  }, [s, step]);

  // Books for the trips: rebuilt when the list changes (a trip deleted).
  const keys = entries.map((e) => `${e.trip.id}:${e.trip.name}`).join('|');
  const build = useCallback(() => {
    if (!s.scene || s.failed) return;
    try {
      buildBooks();
    } catch (e) {
      fail(e);
    }
  }, [s, fail]); // eslint-disable-line react-hooks/exhaustive-deps

  const buildBooks = () => {
    s.books.forEach((b) => {
      s.scene.remove(b.group);
      disposeScene(b.group);
    });
    s.dressed.clear();
    s.books = props.current.entries.map((e, i) => {
      const book = makeBook(i);
      setBookNight(book.group, darkRef.current);
      book.key = `${e.trip.id}:${i}`;
      book.group.userData.index = i;
      book.hit.forEach((m) => { m.userData.index = i; });
      s.scene.add(book.group);
      return book;
    });
    const last = Math.max(0, s.books.length - 1);
    s.target = Math.min(s.target, last);
    s.x = Math.min(s.x, last);
    dressNear();
    kick();
  };
  useEffect(() => { build(); }, [keys]); // eslint-disable-line react-hooks/exhaustive-deps
  // New cover photos (the stories loaded): redraw the books that changed.
  useEffect(() => { dressNear(); }, [photoFor]); // eslint-disable-line react-hooks/exhaustive-deps

  const onContextCreate = useCallback((gl) => {
    try {
      const { renderer, width, height: h } = createRenderer(gl, { clear: new THREE.Color(bgRef.current), alpha: 1 });
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(FOV, width / h, 0.1, 100);
      camera.position.copy(CAM);
      camera.lookAt(LOOK);
      addLights(scene);
      Object.assign(s, { scene, camera, renderer, gl });
      build();
    } catch (e) {
      fail(e);
    }
  }, [s, build, fail]);

  // Light/dark switched: clear to the new page colour and draw again.
  useEffect(() => {
    if (!s.renderer) return;
    s.renderer.setClearColor(new THREE.Color(bg), 1);
    s.books.forEach((b) => setBookNight(b.group, isDark));
    draw();
  }, [bg, isDark, s, draw]);

  // Covers are drawn nearest first: the book you're heading to, then the
  // ones beside it. A book swiped well past isn't drawn now (it is again
  // when you come back), and nor is a cover that asked for an old photo.
  useEffect(() => {
    setCoverOrder((job) => {
      const i = job.tint;
      const book = s.books[i];
      if (!book || book.key !== `${job.trip.id}:${i}`) return null;
      if (s.dressed.get(book.key) !== (job.photoUri || '')) return null;
      const d = Math.abs(i - s.target);
      return d > DRESS_AHEAD + 1 ? null : d;
    });
    return () => {
      setCoverOrder(null);
      holdCovers(false);
    };
  }, [s]);

  useEffect(() => () => {
    if (s.raf) cancelAnimationFrame(s.raf);
    s.raf = null;
    if (s.scene) disposeScene(s.scene);
    s.renderer?.dispose?.();
    s.renderer = null;
  }, [s]);

  // Screen points per book step, for following the finger.
  const perBook = size ? (size.height / (2 * CAM.z * Math.tan((FOV * Math.PI) / 360))) * GAP : 120;
  const clampTo = (v) => Math.max(0, Math.min(Math.max(0, s.books.length - 1), v));

  /** The book under a point in the view, or -1. */
  const bookAt = (x, y) => {
    if (!s.camera || !size) return -1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1), s.camera);
    const hits = ray.intersectObjects(s.books.filter((b) => b.group.visible).flatMap((b) => b.hit), false);
    return hits.length ? hits[0].object.userData.index : -1;
  };

  /** Where book `i`'s cover is in this view (points), or null. */
  const rectOf = (i) => {
    const book = s.books[i];
    if (!book || !s.camera || !size) return null;
    book.group.updateMatrixWorld(true);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
      const v = book.group.localToWorld(new THREE.Vector3((sx * BOOK.W) / 2, (sy * BOOK.H) / 2, 0)).project(s.camera);
      const px = ((v.x + 1) / 2) * size.width;
      const py = ((1 - v.y) / 2) * size.height;
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    });
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  };
  const open = (i) => props.current.onOpen?.(i, rectOf(i));

  // A book put back on the shelf (or taken off it): draw again. More than
  // once: a frame drawn while the story's screen is going away can be lost,
  // and the book would stay missing until the shelf next moved.
  useEffect(() => {
    kick();
    const timers = [80, 250, 600].map((ms) => setTimeout(kick, ms));
    return () => timers.forEach(clearTimeout);
  }, [lifted]); // eslint-disable-line react-hooks/exhaustive-deps

  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-10, 10],
    failOffsetY: [-14, 14],
    onActivate: () => {
      s.dragging = true;
      s.from = s.x;
      s.v = 0;
      kick();
    },
    onUpdate: (e) => {
      const last = Math.max(0, s.books.length - 1);
      s.x = Math.max(-0.35, Math.min(last + 0.35, s.from - e.translationX / perBook));
    },
    onDeactivate: (e) => {
      s.dragging = false;
      const thrown = s.x - (e.velocityX / perBook) * 0.22;
      const from = Math.round(s.from);
      s.target = clampTo(Math.max(from - 4, Math.min(from + 4, Math.round(thrown))));
      s.v = -e.velocityX / perBook;
      kick();
    },
  });
  const tap = useTapGesture({
    runOnJS: true,
    // A finger that moves isn't a tap: scrolling the page with a finger on
    // a book mustn't open it.
    maxDistance: 10,
    onActivate: (e) => {
      const i = bookAt(e.x, e.y);
      if (i < 0) return;
      if (i === Math.round(s.x) && Math.abs(s.x - s.target) < 0.05) open(i);
      else {
        s.target = i;
        kick();
      }
    },
  });
  const hold = useLongPressGesture({
    runOnJS: true,
    minDuration: 400,
    onActivate: (e) => {
      const i = bookAt(e.x, e.y);
      if (i >= 0) props.current.onMenu?.(i);
    },
  });
  const gesture = useCompetingGestures(pan, hold, tap);

  /** Slide to a book (the caption's buttons, accessibility). */
  useEffect(() => {
    s.goTo = (i) => {
      s.target = clampTo(i);
      kick();
    };
    if (goToRef) goToRef.current = s.goTo;
  });

  return (
    <View
      style={[styles.wrap, { height }]}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Shelf of trip books"
      accessibilityHint="Swipe up or down to move along the shelf, double tap to open the book"
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
      onAccessibilityAction={(e) => {
        const name = e.nativeEvent.actionName;
        if (name === 'increment') s.goTo?.(Math.round(s.target) + 1);
        if (name === 'decrement') s.goTo?.(Math.round(s.target) - 1);
        if (name === 'activate') open(Math.round(s.target));
      }}
    >
      {/* Draws the books' covers for their pictures, hidden under the GL view. */}
      <CoverPrinter />
      <GestureDetector gesture={gesture}>
        <View style={styles.fill} collapsable={false}>
          <SafeGLView style={[styles.fill, { backgroundColor: bg }]} onContextCreate={onContextCreate} onFail={onFail} msaaSamples={4} />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
  },
  fill: {
    flex: 1,
  },
});
