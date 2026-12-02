import React, { useRef, useState, useEffect, useCallback, startTransition } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Easing,
} from 'react-native';
import { Ionicons, Feather } from '@expo/vector-icons';
import useFloatingBarBottom from '../hooks/useFloatingBarBottom';
import { COLORS, SIZES, MAIN_TABS } from '../constants';
import GlassSurface from './GlassSurface';
import { useBlurTarget } from '../context/BlurTargetContext';
import { useBottomBar } from '../context/BottomBarContext';
import { GlassView } from 'expo-glass-effect';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Reanimated, { useSharedValue, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { tick } from '../hooks/usePillDrag';
import { useGlassMode } from '../utils/glass';

const CIRCLE = 66; // collapsed circle diameter (matches the pill outer height)

/**
 * AppTabBar — the single persistent bottom tab bar for the whole app, rendered
 * by the Tab.Navigator (so it never remounts and the capsule can slide between
 * tabs). It merges two behaviors:
 *
 *  1. Normal tab bar: a floating glass pill with a sliding capsule behind the
 *     active tab.
 *  2. Collapsible: when a screen sets `collapsed` (via BottomBarContext) — e.g.
 *     the destination detail screen on scroll — the pill's WIDTH animates down
 *     to a circle showing only the active tab's icon, and a registered CTA
 *     (`cta`) grows in beside it.
 *
 * Receives the standard React Navigation bottom-tab props (state, navigation).
 */
/**
 * Section tabs (trip screen) drawn inside the main glass pill in place of the
 * app tabs, with their own sliding capsule.
 *
 * Built to stay smooth while the trip screen swaps sections (a heavy redraw):
 *  - a tap moves the pill at once (its own `selected`), on the UI thread
 *    (Reanimated), so a busy JS thread can't make it stutter;
 *  - the screen switches only once the slide is (nearly) done: adding the new
 *    section's views also runs on the UI thread, and doing it mid-slide froze
 *    the pill just before it landed.
 */
// The app's tabs as pill-row items (filled icons, so they read clearly on glass).
const APP_TAB_ITEMS = MAIN_TABS.map((t) => ({ key: t.key, label: t.label, icon: t.activeIcon || t.icon }));

const PILL_SPRING = { duration: 280, dampingRatio: 0.9 };
// When the screen switches after a tap: the slide is visually done by then.
const SWITCH_AFTER_MS = 240;

function SectionTabs({ tabs, width }) {
  const [layouts, setLayouts] = useState({});
  const [selected, setSelected] = useState(tabs.activeKey);
  // The screen's own section (e.g. "back" to Overview) wins once it changes.
  useEffect(() => { setSelected(tabs.activeKey); }, [tabs.activeKey]);
  const [dragKey, setDragKey] = useState(null);

  const sx = useSharedValue(0);
  const sw = useSharedValue(0);
  const lift = useSharedValue(0);
  const placed = useRef(false);
  const target = layouts[selected];
  useEffect(() => {
    if (!target) return;
    if (!placed.current) {
      sx.set(target.x);
      sw.set(target.width);
      placed.current = true;
      return;
    }
    sx.set(withSpring(target.x, PILL_SPRING));
    sw.set(withSpring(target.width, PILL_SPRING));
  }, [target?.x, target?.width]); // eslint-disable-line react-hooks/exhaustive-deps

  // Latest values for the callbacks the gesture calls back into.
  const live = useRef({});
  live.current = { tabs, selected };
  const switchTimer = useRef(null);
  useEffect(() => () => clearTimeout(switchTimer.current), []);
  const choose = useCallback((key) => {
    const { selected: current } = live.current;
    // The selected one again (app tabs): its screen scrolls to the top etc.
    if (key === current) { live.current.tabs.onReselect?.(key); return; }
    setSelected(key);
    // A quick second tap replaces the first: only the last one switches.
    clearTimeout(switchTimer.current);
    switchTimer.current = setTimeout(() => {
      startTransition(() => live.current.tabs.onChange(key));
      // If the switch didn't happen (a screen held on to it), the pill goes
      // back to where you really are.
      switchTimer.current = setTimeout(() => {
        const now = live.current.tabs.activeKey;
        if (now !== key) setSelected(now);
      }, 2000);
    }, SWITCH_AFTER_MS);
  }, []);

  // The options in order, and the selected one, where the gesture can read them.
  const slots = useSharedValue([]);
  const selectedIndex = useSharedValue(0);
  useEffect(() => {
    slots.set(tabs.items.map((t) => layouts[t.key]).filter(Boolean).map((l, i) => ({ ...l, i })));
  }, [layouts, tabs.items]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    selectedIndex.set(Math.max(0, tabs.items.findIndex((t) => t.key === selected)));
  }, [selected, tabs.items]); // eslint-disable-line react-hooks/exhaustive-deps

  const onDragOver = useCallback((i) => {
    const key = live.current.tabs.items[i]?.key;
    if (!key) return;
    setDragKey(key);
    tick();
  }, []);
  const onDragEnd = useCallback((i) => {
    setDragKey(null);
    const key = live.current.tabs.items[i]?.key;
    if (key) choose(key);
  }, [choose]);

  // Drag the pill between the sections: press on it and slide.
  const dragging = useSharedValue(false);
  const startX = useSharedValue(0);
  const hover = useSharedValue(-1);
  const finish = () => {
    'worklet';
    if (!dragging.get()) return;
    dragging.set(false);
    lift.set(withSpring(0, { duration: 300, dampingRatio: 0.9 }));
    const l = slots.get()[hover.get()];
    if (!l) return;
    sx.set(withSpring(l.x, PILL_SPRING));
    sw.set(withSpring(l.width, PILL_SPRING));
    scheduleOnRN(onDragEnd, hover.get());
  };
  const pan = usePanGesture({
    // Sideways only: a vertical move lets the page scroll instead.
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onActivate: (e) => {
      'worklet';
      const list = slots.get();
      const l = list[selectedIndex.get()];
      const touchX = e.x - e.translationX; // where the finger first came down
      if (!l || touchX < l.x - 10 || touchX > l.x + l.width + 10) return; // not on the pill
      dragging.set(true);
      startX.set(sx.get());
      hover.set(selectedIndex.get());
      lift.set(withSpring(1, { duration: 300, dampingRatio: 0.6 }));
      scheduleOnRN(onDragOver, selectedIndex.get());
    },
    onUpdate: (e) => {
      'worklet';
      if (!dragging.get()) return;
      const list = slots.get();
      if (!list.length) return;
      const w = sw.get();
      const first = list[0];
      const last = list[list.length - 1];
      const nx = Math.min(Math.max(first.x, startX.get() + e.translationX), last.x + last.width - w);
      sx.set(nx);
      // The option under the pill's centre.
      const centre = nx + w / 2;
      let best = 0;
      let bestDist = 1e9;
      for (let k = 0; k < list.length; k += 1) {
        const o = list[k];
        const dist = centre < o.x ? o.x - centre : centre > o.x + o.width ? centre - (o.x + o.width) : 0;
        if (dist < bestDist) { bestDist = dist; best = k; }
      }
      if (best !== hover.get()) {
        hover.set(best);
        sw.set(withSpring(list[best].width, PILL_SPRING));
        scheduleOnRN(onDragOver, best);
      }
    },
    onDeactivate: () => { 'worklet'; finish(); },
    onFinalize: () => { 'worklet'; finish(); },
  });

  const capsuleStyle = useAnimatedStyle(() => ({
    left: sx.get(),
    width: sw.get(),
    transform: [{ scale: 1 + lift.get() * 0.08 }],
  }));
  const liquid = useGlassMode() === 'liquid';

  return (
    <GestureDetector gesture={pan}>
    <View style={[styles.fullTabsRow, { width }]} collapsable={false}>
      {target && (
        <Reanimated.View pointerEvents="none" style={[styles.capsule, capsuleStyle]}>
          {liquid && (
            <GlassView
              style={[StyleSheet.absoluteFill, styles.capsuleGlass]}
              glassEffectStyle={{ style: dragKey ? 'clear' : 'none', animate: true, animationDuration: 0.2 }}
              colorScheme="light"
            />
          )}
        </Reanimated.View>
      )}
      {tabs.items.map((tab) => {
        const isActive = tab.key === (dragKey ?? selected);
        return (
          <TouchableOpacity
            key={tab.key}
            style={styles.item}
            onLayout={(e) => {
              const { x: lx, width: lw } = e.nativeEvent.layout;
              setLayouts((prev) => (
                prev[tab.key]?.x === lx && prev[tab.key]?.width === lw
                  ? prev
                  : { ...prev, [tab.key]: { x: lx, width: lw } }
              ));
            }}
            onPress={() => {
              if (tab.key !== selected) tick();
              choose(tab.key);
            }}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={tab.label}
          >
            {tab.iconFamily === 'feather' ? (
              // Line icon in both states; the active one is just orange.
              <Feather
                name={tab.icon}
                size={22}
                color={isActive ? COLORS.accent : COLORS.textPrimary}
              />
            ) : (
              // Filled, the same size as the main tabs' icons.
              <Ionicons
                name={tab.icon}
                size={24}
                color={isActive ? COLORS.accent : COLORS.textPrimary}
              />
            )}
            <Text style={[styles.label, isActive && styles.labelActive]} numberOfLines={1}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
    </GestureDetector>
  );
}

export default function AppTabBar({ state, navigation }) {
  const { collapsed: claimed, cta, tabs, hidden, ctaOnly, onScrollActivity } = useBottomBar();
  // A screen collapsed the bar to its Home circle (+ its button): tapping
  // the circle opens the full menu right there instead of leaving the page.
  // Back to the circle when the screen sets the bar up again (it's left, or
  // come back) or the tab changes.
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { setExpanded(false); }, [cta, state.index]);
  // Scrolling the page closes it again (back to the circle and the button).
  useEffect(() => {
    if (!expanded) return undefined;
    return onScrollActivity(() => setExpanded(false));
  }, [expanded, onScrollActivity]);
  const collapsed = claimed && !expanded;
  // Above Android's three-button navigation bar when it's on; as before otherwise.
  const barBottom = useFloatingBarBottom();

  // Slide the whole bar down off screen while `hidden` (and back up).
  const [barHeight, setBarHeight] = useState(110);
  const hideAnim = useRef(new Animated.Value(hidden ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(hideAnim, {
      toValue: hidden ? 1 : 0,
      duration: hidden ? 260 : 320,
      easing: hidden ? Easing.in(Easing.cubic) : Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [hidden, hideAnim]);

  // Section tabs replace the app tabs inside the same full-width pill, with a
  // crossfade. The last tabs are kept during the fade-out after they clear.
  const lastTabs = useRef(null);
  if (tabs) lastTabs.current = tabs;
  const shownTabs = tabs || lastTabs.current;
  const tabsAnim = useRef(new Animated.Value(tabs ? 1 : 0)).current; // 1 = section tabs
  useEffect(() => {
    Animated.timing(tabsAnim, {
      toValue: tabs ? 1 : 0,
      duration: 260,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
      useNativeDriver: true,
    }).start();
  }, [tabs, tabsAnim]);

  const activeKey = state.routes[state.index].name;
  const activeTab = MAIN_TABS.find((t) => t.key === activeKey) || MAIN_TABS[0];

  // Android: blur the screen of the tab that's showing (see BlurTargetContext).
  const blur = useBlurTarget(activeKey);
  const glassProps = blur ? { blurTarget: blur.ref, blurKey: `${activeKey}-${blur.version}` } : {};


  // Collapse animation (width morph). JS driver required for width/flex.
  const [rowWidth, setRowWidth] = useState(0);
  const collapseAnim = useRef(new Animated.Value(0)).current; // 0 = full, 1 = circle

  useEffect(() => {
    Animated.timing(collapseAnim, {
      toValue: collapsed ? 1 : 0,
      duration: 360,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
      useNativeDriver: false,
    }).start();
  }, [collapsed, collapseAnim]);

  // `ctaOnly` (choosing places): no circle, the CTA takes the whole bar.
  const circleOnly = ctaOnly && !!cta;
  const barWidth = collapseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [rowWidth || 320, circleOnly ? 0 : CIRCLE],
  });
  const ctaGap = collapseAnim.interpolate({ inputRange: [0, 1], outputRange: [0, circleOnly ? 0 : SIZES.spacing_sm] });

  // Go to an app tab (or, for the one you're on, tell its screen it was
  // tapped again). The pill row below does the tick and the slide.
  const goToTab = (key) => {
    const isFocused = activeKey === key;
    const route = state.routes.find((r) => r.name === key);
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!isFocused && !event.defaultPrevented) {
      navigation.navigate(key);
    }
  };
  const onPressTab = (key) => {
    if (activeKey !== key) tick();
    goToTab(key);
  };
  // The app tabs use the same pill row as a trip's sections: the pill
  // slides on the UI thread and the screen switches as it lands.
  const appTabs = { items: APP_TAB_ITEMS, activeKey, onChange: goToTab, onReselect: goToTab };

  return (
    <Animated.View
      style={[
        styles.wrapper,
        {
          paddingBottom: barBottom,
          transform: [{
            translateY: hideAnim.interpolate({ inputRange: [0, 1], outputRange: [0, barHeight + 12] }),
          }],
        },
      ]}
      pointerEvents={hidden ? 'none' : 'box-none'}
      onLayout={(e) => {
        setRowWidth(e.nativeEvent.layout.width - SIZES.spacing_lg * 2);
        setBarHeight(e.nativeEvent.layout.height);
      }}
    >
      <View style={styles.row}>
        {/* Morphing glass pill: full tab bar -> active-tab circle. */}
        <Animated.View
          style={[styles.morphBar, { width: barWidth }, circleOnly && styles.morphGone]}
          pointerEvents={circleOnly ? 'none' : 'auto'}
        >
          <GlassSurface radius={38} contentStyle={styles.morphContent} {...glassProps}>
            {/* Full tab row — fixed width so items don't reflow while shrinking. */}
            <Animated.View
              style={[
                styles.fullTabs,
                { width: rowWidth || 320, opacity: collapseAnim.interpolate({ inputRange: [0, 0.5], outputRange: [1, 0], extrapolate: 'clamp' }) },
              ]}
              pointerEvents={collapsed ? 'none' : 'box-none'}
            >
              <Animated.View
                style={[styles.sectionLayer, { opacity: tabsAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
                pointerEvents={tabs ? 'none' : 'box-none'}
              >
                <SectionTabs tabs={appTabs} width={rowWidth || 320} />
              </Animated.View>

              {!!shownTabs && (
                <Animated.View
                  style={[styles.sectionLayer, { opacity: tabsAnim }]}
                  pointerEvents={tabs ? 'box-none' : 'none'}
                >
                  <SectionTabs tabs={shownTabs} width={rowWidth || 320} />
                </Animated.View>
              )}
            </Animated.View>

            {/* Collapsed: active-tab icon only, centered, fades in. */}
            <Animated.View
              style={[styles.iconOnly, { opacity: collapseAnim.interpolate({ inputRange: [0.5, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]}
              pointerEvents={collapsed ? 'box-none' : 'none'}
            >
              <TouchableOpacity
                style={styles.iconOnlyBtn}
                onPress={() => {
                  if (cta) {
                    tick();
                    setExpanded(true);
                  } else {
                    onPressTab(activeKey);
                  }
                }}
                activeOpacity={0.8}
                accessibilityLabel={activeTab.label}
                accessibilityHint={cta ? 'Opens the menu' : undefined}
              >
                <Ionicons name={activeTab.activeIcon || activeTab.icon} size={26} color={COLORS.accent} />
              </TouchableOpacity>
            </Animated.View>
          </GlassSurface>
        </Animated.View>

        {/* CTA grows in beside the collapsed pill (glass, to match). */}
        {cta && (
          <Animated.View style={{ flex: collapseAnim, opacity: collapseAnim, marginLeft: ctaGap, overflow: 'hidden' }}>
            <TouchableOpacity onPress={cta.onPress} activeOpacity={0.85}>
              <GlassSurface radius={38} contentStyle={styles.ctaContent} interactive {...glassProps}>
                {!!cta.icon && <Ionicons name={cta.icon} size={20} color={COLORS.accent} />}
                <Text style={styles.ctaText} numberOfLines={1}>{cta.label}</Text>
              </GlassSurface>
            </TouchableOpacity>
          </Animated.View>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // The circle shrunk away (ctaOnly): no shadow or border left behind.
  morphGone: {
    opacity: 0,
    overflow: 'hidden',
  },
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SIZES.spacing_lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 64,
  },
  morphBar: {
    height: 64,
  },
  morphContent: {
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Holder for the stacked tab rows (fixed width so nothing reflows while the pill shrinks).
  fullTabs: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: 64,
  },
  capsule: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    borderRadius: SIZES.radius_full,
    backgroundColor: 'rgba(217, 72, 28, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(217, 72, 28, 0.25)',
  },
  capsuleGlass: {
    borderRadius: SIZES.radius_full,
  },
  iconOnly: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconOnlyBtn: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  item: {
    flex: 1,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  label: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  labelActive: {
    color: COLORS.accentDeep,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
  },
  // One row of tabs (app tabs or section tabs), stacked for the crossfade.
  fullTabsRow: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: 64,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingHorizontal: SIZES.spacing_sm,
  },
  sectionLayer: {
    ...StyleSheet.absoluteFill,
  },
  ctaContent: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_base,
  },
  ctaText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentDeep,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
});
