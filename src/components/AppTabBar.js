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
import { SIZES, MAIN_TABS, AGENCY_TABS } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import GlassSurface from './GlassSurface';
import { useBlurTarget } from '../context/BlurTargetContext';
import { useBottomBar } from '../context/BottomBarContext';
import { GlassView } from 'expo-glass-effect';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Reanimated, { useSharedValue, useAnimatedStyle, withSpring, withTiming, withSequence } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { tick } from '../hooks/usePillDrag';
import { useGlassMode } from '../utils/glass';
import { Image } from 'expo-image';
import useAuth from '../hooks/useAuth';
import { useMyPhoto } from '../services/profileService';
import { peekMyAgency } from '../services/agencyService';
import { peekMyProfile } from '../services/profileService';
import { useAgencyMode, switchAccount } from '../services/agencyMode';
import { useUnreadCounts } from '../services/inboxService';
import * as Haptics from 'expo-haptics';
import { initialsFor } from '../utils/avatars';
import { cloudinarySized, IMAGE_WIDTH } from '../utils/cloudinary';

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
// Both modes' tabs (personal and agency, see services/agencyMode): the bar
// shows the ones the navigator has.
// Both sides have a Profile tab, so look in the list for the side you're on.
const tabFor = (key, agencyMode) => (agencyMode ? AGENCY_TABS : MAIN_TABS).find((t) => t.key === key);
const toItem = (t) => ({ key: t.key, label: t.label, icon: t.activeIcon || t.icon, avatar: !!t.avatar, logo: !!t.logo });

/**
 * Agency mode's Profile tab: the agency's logo (a briefcase without one),
 * ringed in orange while the tab is on.
 */
function TabLogo({ active, size = 20 }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const logo = peekMyAgency()?.logoUrl;
  const color = active ? COLORS.accent : COLORS.textPrimary;
  if (!logo) return <Ionicons name={active ? 'briefcase' : 'briefcase-outline'} size={size + 4} color={color} />;
  const ring = size + 4;
  return (
    <View style={[styles.avatarRing, { width: ring, height: ring, borderRadius: ring / 2 }, active && styles.avatarRingOn]}>
      <Image
        source={{ uri: cloudinarySized(logo, IMAGE_WIDTH.AVATAR) }}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: COLORS.white }}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={0}
      />
    </View>
  );
}

/**
 * The Profile tab's icon: your photo (your initials without one), ringed in
 * orange while the tab is on; a person outline for guests.
 */
