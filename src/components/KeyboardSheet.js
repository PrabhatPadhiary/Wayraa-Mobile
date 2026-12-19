import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, Modal, Pressable, Keyboard, Platform, Dimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
  Easing,
  runOnJS,
  useReducedMotion,
} from 'react-native-reanimated';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { AppDialogHost } from './AppDialog';
import SheetPager from './SheetPager';

// iOS's own sheet curve: quick to start, a long gentle settle, no bounce.
export const SHEET_EASE = Easing.bezier(0.32, 0.72, 0, 1);
const OPEN_MS = 420;
const CLOSE_MS = 260;
const PAGE_MS = 300;
// The keyboard's height last time it opened (any sheet), so a sheet rises
// straight to where it will sit; a fair guess the first time.
let lastKeyboardHeight = Math.round(Dimensions.get('window').height * 0.38);

/**
 * A bottom sheet that sits on the keyboard, with pages: the main page (typing)
 * and panels ("Who's sorting it?", "Paid by", ...).
 *
 *  - Opens with one smooth rise, once it has measured itself, straight to
 *    where the keyboard will be (it opens with the keyboard).
 *  - One top edge for every page: a panel takes the keyboard's place (the
 *    main page's height plus the keyboard's), so moving to and from one
 *    nothing above moves. The panel slides in from the right (SheetPager).
 *  - Only transforms move it, on its own timing while changing pages (Android
 *    tells the keyboard's moves only once they're done).
 *  - On a panel with its own boxes (split amounts), the keyboard may come up:
 *    the panel then shortens from the bottom to sit on it, top still put.
 *
 * @param {boolean} visible
 * @param {string} view            'main' or the panel showing
 * @param {React.ReactNode} main   the main page
 * @param {React.ReactNode} [panel]  the panel for `view` (fills its height)
 * @param {() => void} onClose
 * @param {() => void} onBack      Android back on a panel
 * @param {() => void} [focusMain] the main page's first box (back from a panel)
 * @param {React.ReactNode} [extras]  inside the modal, outside the sheet (iOS keyboard bar)
 * @param {boolean} [opensWithKeyboard=true]  false: the sheet opens on its
 *   own and rides up when a box is tapped (nothing focused on open)
 */
