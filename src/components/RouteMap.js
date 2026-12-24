import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_DEFAULT } from 'react-native-maps';
import { mapLookFor } from './DayMap';
import { useTheme, themedStyles } from '../context/ThemeContext';

const HEIGHT = 220;
const EDGE = { top: 44, right: 44, bottom: 44, left: 44 };

/** A numbered pin; its view is drawn once, then frozen (Android draws custom pins as images). */
function StopPin({ stop, n, color }) {
  const styles = useStyles();
  const [track, setTrack] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setTrack(false), 600);
    return () => clearTimeout(t);
  }, []);
  return (
    <Marker
      coordinate={{ latitude: stop.latitude, longitude: stop.longitude }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={track}
      tappable={false}
    >
      <View style={[styles.pin, color && { backgroundColor: color }]}>
        <Text style={styles.pinText}>{n}</Text>
      </View>
    </Marker>
  );
}

/**
 * A route, to look at: its places as numbered pins joined in order, framed
 * to fit. A trip's stops, or one day's places. Not draggable (it sits inside
 * a scrolling page). Places without coordinates are left out (their numbers
 * stay); nothing shows with none.
 *
 * @param {Array<{ id, name, latitude, longitude, color? }>} stops  in visiting order
 * @param {number} [height]
 */
export default function RouteMap({ stops, height = HEIGHT }) {
  const styles = useStyles();
  const { isDark } = useTheme();
  const mapRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [ready, setReady] = useState(false);

  const located = useMemo(
    () => (stops || []).map((s, i) => ({ ...s, n: i + 1 }))
      .filter((s) => Number.isFinite(s.latitude) && Number.isFinite(s.longitude)),
    [stops]
  );
  const coords = useMemo(() => located.map((s) => ({ latitude: s.latitude, longitude: s.longitude })), [located]);

  useEffect(() => {
    if (!ready || !mapRef.current || !coords.length) return;
    if (coords.length === 1) {
      mapRef.current.animateToRegion({ ...coords[0], latitudeDelta: 0.05, longitudeDelta: 0.05 }, 0);
    } else {
      mapRef.current.fitToCoordinates(coords, { edgePadding: EDGE, animated: false });
    }
  }, [ready, coords]);

  if (!located.length) return null;

  return (
    <View style={[styles.wrap, { height }]} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      {width > 0 && (
        <MapView
          ref={mapRef}
          provider={PROVIDER_DEFAULT}
          style={{ width, height }}
          initialRegion={{ ...coords[0], latitudeDelta: 2, longitudeDelta: 2 }}
          onMapReady={() => setReady(true)}
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          showsPointsOfInterest={false}
          showsCompass={false}
          {...mapLookFor(isDark)}
        >
          {coords.length > 1 && (
            <Polyline
              coordinates={coords}
              strokeColor={isDark ? 'rgba(201,214,226,0.85)' : 'rgba(29,43,54,0.8)'}
              strokeWidth={2}
              lineDashPattern={[1, 6]}
              lineCap="round"
            />
          )}
          {located.map((s) => <StopPin key={s.id} stop={s} n={s.n} color={s.color} />)}
        </MapView>
      )}
    </View>
  );
}

const useStyles = themedStyles((COLORS) => StyleSheet.create({
  wrap: { borderRadius: 20, overflow: 'hidden', backgroundColor: COLORS.sand },
  pin: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  pinText: { fontSize: 12, fontFamily: 'Poppins_700Bold', color: '#FFFFFF', includeFontPadding: false },
}));
