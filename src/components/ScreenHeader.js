import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Easing } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

/**
 * ScreenHeader - the shared floating header panel used across the main tabs
 * (My Trips, Favorites, Community, ...).
 *
 * A solid white panel pinned to the top with a centered title + subtitle,
 * rounded bottom corners and a drop shadow. Content below is expected to
 * scroll beneath it, so the panel is absolutely positioned by default.
 *
 * On scroll (driven by the `collapsed` prop) the title + subtitle gently
 * shrink away, leaving just the children (e.g. the filter capsules) visible —
 * matching the collapsing greeting on the Explore/Home screen.
 *
 * Props:
 * - title:      main heading text (required)
 * - subtitle:   secondary line below the title (optional)
 * - onLayout:   forwarded layout handler so screens can measure the header
 *               height and offset their scroll content (optional)
 * - floating:   when true (default) the panel is absolutely positioned over
 *               the content. Set false to render it inline in normal flow.
 * - collapsed:  when true, animate the title block away leaving only children.
 * - collapseExtra: px at the bottom of the children that also go away when
 *               collapsed (the screen fades that part out itself), so the
 *               panel ends right under what's left.
 * - onCollapseDistance: called with how far (px) the panel's bottom edge
 *               moves up when collapsed, so a screen can wait to collapse
 *               until it has scrolled that far (no gap under the header).
 *
 * Collapsing only moves and fades things (no height changes), so it runs on
 * the native thread and stays smooth while the list scrolls: the panel slides
 * up behind the content, the title fades, the children move up into its place.
 * The header keeps its full height, and its empty part lets touches through.
 * - children:   optional extra content rendered under the title (e.g. a
 *               FilterChips row). Wrapped in a full-width container.
 * - style:      extra style applied to the outer panel (optional)
 * - right:      optional small control (e.g. an icon button, ~40px) pinned to
 *               the right of the title row. The title stays centered.
 * - left:       same, pinned to the left of the title row.
 */
export default function ScreenHeader({
  title,
  subtitle,
  onLayout,
  floating = true,
  collapsed = false,
  children,
  style,
  right,
  left,
  collapseExtra = 0,
  onCollapseDistance,
  titleInset = 0, // keep the centred title clear of buttons at the sides
  titleStyle, // e.g. a smaller title on a form screen
}) {
  const styles = useStyles();
  const { headerTint } = useTheme();
  const insets = useSafeAreaInsets();

  // 0 = expanded (title shown), 1 = collapsed (title hidden).
  const anim = useRef(new Animated.Value(0)).current;
  const [titleHeight, setTitleHeight] = useState(0);

  useEffect(() => {
    Animated.timing(anim, {
      toValue: collapsed ? 1 : 0,
      duration: 420,
      easing: Easing.out(Easing.cubic), // gentle, decelerating
      useNativeDriver: true, // transforms and opacity only
    }).start();
  }, [collapsed, anim]);

  // How far the children move up (into the title's place), and the panel's
  // bottom edge (also past the children's part that goes away).
  const childShift = titleHeight + (children ? SIZES.spacing_lg : 0);
  const panelShift = childShift + collapseExtra;
  useEffect(() => {
    if (titleHeight > 0) onCollapseDistance?.(panelShift);
  }, [panelShift, titleHeight]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View
      style={[
        styles.header,
        // Title row only: the round side buttons stand a little taller than
        // the title line, so more room under them keeps them off the edge.
        !children && styles.headerTitleOnly,
        floating ? styles.floating : styles.inline,
        { paddingTop: insets.top + SIZES.spacing_base },
        style,
      ]}
      onLayout={onLayout}
      pointerEvents="box-none"
    >
      {/* The white panel (with Home's soft blue wash), sliding up as it collapses. */}
      <Animated.View
        style={[
          styles.panel,
          { transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [0, -panelShift] }) }] },
        ]}
        pointerEvents="none"
      >
        <LinearGradient
          colors={headerTint}
          locations={[0, 0.55, 1]}
          style={styles.tint}
        />
      </Animated.View>
      <Animated.View
        onLayout={(e) => setTitleHeight(e.nativeEvent.layout.height)}
        pointerEvents={collapsed ? 'none' : 'auto'}
        style={{
          // Snap the opacity over a short window so the text reads as a clean
          // slide/wipe rather than lingering at partial opacity the whole way.
          opacity: anim.interpolate({
            inputRange: [0, 0.25],
            outputRange: [1, 0],
            extrapolate: 'clamp',
          }),
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) },
          ],
        }}
      >
        <View style={[styles.titleBlock, titleInset ? { paddingHorizontal: titleInset } : null]}>
          <Text style={[styles.title, titleStyle]} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </Animated.View>

      {left ? (
        <View style={[styles.left, { top: insets.top + SIZES.spacing_base }]} pointerEvents="box-none">
          {left}
        </View>
      ) : null}

      {right ? (
        // Centred on the title line, whatever the button's height.
        // box-none: when collapsed, children slide up under this; let taps reach them.
        <View style={[styles.right, { top: insets.top + SIZES.spacing_base }]} pointerEvents="box-none">
          {right}
        </View>
      ) : null}

      {children ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.childrenWrap,
            {
              // Move the capsules up into the title's place as it collapses.
              transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [0, -childShift] }) }],
            },
          ]}
        >
          {children}
        </Animated.View>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles((COLORS) => StyleSheet.create({
  header: {
    paddingHorizontal: SIZES.spacing_lg,
    paddingBottom: SIZES.spacing_md,
  },
  headerTitleOnly: {
    paddingBottom: SIZES.spacing_base + 4,
  },
  // The panel itself, behind the header's content.
  panel: {
    ...StyleSheet.absoluteFill,
    backgroundColor: COLORS.surface,
    borderBottomLeftRadius: SIZES.radius_xl,
    borderBottomRightRadius: SIZES.radius_xl,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 8,
  },
  tint: {
    ...StyleSheet.absoluteFill,
    borderBottomLeftRadius: SIZES.radius_xl,
    borderBottomRightRadius: SIZES.radius_xl,
  },
  floating: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  inline: {
    // Renders in normal document flow.
  },
  titleBlock: {
    alignItems: 'center',
  },
  // Fixed line heights (and no Android font padding) so the title block is
  // the same height on Android and iOS.
  title: {
    fontSize: SIZES.xxl,
    lineHeight: 36,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  subtitle: {
    fontSize: SIZES.md,
    lineHeight: 20,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginTop: 2,
    textAlign: 'center',
    includeFontPadding: false,
  },
  // Side slots: exactly the title line's height (36), contents centred in
  // it, so a button of any height sits level with the title.
  right: {
    position: 'absolute',
    right: SIZES.spacing_lg,
    height: 36,
    justifyContent: 'center',
    zIndex: 1,
  },
  left: {
    position: 'absolute',
    left: SIZES.spacing_lg,
    height: 36,
    justifyContent: 'center',
    zIndex: 1,
  },
  childrenWrap: {
    marginTop: SIZES.spacing_lg,
    marginHorizontal: -SIZES.spacing_lg, // let a scroll row span full width
  },
}));