export default function KeyboardSheet({ visible, view, main, panel, onClose, onBack, focusMain, extras, opensWithKeyboard = true }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const bottomInset = insets.bottom;

  const t = useSharedValue(0); // 0 below the screen, 1 open
  const sheetH = useSharedValue(0);
  const kb = useSharedValue(0); // the keyboard, followed smoothly
  const mainH = useSharedValue(0);
  const extra = useSharedValue(Math.max(0, lastKeyboardHeight - bottomInset));
  const p = useSharedValue(0); // 0 main page, 1 a panel
  const panelKb = useSharedValue(0); // 1: the keyboard is up for a panel's own box
  const viewRef = useRef(view);
  viewRef.current = view;
  const waitingToOpen = useRef(false);
  const contentMeasured = useRef(false);
  const keyboardSeen = useRef(false);
  // Whether the keyboard was up when a panel opened: back on the main page it
  // comes back only then (a sheet opened without it stays down).
  const keyboardUp = useRef(false);
  const keyboardOnMain = useRef(true);
  const noKeyboardTimer = useRef(null);

  const onClosed = () => {
    contentMeasured.current = false;
    sheetH.value = 0;
    setMounted(false);
  };
  const startOpen = () => {
    waitingToOpen.current = false;
    t.value = withTiming(1, { duration: reduced ? 150 : OPEN_MS, easing: SHEET_EASE });
  };

  // The keyboard.
  useEffect(() => {
    if (!mounted) return undefined;
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      const h = e?.endCoordinates?.height || 0;
      keyboardSeen.current = true;
      keyboardUp.current = true;
      if (h) lastKeyboardHeight = h;
      // Up for a box on a panel (not the main page coming back).
      if (viewRef.current !== 'main' && p.value > 0.99) panelKb.value = 1;
      kb.value = withTiming(h, { duration: ios ? e?.duration || 250 : 300, easing: SHEET_EASE });
      if (h && viewRef.current === 'main') extra.value = withTiming(Math.max(0, h - bottomInset), { duration: 250, easing: SHEET_EASE });
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => {
      keyboardUp.current = false;
      // Opened without a keyboard: once it's gone, a panel is the main page's height.
      if (!opensWithKeyboard && viewRef.current === 'main') extra.value = withTiming(0, { duration: 250, easing: SHEET_EASE });
      kb.value = withTiming(0, { duration: ios ? e?.duration || 250 : 300, easing: SHEET_EASE });
    });
    return () => { show.remove(); hide.remove(); };
  }, [mounted]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (visible) {
      setMounted(true);
      t.value = 0;
      // The keyboard opens with the sheet: aim for where it will be. If none
      // comes (a hardware keyboard), settle down to the bottom instead.
      kb.value = opensWithKeyboard ? lastKeyboardHeight : 0;
      // A panel takes the keyboard's room; with no keyboard up, none.
      extra.value = opensWithKeyboard ? Math.max(0, lastKeyboardHeight - bottomInset) : 0;
      p.value = 0;
      panelKb.value = 0;
      mainH.value = 0;
      keyboardSeen.current = false;
      clearTimeout(noKeyboardTimer.current);
      if (opensWithKeyboard) noKeyboardTimer.current = setTimeout(() => {
        if (!keyboardSeen.current) kb.value = withTiming(0, { duration: 260, easing: SHEET_EASE });
      }, 900);
      waitingToOpen.current = true; // once the sheet and its page have measured themselves
    } else if (mounted) {
      Keyboard.dismiss();
      t.value = withTiming(0, { duration: reduced ? 100 : CLOSE_MS, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(onClosed)();
      });
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(noKeyboardTimer.current), []);

  // Changing pages.
  const firstView = useRef(true);
  useEffect(() => {
    if (firstView.current || !mounted) {
      firstView.current = false;
      return;
    }
    if (view === 'main') {
      // The keyboard comes back up as the panel goes: count on it now.
      panelKb.value = 0;
      const back = opensWithKeyboard ? keyboardSeen.current : keyboardOnMain.current;
      kb.value = back ? lastKeyboardHeight : 0;
      if (back) setTimeout(() => focusMain?.(), 0);
    } else {
      if (viewRef.current !== 'main' && p.value < 0.01) keyboardOnMain.current = keyboardUp.current;
      Keyboard.dismiss();
    }
    p.value = withTiming(view === 'main' ? 0 : 1, { duration: reduced ? 120 : PAGE_MS, easing: SHEET_EASE });
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const backdropStyle = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, 0.6], [0, 1], 'clamp') }));
  const sheetStyle = useAnimatedStyle(() => {
    const kbLift = Math.max(0, kb.value - bottomInset);
    // A panel's own keyboard: the panel shortens by it (see frame), the
    // sheet rides up by it, so the top stays put.
    const panelLift = panelKb.value * kbLift;
    // Changing pages / on a panel: on its own timing, keyboard ignored.
    const lift = p.value > 0.001 ? extra.value * (1 - p.value) + panelLift : kbLift;
    return {
      opacity: sheetH.value > 0 ? 1 : 0, // hidden the frame before it has measured itself
      transform: [{ translateY: (1 - t.value) * (sheetH.value + lift + 40) - lift }],
    };
  });
  const frameStyle = useAnimatedStyle(() => {
    const panelLift = panelKb.value * Math.max(0, kb.value - bottomInset);
    return { height: mainH.value + extra.value * p.value - panelLift };
  });
  const panelStyle = useAnimatedStyle(() => {
    const panelLift = panelKb.value * Math.max(0, kb.value - bottomInset);
    return { height: mainH.value + extra.value - panelLift };
  });

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={view === 'main' ? onClose : onBack} statusBarTranslucent>
      <Animated.View style={[styles.backdrop, backdropStyle]} />
      <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View
        style={[styles.sheet, { paddingBottom: bottomInset + SIZES.spacing_base }, sheetStyle]}
        onLayout={(e) => {
          sheetH.value = e.nativeEvent.layout.height;
          if (waitingToOpen.current && contentMeasured.current) startOpen();
        }}
      >
        <View style={styles.grabber} />
        <SheetPager viewKey={view} frameStyle={frameStyle}>
          {view === 'main' ? (
            <View
              onLayout={(e) => {
                const h = e.nativeEvent.layout.height;
                if (!contentMeasured.current) {
                  contentMeasured.current = true;
                  mainH.value = h;
                } else {
                  mainH.value = withTiming(h, { duration: 260, easing: SHEET_EASE });
                }
              }}
            >
              {main}
            </View>
          ) : (
            <Animated.View style={panelStyle}>{panel}</Animated.View>
          )}
        </SheetPager>
      </Animated.View>
      {extras}
      <AppDialogHost />
    </Modal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(28,40,51,0.35)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_sm,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
    backgroundColor: COLORS.surface,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 16,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    marginBottom: SIZES.spacing_md,
  },
}));
