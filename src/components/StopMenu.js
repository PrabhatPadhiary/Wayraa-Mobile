import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, BackHandler, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  interpolate,
  interpolateColor,
  Extrapolation,
  Easing,
  useReducedMotion,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

const ROW_H = 56;
const PAD_X = 14; // card edge to the label, as the link sits on the page
const PAD_Y = 10;

/**
 * A dropdown of a trip's stops that grows out of its "… in Bengaluru ▾"
 * switch: the link becomes the card's title row (its chevron turns up), the
 * card grows from the link's top-left corner, and the stops fade in below,
 * numbered like the Destinations card, each with its saved count, the
 * current one ticked. Closing (tap outside, a pick, Android back) plays it
 * backwards into the link. Used by Saved spots on the trip page and by
 * Explore while adding to a trip, so the two work the same.
 *
 * Render it last in the screen's root view (it covers the screen), and hide
 * the real switch while `anchor` is set (it comes back as the menu closes).
 *
 * @param {{x,y,w,h}|null} anchor  the switch, measured in window; null = closed
 * @param {string} label           the switch's text ("in Bengaluru")
 * @param {object} labelStyle      the switch's text style, so the copy matches
 * @param {number} chevronSize
 * @param {string} title           small heading, e.g. "SAVED SPOTS IN"
 * @param {Array<{ id, name, count }>} stops   in route order
 * @param {string} currentId
 * @param {(stop) => void} onPick  right away; the menu then closes itself
 * @param {() => void} onClose     once it has closed: clear `anchor`
 */
export default function StopMenu({ anchor, ...rest }) {
  // Kept a beat after `anchor` clears, so the real switch is back before
  // this goes (never a frame with neither: no flicker).
  const [shown, setShown] = useState(anchor);
  useEffect(() => {
    if (anchor) { setShown(anchor); return undefined; }
    const t = setTimeout(() => setShown(null), 90);
    return () => clearTimeout(t);
  }, [anchor]);
  if (!shown) return null;
  return <StopMenuCard key={`${shown.x},${shown.y}`} anchor={shown} open={!!anchor} {...rest} />;
}

function StopMenuCard({ anchor, open, label, labelStyle, chevronSize = 15, title, stops, currentId, onPick, onClose }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { width: winW } = useWindowDimensions();
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  const closing = useRef(false);

  const left = Math.max(SIZES.spacing_base, anchor.x - PAD_X);
  const top = anchor.y - PAD_Y;
  const labelX = anchor.x - left;
  const W = winW - left - SIZES.spacing_base;
  const headH = anchor.h + PAD_Y * 2;
  const H = headH + 18 + stops.length * ROW_H + SIZES.spacing_sm;
  const w0 = anchor.w + labelX + PAD_X;
  const card = COLORS.surface;
  const edge = COLORS.border;

  useEffect(() => {
    p.value = reduced
      ? withTiming(1, { duration: 160 })
      : withSpring(1, { damping: 24, stiffness: 140, mass: 1 });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = (then) => {
    if (closing.current) return;
    closing.current = true;
    then?.();
    p.value = withTiming(0, { duration: reduced ? 160 : 380, easing: Easing.bezier(0.33, 0, 0.2, 1) }, (done) => {
      if (done) scheduleOnRN(onClose);
    });
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cardStyle = useAnimatedStyle(() => {
    const t = Math.max(0, p.value);
    const c = Math.min(t, 1);
    return {
      width: interpolate(t, [0, 1], [w0, W]),
      height: interpolate(t, [0, 1], [headH, H]),
      borderRadius: interpolate(t, [0, 1], [12, 18], Extrapolation.CLAMP),
      backgroundColor: interpolateColor(c, [0, 0.5], ['rgba(0,0,0,0)', card]),
      borderColor: interpolateColor(c, [0, 0.5], ['rgba(0,0,0,0)', edge]),
      shadowOpacity: interpolate(t, [0, 1], [0, 0.2], Extrapolation.CLAMP),
    };
  });
  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${interpolate(p.value, [0, 1], [0, 180], Extrapolation.CLAMP)}deg` }],
  }));
  const bodyStyle = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0.55, 1], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(p.value, [0.55, 1], [-6, 0], Extrapolation.CLAMP) }],
  }));

  return (
    <View style={styles.layer} pointerEvents={open ? 'auto' : 'none'}>
      <Pressable style={styles.backdrop} onPress={() => close()} accessibilityLabel="Close" />
      <Reanimated.View style={[styles.menu, { left, top }, cardStyle]}>
        <View style={[styles.inner, { width: W - 2, height: H - 2 }]}>
          {/* The switch itself, now the card's title row: tap to close. */}
          <Pressable
            style={[styles.head, { height: headH, paddingLeft: labelX - 1 }]}
            onPress={() => close()}
            accessibilityRole="button"
            accessibilityLabel="Close stop list"
          >
            <Text style={labelStyle} numberOfLines={1}>{label}</Text>
            <Reanimated.View style={chevronStyle}>
              <Ionicons name="chevron-down" size={chevronSize} color={COLORS.accentText} />
            </Reanimated.View>
          </Pressable>
          <Reanimated.View style={bodyStyle}>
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
  // Grows from the switch's top-left corner (left/top fixed, size animated).
  menu: {
    position: 'absolute',
    overflow: 'hidden',
    borderWidth: 1,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 20,
    elevation: 12,
  },
  inner: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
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
