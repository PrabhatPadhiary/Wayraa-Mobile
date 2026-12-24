import React, { useRef, useState, useEffect } from 'react';
import { View, Text, StyleSheet, Linking, Platform } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_DEFAULT } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { distanceKm, ITINERARY_CATEGORY, travelBetween, formatDuration } from '../utils/itinerary';

/*
 * The Itinerary's map: full screen behind the plan's bottom sheet. The day's
 * stops as name pills joined by thin dark dotted arcs, and saved-but-unplanned
 * spots nearby as faded pins. A tapped stop's legs (from the stop before, to
 * the one after) stay dark and show how long they take; the rest fade.
 *
 * Stops: [{ id, n, title, latitude, longitude, color }] in visiting order.
 * Extras: [{ id, title, latitude, longitude, place }] (unplanned spots).
 * Area: { latitude, longitude } to show when there's nothing to pin.
 */

// Muted map look so the coloured pins stand out (Android / Google Maps; iOS
// uses Apple's muted map type instead).
const MUTED_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#F1F4F7' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#7B8C94' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#D6E1EB' }] },
];
// Dark mode: the same muted map at night.
export const MUTED_STYLE_DARK = [
  { elementType: 'geometry', stylers: [{ color: '#18222B' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8594A1' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0E151B' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#26333F' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0B1A26' }] },
];
export const mapLookFor = (isDark) => (Platform.OS === 'ios'
  ? { mapType: 'mutedStandard', userInterfaceStyle: isDark ? 'dark' : 'light' }
  : { customMapStyle: isDark ? MUTED_STYLE_DARK : MUTED_STYLE });

// The route: thin dark dots (round caps on near-zero dashes draw dots).
const ROUTE = 'rgba(29,43,54,0.85)';
const ROUTE_FADED = 'rgba(29,43,54,0.3)';
const ROUTE_DARK = 'rgba(201,214,226,0.85)';
const ROUTE_FADED_DARK = 'rgba(201,214,226,0.3)';
const ROUTE_DOTS = Platform.OS === 'ios' ? [0.1, 6] : [2, 6];

const coord = (p) => ({ latitude: p.latitude, longitude: p.longitude });

/**
 * A gentle curve from a to b (quadratic bezier bowed to one side), so legs
 * read as "travel between stops" rather than a ruler-straight road.
 */
function arc(a, b, bend = 0.18, steps = 24) {
  const k = Math.cos((((a.latitude + b.latitude) / 2) * Math.PI) / 180) || 1;
  // Work in a roughly square space (longitude shrinks away from the equator).
  const ax = a.longitude * k, ay = a.latitude;
  const bx = b.longitude * k, by = b.latitude;
  const dx = bx - ax, dy = by - ay;
  if (!dx && !dy) return [coord(a)];
  const cx = (ax + bx) / 2 - dy * bend;
  const cy = (ay + by) / 2 + dx * bend;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    const x = u * u * ax + 2 * u * t * cx + t * t * bx;
    const y = u * u * ay + 2 * u * t * cy + t * t * by;
    pts.push({ latitude: y, longitude: x / k });
  }
  return pts;
}

/** Frame the stops (else the extras, else the area). */
function frame(map, { stops, extras, area, padding }) {
  if (!map) return;
  const pts = (stops.length ? stops : extras).map(coord);
  if (pts.length > 1) {
    map.fitToCoordinates(pts, { edgePadding: padding, animated: true });
  } else if (pts.length === 1) {
    map.animateToRegion({ ...pts[0], latitudeDelta: 0.025, longitudeDelta: 0.025 }, 300);
  } else if (area) {
    map.animateToRegion({ ...coord(area), latitudeDelta: 0.12, longitudeDelta: 0.12 }, 300);
  }
}

export function openDirections(stops) {
  if (!stops.length) return;
  const pt = (s) => `${s.latitude},${s.longitude}`;
  const first = stops[0];
  const last = stops[stops.length - 1];
  const middle = stops.slice(1, -1).map(pt).join('|');
  const url = `https://www.google.com/maps/dir/?api=1&origin=${pt(first)}&destination=${pt(last)}`
    + `${middle ? `&waypoints=${encodeURIComponent(middle)}` : ''}&travelmode=walking`;
  Linking.openURL(url).catch(() => {});
}

/** Stops this close (km) share one pin, e.g. "1·3" for back at the hotel. */
const SAME_SPOT_KM = 0.08;

/** Group stops that sit on the same spot, so none hides under another. */
export function groupStops(stops) {
  const groups = [];
  stops.forEach((s) => {
    const g = groups.find((x) => (distanceKm(x.stops[0], s) ?? 1) < SAME_SPOT_KM);
    if (g) g.stops.push(s);
    else groups.push({ stops: [s] });
  });
  return groups;
}

/** A place name short enough for a map pill: "Lalbagh Botanical…" */
export function shortName(title, max = 18) {
  const t = String(title || '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > 8 ? cut.slice(0, space) : cut).replace(/[\s,·-]+$/, '')}…`;
}

const PILL_H = 30;
const DOT = 28;
const pillWidth = (label) => 44 + label.length * 6.6;

/**
 * Which pins get a name pill and which stay a small icon dot, so names never
 * overlap: the selected pin first, then the day's stops in order. Uses the
 * map's visible region and size to place pins on screen.
 */
function pickLabels(groups, selectedId, region, size) {
  const labelled = new Set();
  if (!region || !size.width) {
    groups.forEach((g) => labelled.add(g.key));
    return labelled;
  }
  const toScreen = (p) => ({
    x: ((p.longitude - (region.longitude - region.longitudeDelta / 2)) / region.longitudeDelta) * size.width,
    y: (((region.latitude + region.latitudeDelta / 2) - p.latitude) / region.latitudeDelta) * size.height,
  });
  const boxes = groups.map((g) => ({ g, ...toScreen(g.stops[0]) }));
  const hit = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;
  const placed = [];
  const order = [...boxes].sort((a, b) => {
    const sa = a.g.stops.some((x) => x.id === selectedId) ? 0 : 1;
    const sb = b.g.stops.some((x) => x.id === selectedId) ? 0 : 1;
    return sa - sb;
  });
  order.forEach((b) => {
    const label = { x: b.x, y: b.y, w: pillWidth(b.g.label) + 6, h: PILL_H + 4 };
    const clear = placed.every((o) => !hit(label, o))
      && boxes.every((o) => o === b || !hit(label, { x: o.x, y: o.y, w: DOT, h: DOT }));
    if (clear) {
      labelled.add(b.g.key);
      placed.push(label);
    }
  });
  return labelled;
}

/**
 * A marker that keeps its identity when its look changes (remounting one
 * mid-tap swallowed the tap), and redraws for a moment after each change
 * (Android draws a custom marker once, as a picture).
 */
function LiveMarker({ look, children, ...props }) {
  const [track, setTrack] = useState(true);
  useEffect(() => {
    setTrack(true);
    const t = setTimeout(() => setTrack(false), 500);
    return () => clearTimeout(t);
  }, [look]);
  return (
    <Marker anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={track} {...props}>
      {children}
    </Marker>
  );
}

function Pins({ stops, extras, found, onPressStop, onPressExtra, onPressFound, selectedId, region, size }) {
  const styles = useStyles();
  const { colors: COLORS, isDark } = useTheme();
  const groups = groupStops(stops).map((g) => ({
    ...g,
    key: g.stops[0].id,
    label: shortName(g.stops[0].title),
    nums: g.stops.map((x) => x.n).join(','),
  }));
  const labelled = pickLabels(groups, selectedId, region, size);
  // A tapped stop: how long its legs take, halfway along each.
  const selectedIdx = stops.findIndex((x) => x.id === selectedId);
  const legTimes = selectedIdx < 0 ? [] : [selectedIdx - 1, selectedIdx]
    .filter((i) => i >= 0 && i + 1 < stops.length)
    .map((i) => {
      const a = stops[i], b = stops[i + 1];
      const t = travelBetween(a, b);
      const pts = arc(a, b);
      if (!t || t.mode === 'here' || pts.length < 2) return null;
      return {
        key: `t-${a.id}-${b.id}`,
        at: pts[Math.floor(pts.length / 2)],
        walk: t.mode === 'walk',
        text: formatDuration(t.minutes),
      };
    })
    .filter(Boolean);
  return (
    <>
      {stops.slice(1).map((s, i) => {
        const pts = arc(stops[i], s);
        if (pts.length < 2) return null;
        const near = selectedIdx >= 0 && (i === selectedIdx || i + 1 === selectedIdx);
        return (
          <Polyline
            key={`leg-${stops[i].id}-${s.id}`}
            coordinates={pts}
            strokeColor={selectedIdx < 0 || near ? (isDark ? ROUTE_DARK : ROUTE) : (isDark ? ROUTE_FADED_DARK : ROUTE_FADED)}
            strokeWidth={near ? 3.5 : 3}
            lineCap="round"
            lineDashPattern={ROUTE_DOTS}
          />
        );
      })}
      {legTimes.map((t) => (
        <LiveMarker key={t.key} look={t.text} coordinate={t.at} tappable={false} zIndex={6}>
          <View style={styles.legChip}>
            <Ionicons name={t.walk ? 'walk' : 'car'} size={11} color={COLORS.white} />
            <Text style={styles.legText}>{t.text}</Text>
          </View>
        </LiveMarker>
      ))}
      {extras.map((x) => {
        const on = selectedId === x.id;
        return (
          <LiveMarker
            key={`x-${x.id}`}
            look={on}
            coordinate={coord(x)}
            onPress={onPressExtra ? () => onPressExtra(x) : undefined}
            zIndex={on ? 10 : 1}
          >
            {on ? (
              <View style={[styles.pill, styles.pillOn]}>
                <Ionicons name="bookmark" size={13} color={COLORS.white} />
                <Text style={[styles.pillText, styles.pillTextOn]}>{shortName(x.title)}</Text>
              </View>
            ) : (
              <View style={styles.extraPin}>
                <Ionicons name="bookmark" size={10} color="#8A98A5" />
              </View>
            )}
          </LiveMarker>
        );
      })}
      {found.map((r) => {
        const on = selectedId === r.id;
        return (
          <LiveMarker
            key={`f-${r.id}`}
            look={on}
            coordinate={coord(r)}
            onPress={onPressFound ? () => onPressFound(r) : undefined}
            zIndex={on ? 10 : 1}
          >
            {on ? (
              <View style={[styles.pill, styles.pillOn]}>
                <Ionicons name={r.icon} size={13} color={COLORS.white} />
                <Text style={[styles.pillText, styles.pillTextOn]}>{shortName(r.title)}</Text>
              </View>
            ) : (
              <View style={styles.foundPin}>
                <Ionicons name={r.icon} size={12} color={COLORS.accentText} />
              </View>
            )}
          </LiveMarker>
        );
      })}
      {groups.map((g) => {
        const s = g.stops[0];
        const on = g.stops.some((x) => x.id === selectedId);
        const named = labelled.has(g.key);
        const cat = ITINERARY_CATEGORY[s.item?.category] || ITINERARY_CATEGORY.custom;
        return (
          <LiveMarker
            key={`s-${g.key}`}
            look={`${g.nums}-${g.label}-${on}-${named}`}
            coordinate={coord(s)}
            onPress={onPressStop ? () => onPressStop(s) : undefined}
            zIndex={on ? 10 : named ? 3 : 2}
          >
            {named ? (
              <View style={[styles.pill, on && styles.pillOn]}>
                <Text style={[styles.pillNum, on && styles.pillNumOn]}>{g.nums}</Text>
                <Ionicons name={cat.icon} size={13} color={on ? COLORS.white : cat.color} />
                <Text style={[styles.pillText, on && styles.pillTextOn]}>{g.label}</Text>
              </View>
            ) : (
              <View style={styles.dot}>
                <Ionicons name={cat.icon} size={13} color={cat.color} />
              </View>
            )}
          </LiveMarker>
        );
      })}
    </>
  );
}

/**
 * Full-screen, pannable map. Frames the stops in the part of the screen the
 * overlays leave open (`topInset` / `bottomInset`), and glides to the
 * selected pin when it changes.
 *
 * @param {number} topInset      space taken by the controls at the top
 * @param {number} bottomInset   space covered at the bottom
 * @param {(stop) => void} [onPressStop]
 * @param {(extra) => void} [onPressExtra]
 * @param {object[]} [found]      search results: { id, title, icon, latitude, longitude }
 * @param {(result) => void} [onPressFound]
 * @param {(region, byUser) => void} [onRegionChange]  after each move (byUser: panned/zoomed by hand)
 * @param {({latitude, longitude}) => void} [onLongPress]
 * @param {() => void} [onPressMap]  a tap on the map itself (not a pin)
 * @param {{latitude, longitude}|null} [spot]  a long-pressed point, shown as a dropped pin
 * @param {string|null} [selectedId]
 */
export function DayMapBackground({
  stops, extras = [], found = [], spot = null, area, topInset, bottomInset, selectedId,
  onPressStop, onPressExtra, onPressFound, onRegionChange, onLongPress, onPressMap,
}) {
  const styles = useStyles();
  const { colors: COLORS, isDark } = useTheme();
  const mapRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [region, setRegion] = useState(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // The map is the slowest part to build. Draw the screen first and the map
  // a moment later, so opening it doesn't stall.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    let timer;
    const frameId = requestAnimationFrame(() => { timer = setTimeout(() => setMounted(true), 0); });
    return () => { cancelAnimationFrame(frameId); clearTimeout(timer); };
  }, []);
  const signature = [...stops.map((s) => `${s.id}:${s.n}`), ...extras.map((x) => x.id), area?.latitude].join(',');

  // Re-frame when the stops change or the overlays move.
  useEffect(() => {
    if (!ready) return;
    frame(mapRef.current, {
      stops,
      extras,
      area,
      padding: { top: topInset + 40, right: 60, bottom: bottomInset + 30, left: 60 },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signature, bottomInset]);

  // Glide to the selected pin (keeping the zoom) if it's off to the side.
  useEffect(() => {
    if (!ready || !selectedId || !mapRef.current) return;
    const p = [...stops, ...extras, ...found].find((x) => x.id === selectedId);
    if (!p) return;
    if (region && size.height) {
      const pad = region.latitudeDelta * 0.12;
      const top = region.latitude + region.latitudeDelta / 2 - (topInset / size.height) * region.latitudeDelta - pad;
      const bottom = region.latitude - region.latitudeDelta / 2 + (bottomInset / size.height) * region.latitudeDelta + pad;
      const half = region.longitudeDelta / 2 - region.longitudeDelta * 0.1;
      const inView = p.latitude < top && p.latitude > bottom
        && Math.abs(p.longitude - region.longitude) < half;
      if (inView) return;
    }
    // Centre it in the open band between the top controls and the cards.
    const shift = region && size.height
      ? ((bottomInset - topInset) / 2 / size.height) * region.latitudeDelta
      : 0;
    mapRef.current.animateCamera({ center: { latitude: p.latitude - shift, longitude: p.longitude } }, { duration: 350 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, selectedId]);

  if (!mounted) return <View style={[StyleSheet.absoluteFill, styles.mapPlaceholder]} />;

  return (
    <MapView
      ref={mapRef}
      provider={PROVIDER_DEFAULT}
      style={StyleSheet.absoluteFill}
      onMapReady={() => setReady(true)}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      onRegionChangeComplete={(r, details) => {
        setRegion(r);
        onRegionChange?.(r, !!details?.isGesture);
      }}
      onLongPress={onLongPress ? (e) => onLongPress(e.nativeEvent.coordinate) : undefined}
      // iOS also reports a pin's tap here: those aren't taps on the map.
      onPress={onPressMap ? (e) => { if (e.nativeEvent.action !== 'marker-press') onPressMap(); } : undefined}
      showsUserLocation
      showsPointsOfInterest={false}
      showsCompass={false}
      toolbarEnabled={false}
      {...mapLookFor(isDark)}
    >
      <Pins
        stops={stops}
        extras={extras}
        found={found}
        selectedId={selectedId}
        region={region}
        size={size}
        onPressStop={onPressStop}
        onPressExtra={onPressExtra}
        onPressFound={onPressFound}
      />
      {spot && (
        <Marker coordinate={spot} anchor={{ x: 0.5, y: 1 }} centerOffset={{ x: 0, y: -14 }} tracksViewChanges={false} tappable={false} zIndex={0}>
          <Ionicons name="location" size={30} color={COLORS.accentText} />
        </Marker>
      )}
    </MapView>
  );
}

const pinShadow = {
  shadowColor: '#1D2B36',
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.22,
  shadowRadius: 4,
  elevation: 4,
};

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  mapPlaceholder: {
    backgroundColor: isDark ? '#1F2B36' : '#EDF0F2',
  },
  pill: {
    height: PILL_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: PILL_H / 2,
    backgroundColor: COLORS.surface,
    ...pinShadow,
  },
  pillOn: {
    backgroundColor: COLORS.accent,
    transform: [{ scale: 1.08 }],
  },
  pillNum: {
    fontSize: 11,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  pillNumOn: {
    color: 'rgba(255,255,255,0.8)',
  },
  pillText: {
    fontSize: 12,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  pillTextOn: {
    color: COLORS.white,
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    ...pinShadow,
  },
  foundPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    ...pinShadow,
  },
  legChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 11,
    backgroundColor: '#1D2B36',
    ...pinShadow,
  },
  legText: {
    fontSize: 11,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  extraPin: {
    width: 20,
    height: 20,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? 'rgba(31, 43, 54, 0.95)' : 'rgba(255,255,255,0.92)',
    borderWidth: 1.5,
    borderColor: isDark ? '#3A4A58' : '#B9C4CF',
  },
}));
