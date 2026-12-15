import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { bookColor } from './MemoryPage';
import { placeName } from './TripBoardingPass';
import { isPlacePhoto, loadPlacePhoto, peekPlacePhoto } from '../services/placePhotoStore';

/**
 * The cover of a trip's book on the Memories shelf: the photo to the edges
 * (a little darker at the top and bottom for the words), "Memories of …"
 * in italic, the trip's name large in serif, the dates at the foot, and a
 * white binding down the spine side.
 *
 * Plain views, so it's drawn the same everywhere: the 3D shelf takes a
 * picture of it for the book (three/bookTextures), and the story shows it
 * as it is.
 *
 * Laid out on a COVER_W × COVER_H design, scaled to `width`.
 * `onReady` once the photo has loaded (or failed, or there's none).
 *
 * The photo is React Native's own Image, not expo-image: a picture is taken
 * of this view on a software canvas, which can't draw the GPU-only images
 * expo-image may make. Google photos still come only from memory
 * (services/placePhotoStore), as a data URI nothing saves to disk.
 */

// The design size (the book's proportions, 1.5 × 2.1).
export const COVER_W = 512;
export const COVER_H = 716;
// The white binding down the spine side, this wide.
export const BINDING = 56;

const SERIF = 'PlayfairDisplay_400Regular';
const SERIF_ITALIC = 'PlayfairDisplay_400Regular_Italic';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const yearOf = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? String(d.getUTCFullYear()) : '';
};

/** "28 Nov – 2 Dec" from a trip's dates. */
function shortDates(trip) {
  const s = new Date(trip.startDate);
  if (Number.isNaN(s.getTime())) return '';
  const e = trip.endDate ? new Date(trip.endDate) : null;
  const one = (d) => `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
  if (!e || Number.isNaN(e.getTime())) return one(s);
  return s.getUTCMonth() === e.getUTCMonth() ? `${s.getUTCDate()}–${one(e)}` : `${one(s)} – ${one(e)}`;
}

/** The photo as something React Native's Image can show (Google's from memory). */
function usePhotoSource(uri) {
  const google = isPlacePhoto(uri);
  const [loaded, setLoaded] = useState(null); // { uri, photo } | { uri, failed }
  useEffect(() => {
    if (!google || peekPlacePhoto(uri)) return undefined;
    let live = true;
    loadPlacePhoto(uri)
      .then((photo) => { if (live) setLoaded({ uri, photo }); })
      .catch(() => { if (live) setLoaded({ uri, failed: true }); });
    return () => { live = false; };
  }, [google, uri]);
  if (!uri) return { source: null, failed: false };
  if (!google) return { source: uri, failed: false };
  const photo = peekPlacePhoto(uri) || (loaded?.uri === uri ? loaded.photo : null);
  return { source: photo || null, failed: loaded?.uri === uri && !!loaded.failed };
}

export default function ShelfCover({ trip, tint, photoUri, width, onReady }) {
  const k = width / COVER_W;
  const height = Math.round(COVER_H * k);
  const { source, failed } = usePhotoSource(photoUri);
  const photo = !!source;

  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const told = useRef(false);
  const ready = () => {
    if (told.current) return;
    told.current = true;
    readyRef.current?.();
  };
  // Nothing to wait for: no photo, or it couldn't be had.
  useEffect(() => {
    if (!photoUri || failed) ready();
  }, [photoUri, failed]); // eslint-disable-line react-hooks/exhaustive-deps

  const place = placeName(trip) || '';
  const kicker = place && place.toLowerCase() !== (trip.name || '').toLowerCase() ? `Memories of ${place}` : 'Memories of';
  const when = [trip.startDate ? shortDates(trip) : null, yearOf(trip.startDate)].filter(Boolean).join(' ');
  const shadow = {
    textShadowColor: 'rgba(0,0,0,0.32)',
    textShadowOffset: { width: 0, height: 3 * k },
    textShadowRadius: 7 * k,
  };
  const small = { fontFamily: SERIF_ITALIC, fontSize: 26 * k, lineHeight: 34 * k, color: 'rgba(255,255,255,0.92)' };
  // The words sit between the binding and the fore edge, 35 in from each side.
  const words = { position: 'absolute', left: (BINDING + 35) * k, right: 35 * k };

  return (
    <View style={{ width, height, backgroundColor: bookColor(tint), overflow: 'hidden' }} collapsable={false}>
      {photo && (
        <Image
          source={{ uri: source }}
          style={styles.fill}
          resizeMode="cover"
          fadeDuration={0}
          onLoad={ready}
          onError={ready}
        />
      )}
      {photo && (
        <LinearGradient
          colors={['rgba(0,0,0,0.38)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.3)']}
          locations={[0, 0.4, 0.72, 1]}
          style={styles.fill}
        />
      )}

      <View style={[words, { top: 64 * k }]}>
        <Text style={[styles.center, small, shadow]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} allowFontScaling={false}>
          {kicker}
        </Text>
        <Text
          style={[styles.center, shadow, { fontFamily: SERIF, fontSize: 78 * k, lineHeight: 84 * k, color: '#FFFFFF', marginTop: 10 * k }]}
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.5}
          allowFontScaling={false}
        >
          {trip.name || ''}
        </Text>
      </View>
      {!!when && (
        <View style={[words, { bottom: 44 * k }]}>
          <Text style={[styles.center, small, shadow]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} allowFontScaling={false}>
            {when}
          </Text>
        </View>
      )}

      {/* The binding: a white strip down the spine side with a soft crease,
          and a faint shadow where it meets the cover. */}
      <View style={[styles.binding, { width: BINDING * k }]} />
      <Band x={0} w={14} k={k} colors={['rgba(0,0,0,0.10)', 'rgba(0,0,0,0)']} />
      <Band x={BINDING - 18} w={10} k={k} colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.09)']} />
      <Band x={BINDING - 8} w={8} k={k} colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.9)']} />
      <Band x={BINDING} w={16} k={k} colors={['rgba(0,0,0,0.22)', 'rgba(0,0,0,0)']} />
    </View>
  );
}

/** A soft left-to-right band down the cover's full height. */
function Band({ x, w, k, colors }) {
  return (
    <LinearGradient
      colors={colors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      style={{ position: 'absolute', top: 0, bottom: 0, left: x * k, width: w * k }}
    />
  );
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  binding: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#F6F5F1',
  },
  center: {
    textAlign: 'center',
    includeFontPadding: false,
  },
});
