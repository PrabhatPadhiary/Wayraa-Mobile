import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, BackHandler, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
  Extrapolation,
  Easing,
  useReducedMotion,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

const ROW_H = 56;
const GAP = 6; // between the switch and the dropdown

/**
 * A dropdown of a trip's stops, opened from a "… in Bengaluru ▾" switch: a
 * centred card just under the switch (above it when there's no room below),
 * fading in with a small settle. The stops are numbered like the
 * Destinations card, each with its saved count, the current one ticked.
 * Closing (tap outside, a pick, Android back) fades it away. Used by Saved
 * spots on the trip page and by Explore while adding to a trip.
 *
 * Render it last in the screen's root view (it covers the screen). The
 * switch stays visible above or below it.
 *
 * @param {{x,y,w,h}|null} anchor  the switch, measured in window; null = closed
 * @param {string} title           small heading, e.g. "SAVED SPOTS IN"
 * @param {Array<{ id, name, count }>} stops   in route order
 * @param {string} currentId
 * @param {(stop) => void} onPick  right away; the menu then closes itself
 * @param {() => void} onClose     once it has closed: clear `anchor`
 */
export default function StopMenu({ anchor, ...rest }) {
  // Kept a beat after `anchor` clears, while it fades out.
  const [shown, setShown] = useState(anchor);
  useEffect(() => {
    if (anchor) { setShown(anchor); return undefined; }
    const t = setTimeout(() => setShown(null), 90);
    return () => clearTimeout(t);
  }, [anchor]);
  if (!shown) return null;
  return <StopMenuCard key={`${shown.x},${shown.y}`} anchor={shown} open={!!anchor} {...rest} />;
}

function StopMenuCard({ anchor, open, title, stops, currentId, onPick, onClose }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { width: winW, height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  const closing = useRef(false);

  // A plain dropdown: centred, with even margins, just under the switch (so
  // it never covers what's above it); above the switch when there's no room.
  const W = winW - SIZES.spacing_base * 2;
  const left = SIZES.spacing_base;
  const H = (title ? 18 + SIZES.spacing_sm : 0) + stops.length * ROW_H + SIZES.spacing_sm * 2;
  const below = anchor.y + anchor.h + GAP;
  const fitsBelow = below + H <= winH - insets.bottom - SIZES.spacing_base;
  const top = fitsBelow ? below : Math.max(insets.top + SIZES.spacing_sm, anchor.y - GAP - H);

  // Opens with a calm ease-out (no spring), closes a little quicker.
  useEffect(() => {
    p.value = withTiming(1, { duration: reduced ? 140 : 220, easing: Easing.out(Easing.cubic) });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = (then) => {
    if (closing.current) return;
    closing.current = true;
    then?.();
    p.value = withTiming(0, { duration: reduced ? 120 : 160, easing: Easing.out(Easing.quad) }, (done) => {
      if (done) scheduleOnRN(onClose);
    });
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Only opacity and a small move (no size animating: that was the jitter).
  const cardStyle = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [
      { translateY: interpolate(p.value, [0, 1], [fitsBelow ? -6 : 6, 0], Extrapolation.CLAMP) },
      { scale: interpolate(p.value, [0, 1], [0.98, 1], Extrapolation.CLAMP) },
    ],
  }));

  return (
    <View style={styles.layer} pointerEvents={open ? 'auto' : 'none'}>
      <Pressable style={styles.backdrop} onPress={() => close()} accessibilityLabel="Close" />
      <Reanimated.View
        style={[
          styles.menu,
          { left, top, width: W, transformOrigin: fitsBelow ? 'top' : 'bottom' },
          cardStyle,
        ]}
      >
        {!!title && <Text style={styles.title}>{title}</Text>}
        {stops.map((st, i) => {
          const current = st.id === currentId;
          return (
            <TouchableOpacity
              key={st.id}
              style={[styles.row, current && styles.rowOn]}
              onPress={() => close(() => onPick(st))}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: current }}
              accessibilityLabel={`Stop ${i + 1}, ${st.name}, ${st.count} saved`}
            >
              <View style={[styles.dot, current && styles.dotOn]}>
                <Text style={styles.dotText}>{i + 1}</Text>
              </View>
              <View style={styles.text}>
                <Text style={[styles.name, current && styles.nameOn]} numberOfLines={1}>
                  {(st.name || '').split(',')[0]}
                </Text>
                <Text style={styles.meta}>{st.count ? `${st.count} saved` : 'Nothing saved yet'}</Text>
              </View>
              {current && <Ionicons name="checkmark" size={20} color={COLORS.accentText} />}
            </TouchableOpacity>
          );
        })}
      </Reanimated.View>
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    elevation: 50,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  menu: {
    position: 'absolute',
    paddingVertical: SIZES.spacing_sm,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: isDark ? 0.4 : 0.16,
    shadowRadius: 20,
    elevation: 12,
  },
  title: {
    height: 18,
    fontSize: 10,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1.2,
    color: COLORS.textMuted,
    paddingHorizontal: SIZES.spacing_base,
    includeFontPadding: false,
  },
  row: {
    height: ROW_H - 4,
    marginVertical: 2,
    marginHorizontal: SIZES.spacing_sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_sm,
    borderRadius: 12,
  },
  rowOn: {
    backgroundColor: isDark ? '#3A2119' : '#FEF6F4',
  },
  dot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primaryLight,
  },
  dotOn: {
    backgroundColor: COLORS.accent,
  },
  dotText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  nameOn: {
    fontFamily: 'Poppins_600SemiBold',
  },
  meta: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
}));
