import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, BackHandler, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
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

/**
 * A small button that grows into its menu (first made for My Trips' +).
 *
 * The button's circle grows from its outer top corner into a card, its
 * colour fading to the card's; its icon turns into a × that stays put as the
 * close button; then the choices fade in. Closing plays it backwards into the
 * button. The real button hides meanwhile and comes back a moment before the
 * menu layer goes, so it never flickers.
 *
 *   const menu = useMorphMenu();
 *   <TouchableOpacity ref={ref} style={[..., menu.isHidden('trip') && { opacity: 0 }]}
 *     onPress={() => menu.open(ref, { key: 'trip', look, title, items })} />
 *   ...
 *   {menu.element}            // last in the screen's root view
 *
 * look:  { bg, icon, iconColor, size = 40 }   the button as it looks at rest
 * items: [{ key, label, sub?, icon, tone?: 'accent' | 'destructive', onPress }]
 */
export function useMorphMenu() {
  const [menu, setMenu] = useState(null);
  const [hiddenKey, setHiddenKey] = useState(null);
  const open = useCallback((ref, config) => {
    const node = ref?.current;
    if (!node?.measureInWindow) return;
    node.measureInWindow((x, y, w, h) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setHiddenKey(config.key || 'menu');
      setMenu({ ...config, anchor: { x, y, w, h } });
    });
  }, []);
  const onClosed = useCallback(() => {
    setHiddenKey(null);
    setTimeout(() => setMenu(null), 90);
  }, []);
  return {
    open,
    isOpen: !!menu,
    isHidden: (key) => hiddenKey === key,
    element: menu ? <MorphMenu {...menu} onClosed={onClosed} /> : null,
  };
}

const ROW_H = 54;
const PAD_TOP = 14;
const KICKER_H = 20;
const PAD_BOTTOM = 6;

