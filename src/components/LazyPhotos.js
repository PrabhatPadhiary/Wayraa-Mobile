import React, {
  createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState,
} from 'react';
import { View, Dimensions } from 'react-native';
import Image from './PlaceImage';

/**
 * Photos that load only once they're on screen. Each Google photo is a paid
 * request, and a ScrollView builds everything inside it at once, so a long
 * list would pay for photos nobody scrolls to.
 *
 *   const area = useRef(null);
 *   <LazyPhotoArea ref={area}>
 *     <ScrollView onScroll={() => area.current?.check()} …>
 *       <LazyPhoto uri={…} style={…} />
 *
 * A list that scrolls inside the page gets its own area with `clip`, so rows
 * hidden below its edge count as off screen. Outside any area, a LazyPhoto
 * loads straight away.
 */
const AreaContext = createContext(null);

// Photos this far past the edge load too, so they're ready as they arrive.
const AHEAD = 60;
const CHECK_EVERY = 120; // ms between checks while scrolling

// Loaded since the app opened: shown at once when their row is built again.
const loaded = new Set();

export const LazyPhotoArea = forwardRef(function LazyPhotoArea({ clip = false, style, children }, ref) {
  const parent = useContext(AreaContext);
  const box = useRef(null);
  const photos = useRef(new Set());
  const inner = useRef(new Set());
  const timer = useRef(null);

  const run = useCallback(() => {
    inner.current.forEach((check) => check());
    if (!photos.current.size) return;
    const { width, height } = Dimensions.get('window');
    const testAll = (edges) => photos.current.forEach((test) => test(edges));
    if (!clip) {
      testAll({ left: -AHEAD, top: -AHEAD, right: width + AHEAD, bottom: height + AHEAD });
      return;
    }
    box.current?.measureInWindow((x, y, w, h) => testAll({
      left: Math.max(0, x),
      top: Math.max(0, y),
      right: Math.min(width, x + w),
      bottom: Math.min(height, y + h),
    }));
  }, [clip]);

  // Runs shortly after the first call, so a burst of them is one check, and
  // the last position is always looked at.
  const check = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      run();
    }, CHECK_EVERY);
  }, [run]);
  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => parent?.addInner(check), [parent, check]);
  useImperativeHandle(ref, () => ({ check }), [check]);

  const value = useMemo(() => ({
    add: (test) => {
      photos.current.add(test);
      check();
      return () => { photos.current.delete(test); };
    },
    addInner: (fn) => {
      inner.current.add(fn);
      return () => { inner.current.delete(fn); };
    },
  }), [check]);

  return (
    <AreaContext.Provider value={value}>
      <View ref={box} style={style} onLayout={check} collapsable={false}>{children}</View>
    </AreaContext.Provider>
  );
});

/**
 * @param {string} uri
 * @param {object} style      size and shape (give it a background: it shows until the photo loads)
 * @param {() => void} [onError]
 * @param {number} [transition]
 */
export function LazyPhoto({ uri, style, onError, transition = 200 }) {
  const area = useContext(AreaContext);
  const box = useRef(null);
  const [shownUri, setShownUri] = useState(null);
  const show = !area || shownUri === uri || loaded.has(uri);

  useEffect(() => {
    if (show) return undefined;
    return area.add((edges) => {
      box.current?.measureInWindow((x, y, w, h) => {
        if (!w || !h) return;
        if (x < edges.right && x + w > edges.left && y < edges.bottom && y + h > edges.top) setShownUri(uri);
      });
    });
  }, [area, show, uri]);

  return (
    <View ref={box} style={[style, { overflow: 'hidden' }]} collapsable={false}>
      {show && (
        <Image
          source={{ uri }}
          style={{ width: '100%', height: '100%' }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={transition}
          onLoad={() => loaded.add(uri)}
          onError={onError}
        />
      )}
    </View>
  );
}