// 20 + the ring (4) = 24: the same height as the other icons, so labels line up.
function TabAvatar({ active, size = 20 }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { user, isAuthenticated } = useAuth();
  const photo = useMyPhoto(user?.photoURL);
  const color = active ? COLORS.accent : COLORS.textPrimary;
  if (!isAuthenticated) return <Ionicons name={active ? 'person' : 'person-outline'} size={size + 4} color={color} />;
  const ring = size + 4;
  return (
    <View style={[styles.avatarRing, { width: ring, height: ring, borderRadius: ring / 2 }, active && styles.avatarRingOn]}>
      {photo ? (
        <Image
          source={{ uri: cloudinarySized(photo, IMAGE_WIDTH.AVATAR) }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={0}
        />
      ) : (
        <View style={[styles.avatarFallback, { width: size, height: size, borderRadius: size / 2 }]}>
          <Text style={[styles.avatarInitials, { fontSize: size * 0.4 }]}>{initialsFor(user?.displayName || 'Traveller')}</Text>
        </View>
      )}
    </View>
  );
}

// A touch of bounce, like the iPhone's own tab bar capsule.
const PILL_SPRING = { duration: 420, dampingRatio: 0.92 };
// Row padding either side (matches styles.fullTabsRow): small, so each of the
// five slots is wide enough for its label ("Community") inside the capsule.
const ROW_PAD = 6;
// The capsule sits this far inside the bar on every side (top, bottom, and
// at the ends via ROW_PAD), so its shape follows the bar's: same rounded ends,
// radius smaller by the inset.
const CAPSULE_INSET = ROW_PAD;
// Gap between the bar and the screen edges.
const BAR_SIDE = SIZES.spacing_base;
// When the screen switches after a tap: the slide is visually done by then.
const SWITCH_AFTER_MS = 240;

function SectionTabs({ tabs, width }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  // Every option gets exactly the same slot (and so the same capsule), worked
  // out from the row width rather than measured: measured slots came out a
  // little different per label ("Favourites" vs "Home").
  const slotW = (width - ROW_PAD * 2) / Math.max(1, tabs.items.length);
  const layouts = React.useMemo(() => {
    const out = {};
    tabs.items.forEach((t, i) => { out[t.key] = { x: ROW_PAD + i * slotW, width: slotW }; });
    return out;
  }, [tabs.items, slotW]);
  const [selected, setSelected] = useState(tabs.activeKey);
  // The screen's own section (e.g. "back" to Overview) wins once it changes.
  useEffect(() => { setSelected(tabs.activeKey); }, [tabs.activeKey]);
  const [dragKey, setDragKey] = useState(null);

  const sx = useSharedValue(0);
  const sw = useSharedValue(0);
  const lift = useSharedValue(0);
  // The iPhone-style stretch: while sliding, the capsule's leading edge runs
  // ahead (it widens towards where it's going) and it settles back as it lands.
  const stretch = useSharedValue(0);
  const dir = useSharedValue(1); // 1 = moving right, -1 = left
  const placed = useRef(null); // the width it was placed at
  const target = layouts[selected];
  useEffect(() => {
    if (!target) return;
    // First placement, or the row resized: jump there, no slide.
    if (placed.current !== width) {
      sx.set(target.x);
      sw.set(target.width);
      placed.current = width;
      return;
    }
    const from = sx.get();
    const dist = Math.abs(target.x - from);
    if (dist > 1) {
      dir.set(target.x > from ? 1 : -1);
      // Just a hint of stretch, eased in and out (no snap).
      const peak = Math.min(dist * 0.1, target.width * 0.18);
      stretch.set(withSequence(
        withTiming(peak, { duration: 160 }),
        withSpring(0, { duration: 460, dampingRatio: 1 }),
      ));
    }
    sx.set(withSpring(target.x, PILL_SPRING));
    sw.set(withSpring(target.width, PILL_SPRING));
  }, [target?.x, target?.width, width]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const capsuleStyle = useAnimatedStyle(() => {
    const s = stretch.get();
    return {
      left: dir.get() < 0 ? sx.get() - s : sx.get(),
      width: sw.get() + s,
      transform: [{ scale: 1 + lift.get() * 0.05 }],
    };
  });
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
            style={[styles.item, { width: slotW }]}
            onPress={() => {
              if (tab.key !== selected) tick();
              choose(tab.key);
            }}
            // Profile, for people with an agency: hold to switch account.
            onLongPress={tabs.canLongPress?.(tab.key) ? () => tabs.onLongPress(tab.key) : undefined}
            delayLongPress={400}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={tab.label}
            accessibilityHint={tabs.canLongPress?.(tab.key) ? 'Long press to switch account' : undefined}
          >
            {tab.avatar || tab.logo ? (
              <View>
                {tab.avatar ? <TabAvatar active={isActive} /> : <TabLogo active={isActive} />}
                {/* The other side (agency / personal) has unread notifications. */}
                {tab.key === 'Profile' && tabs.otherSideDot ? <View style={styles.otherSideDot} /> : null}
              </View>
            ) : tab.iconFamily === 'feather' ? (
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
            <Text
              style={[styles.label, isActive && styles.labelActive]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              // Large system text still grows it a little, not out of the pill.
              maxFontSizeMultiplier={1.15}
            >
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
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { collapsed: claimed, cta, tabs, hidden, ctaOnly, onScrollActivity, setHidden } = useBottomBar();
  // Safety net: a new main tab always starts with the bar showing.
  useEffect(() => { setHidden(false); }, [state.index, setHidden]);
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
  const agencyMode = useAgencyMode();
  const activeTab = tabFor(activeKey, agencyMode) || MAIN_TABS[0];
  // The navigator's tabs (personal or agency mode), in its order.
  const routeNames = state.routes.map((r) => r.name).join('|');
  const appTabItems = React.useMemo(
    () => routeNames.split('|').map((k) => tabFor(k, agencyMode)).filter(Boolean).map(toItem),
    [routeNames, agencyMode]
  );

  // Hold the Profile tab to switch account, like Instagram, but only for
  // people who have both (a registered agency). Straight to the other side.
  const { user: authUser } = useAuth();
  const myPhoto = useMyPhoto(authUser?.photoURL);
  const canLongPress = (key) => key === 'Profile' && !!peekMyAgency();
  // Like Instagram's other account: a dot when the other side has something new.
  const { otherCount } = useUnreadCounts();
  const otherSideDot = otherCount > 0 && !!peekMyAgency();
  const onLongPressTab = (key) => {
    const agency = peekMyAgency();
    if (key !== 'Profile' || !agency) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    if (agencyMode) {
      switchAccount(false, { name: peekMyProfile()?.name || authUser?.displayName || 'You', image: { photo: myPhoto || null } });
    } else {
      switchAccount(true, { name: agency.name, image: agency.logoUrl ? { logo: agency.logoUrl } : null });
    }
  };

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

  // Fewer app tabs (agency mode has 3): the bar narrows to fit them, centred,
  // so each tab keeps about the width it has with five instead of the pill
  // stretching wide.
  const fullRow = rowWidth || 320;
  const rowFor = (count) => (count >= 5
    ? fullRow
    : Math.min(fullRow, Math.round(ROW_PAD * 2 + count * ((fullRow - ROW_PAD * 2) / 5) * 1.2)));
  const appRow = rowFor(appTabItems.length);
  // A trip's section tabs size the same way (a trip with 3 sections narrows too).
  const sectionRow = rowFor(shownTabs?.items?.length || 5);
  const openWidth = tabs ? sectionRow : appRow;
  const openAnim = useRef(new Animated.Value(openWidth)).current;
  const openPlaced = useRef(false);
  useEffect(() => {
    // First real measure: placed at once; after that it eases to the new size.
    if (!rowWidth) return;
    if (!openPlaced.current) { openAnim.setValue(openWidth); openPlaced.current = true; return; }
    Animated.timing(openAnim, {
      toValue: openWidth,
      duration: 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [openWidth, rowWidth, openAnim]);

  // `ctaOnly` (choosing places): no circle, the CTA takes the whole bar.
  const circleOnly = ctaOnly && !!cta;
  const openShare = Animated.subtract(1, collapseAnim); // 1 open … 0 collapsed
  const barWidth = Animated.add(
    Animated.multiply(openAnim, openShare),
    Animated.multiply(collapseAnim, circleOnly ? 0 : CIRCLE)
  );
  // Centred while open; back to the left edge as it collapses (as before).
  const barLeft = Animated.multiply(
    Animated.multiply(Animated.subtract(fullRow, openAnim), 0.5),
    openShare
  );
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
  const appTabs = { items: appTabItems, activeKey, onChange: goToTab, onReselect: goToTab, canLongPress, onLongPress: onLongPressTab, otherSideDot };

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
        setRowWidth(e.nativeEvent.layout.width - BAR_SIDE * 2);
        setBarHeight(e.nativeEvent.layout.height);
      }}
    >
      <View style={styles.row}>
        {/* Morphing glass pill: full tab bar -> active-tab circle. */}
        <Animated.View
          style={[styles.morphBar, { width: barWidth, marginLeft: barLeft }, circleOnly && styles.morphGone]}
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
                <SectionTabs tabs={appTabs} width={appRow} />
              </Animated.View>

              {!!shownTabs && (
                <Animated.View
                  style={[styles.sectionLayer, { opacity: tabsAnim }]}
                  pointerEvents={tabs ? 'box-none' : 'none'}
                >
                  <SectionTabs tabs={shownTabs} width={sectionRow} />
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
                {activeTab.avatar
                  ? <TabAvatar active size={26} />
                  : activeTab.logo
                    ? <TabLogo active size={26} />
                    : <Ionicons name={activeTab.activeIcon || activeTab.icon} size={26} color={COLORS.accent} />}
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

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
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
    paddingHorizontal: BAR_SIDE,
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
  // Concentric with the bar: inset evenly, radius = bar's (32) minus the inset.
  capsule: {
    position: 'absolute',
    top: CAPSULE_INSET,
    bottom: CAPSULE_INSET,
    borderRadius: 32 - CAPSULE_INSET,
    backgroundColor: isDark ? 'rgba(232, 88, 43, 0.2)' : 'rgba(217, 72, 28, 0.12)',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(240, 130, 87, 0.4)' : 'rgba(217, 72, 28, 0.25)',
  },
  capsuleGlass: {
    borderRadius: 32 - CAPSULE_INSET,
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
    height: 64,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  otherSideDot: {
    position: 'absolute',
    top: -1,
    right: -3,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: COLORS.accent,
    borderWidth: 1.5,
    borderColor: COLORS.surface,
  },
  avatarRing: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  avatarRingOn: {
    borderColor: COLORS.accent,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primaryFill,
  },
  avatarInitials: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  // A bit under SIZES.xs and slightly tightened, so the longest label
  // ("Community") clears the pill's edges with room to spare.
  label: {
    fontSize: 9.5,
    letterSpacing: -0.2,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  labelActive: {
    color: COLORS.accentText,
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
    alignItems: 'center',
    paddingHorizontal: ROW_PAD,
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
    color: COLORS.accentText,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
}));