export default function MorphMenu({ anchor, look = {}, title = 'OPTIONS', items = [], width: widthProp = 256, onClosed }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { width: winW } = useWindowDimensions();
  const reduced = useReducedMotion();
  const p = useSharedValue(0);
  const closing = useRef(false);

  const size = look.size || anchor.w || 40;
  const W = Math.min(widthProp, winW - 32);
  const H = PAD_TOP + KICKER_H + items.length * ROW_H + Math.max(0, items.length - 1) + PAD_BOTTOM;
  // Grows away from the nearest screen edge, from the button's outer corner.
  const onRight = anchor.x + anchor.w / 2 > winW / 2;
  const side = onRight ? { right: winW - (anchor.x + anchor.w) } : { left: anchor.x };
  const pin = onRight ? { right: 0 } : { left: 0 };
  const from = look.bg || COLORS.accent;
  const card = COLORS.surface;
  const edge = COLORS.border;

  useEffect(() => {
    p.value = reduced
      ? withTiming(1, { duration: 160 })
      // Soft and unhurried: settles in ~0.6s with barely any overshoot.
      : withSpring(1, { damping: 24, stiffness: 140, mass: 1 });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = (then) => {
    if (closing.current) return;
    closing.current = true;
    then?.();
    p.value = withTiming(0, { duration: reduced ? 160 : 380, easing: Easing.bezier(0.33, 0, 0.2, 1) }, (done) => {
      if (done) scheduleOnRN(onClosed);
    });
  };

  // Android back closes it, like a tap outside.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cardStyle = useAnimatedStyle(() => {
    const t = Math.max(0, p.value); // the spring may dip below 0 on the way back
    const c = Math.min(t, 1);
    return {
      width: interpolate(t, [0, 1], [size, W]),
      height: interpolate(t, [0, 1], [size, H]),
      borderRadius: interpolate(t, [0, 1], [size / 2, 22], Extrapolation.CLAMP),
      backgroundColor: interpolateColor(c, [0, 0.55], [from, card]),
      borderColor: interpolateColor(c, [0, 0.55], [look.border || 'rgba(0,0,0,0)', edge]),
      // No shadow at rest, like the real button, so the hand-back is seamless.
      shadowOpacity: interpolate(t, [0, 1], [0, 0.22], Extrapolation.CLAMP),
    };
  });
  const turn = look.icon === 'add' ? 135 : 90;
  const iconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.5], [1, 0], Extrapolation.CLAMP),
    transform: [{ rotate: `${interpolate(p.value, [0, 1], [0, turn])}deg` }],
  }));
  const crossStyle = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0.3, 0.8], [0, 1], Extrapolation.CLAMP),
    transform: [{ rotate: `${interpolate(p.value, [0, 1], [turn - 135, 0])}deg` }],
  }));
  // The choices come in once the card has room for them.
  const bodyStyle = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0.6, 1], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(p.value, [0.6, 1], [-6, 0], Extrapolation.CLAMP) }],
  }));

  return (
    <View style={styles.layer}>
      <Pressable style={styles.backdrop} onPress={() => close()} accessibilityLabel="Close menu" />
      <Reanimated.View style={[styles.card, side, { top: anchor.y }, cardStyle]}>
        {/* The menu's own content, fixed size and pinned to the button's
            side, so it's uncovered as the card grows rather than squeezed. */}
        <View style={[styles.inner, pin, { width: W - 2, height: H - 2 }]}>
          <Reanimated.View style={bodyStyle}>
            <Text style={[styles.kicker, onRight ? { paddingRight: size + 8 } : { paddingLeft: size + 8 }]} numberOfLines={1}>
              {title}
            </Text>
            {items.map((item, i) => {
              const bad = item.tone === 'destructive';
              const accent = item.tone === 'accent';
              return (
                <React.Fragment key={item.key || item.label}>
                  {i > 0 && <View style={styles.divider} />}
                  <TouchableOpacity
                    style={styles.row}
                    activeOpacity={0.7}
                    onPress={() => close(item.onPress)}
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                  >
                    <View style={[styles.icon, accent && styles.iconAccent, bad && styles.iconBad]}>
                      <Ionicons
                        name={item.icon || 'ellipse-outline'}
                        size={16}
                        color={accent ? COLORS.white : bad ? COLORS.error : COLORS.primary}
                      />
                    </View>
                    <View style={styles.text}>
                      <Text style={[styles.label, bad && { color: COLORS.error }]} numberOfLines={1}>{item.label}</Text>
                      {!!item.sub && <Text style={styles.sub} numberOfLines={1}>{item.sub}</Text>}
                    </View>
                  </TouchableOpacity>
                </React.Fragment>
              );
            })}
          </Reanimated.View>
          <Pressable
            style={[styles.close, onRight ? { right: -1 } : { left: -1 }, { width: size, height: size }]}
            onPress={() => close()}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          >
            <Reanimated.View style={[styles.closeIcon, iconStyle]}>
              <Ionicons name={look.icon || 'add'} size={look.icon === 'add' ? 24 : 20} color={look.iconColor || COLORS.white} />
            </Reanimated.View>
            <Reanimated.View style={[styles.closeIcon, crossStyle]}>
              <Ionicons name="close" size={20} color={COLORS.textPrimary} />
            </Reanimated.View>
          </Pressable>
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
    zIndex: 60,
    elevation: 60,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  card: {
    position: 'absolute',
    overflow: 'hidden',
    borderWidth: 1,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 24,
    elevation: 12,
  },
  inner: {
    position: 'absolute',
    top: 0,
    paddingTop: PAD_TOP,
    paddingBottom: PAD_BOTTOM,
  },
  kicker: {
    height: KICKER_H,
    paddingHorizontal: SIZES.spacing_base,
    fontSize: 10,
    letterSpacing: 1,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  row: {
    height: ROW_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_md,
  },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.sand,
  },
  iconAccent: { backgroundColor: COLORS.accent },
  iconBad: { backgroundColor: isDark ? 'rgba(232,105,95,0.16)' : '#FDECEA' },
  text: { flex: 1, minWidth: 0 },
  label: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  sub: {
    marginTop: 1,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  divider: {
    height: 1,
    marginHorizontal: SIZES.spacing_md,
    backgroundColor: COLORS.borderLight,
  },
  close: {
    position: 'absolute',
    top: -1,
  },
  closeIcon: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
