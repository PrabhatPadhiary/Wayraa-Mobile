import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Appearance, useColorScheme, useWindowDimensions, StyleSheet } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming, withDelay, Easing, useReducedMotion } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, COLORS_DARK, HEADER_TINT, HEADER_TINT_DARK } from '../constants';

/**
 * Light / dark theme for the whole app.
 *
 * mode:   what the person picked: 'system' (follow the phone), 'light' or 'dark'.
 * scheme: what is showing now: 'light' or 'dark'.
 *
 * Screens read colours with useTheme() (inline colours) or a hook made by
 * themedStyles() (their StyleSheet). Both swap the moment the theme changes.
 */

const MODE_KEY = 'theme.mode.v1';

/**
 * Dark mode is out: every screen reads its colours from the theme. (Set to
 * false to pin release builds to light again; development builds always
 * follow the phone.)
 */
export const DARK_MODE_READY = true;
const DEFAULT_MODE = DARK_MODE_READY || __DEV__ ? 'system' : 'light';

const THEMES = {
  light: { scheme: 'light', isDark: false, colors: COLORS, headerTint: HEADER_TINT, statusBar: 'dark-content' },
  dark: { scheme: 'dark', isDark: true, colors: COLORS_DARK, headerTint: HEADER_TINT_DARK, statusBar: 'light-content' },
};

const ThemeContext = createContext({ ...THEMES.light, mode: 'light', setMode: () => {}, revealMode: () => {} });

export function ThemeProvider({ children }) {
  const [mode, setModeState] = useState(DEFAULT_MODE);
  const phone = useColorScheme();

  // Remembered choice (only once dark mode is out, or while developing).
  useEffect(() => {
    if (!DARK_MODE_READY && !__DEV__) return;
    AsyncStorage.getItem(MODE_KEY)
      .then((saved) => { if (saved === 'light' || saved === 'dark' || saved === 'system') setModeState(saved); })
      .catch(() => {});
  }, []);

  // Native parts (keyboard, alerts, date pickers) follow the same choice.
  useEffect(() => {
    Appearance.setColorScheme(mode === 'system' ? 'auto' : mode);
  }, [mode]);

  const setMode = useCallback((next) => {
    setModeState(next);
    AsyncStorage.setItem(MODE_KEY, next).catch(() => {});
  }, []);

  const scheme = mode === 'system' ? (phone === 'dark' ? 'dark' : 'light') : mode;

  // Change mode with a circular reveal: the new page colour grows from
  // `origin` (window x/y, e.g. the light bulb) over the screen, the theme
  // swaps under it, then it fades away. Same scheme: no reveal.
  const [reveal, setReveal] = useState(null);
  const schemeRef = useRef(scheme);
  schemeRef.current = scheme;
  const revealMode = useCallback((next, origin) => {
    const nextScheme = next === 'system' ? (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light') : next;
    if (nextScheme === schemeRef.current || !origin) { setMode(next); return; }
    setReveal({ next, x: origin.x, y: origin.y, color: THEMES[nextScheme].colors.backgroundWarm, key: Date.now() });
  }, [setMode]);

  const value = useMemo(() => ({ ...THEMES[scheme], mode, setMode, revealMode }), [scheme, mode, setMode, revealMode]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
      {reveal && (
        <ThemeReveal
          key={reveal.key}
          x={reveal.x}
          y={reveal.y}
          color={reveal.color}
          onCovered={() => setMode(reveal.next)}
          onDone={() => setReveal(null)}
        />
      )}
    </ThemeContext.Provider>
  );
}

/** The circle of the new page colour (see revealMode). */
function ThemeReveal({ x, y, color, onCovered, onDone }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  // Big enough to reach the farthest corner from the origin.
  const r = Math.ceil(Math.hypot(Math.max(x, width - x), Math.max(y, height - y))) + 8;
  const grow = useSharedValue(reduced ? 1 : 0);
  const fade = useSharedValue(reduced ? 0 : 1);
  useEffect(() => {
    const out = () => {
      // Give the screens a beat to redraw in the new colours, then fade.
      fade.value = withDelay(160, withTiming(0, { duration: 360 }, (done) => { if (done) scheduleOnRN(onDone); }));
    };
    if (reduced) {
      fade.value = withTiming(1, { duration: 120 }, () => {
        scheduleOnRN(onCovered);
        fade.value = withDelay(120, withTiming(0, { duration: 200 }, (done) => { if (done) scheduleOnRN(onDone); }));
      });
      return;
    }
    grow.value = withTiming(1, { duration: 720, easing: Easing.bezier(0.4, 0, 0.2, 1) }, (done) => {
      if (!done) return;
      scheduleOnRN(onCovered);
      scheduleOnRN(out);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ scale: Math.max(0.001, grow.value) }],
  }));
  return (
    <Reanimated.View
      pointerEvents="none"
      style={[
        revealStyles.circle,
        { left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: color },
        style,
      ]}
    />
  );
}

const revealStyles = StyleSheet.create({
  circle: {
    position: 'absolute',
    zIndex: 9999,
    elevation: 9999,
  },
});

/** { colors, isDark, scheme, headerTint, statusBar, mode, setMode } */
export function useTheme() {
  return useContext(ThemeContext);
}

/**
 * Themed StyleSheet. Write the styles as a function of the colours, once, at
 * module level; call the returned hook inside each component that uses them:
 *
 *   const useStyles = themedStyles((COLORS) => StyleSheet.create({ ... }));
 *   function Card() { const styles = useStyles(); ... }
 *
 * `make` gets (colors, isDark). Each theme's sheet is built once and reused.
 */
export function themedStyles(make) {
  const cache = {};
  return function useThemedStyles() {
    const { scheme, colors, isDark } = useContext(ThemeContext);
    if (!cache[scheme]) cache[scheme] = make(colors, isDark);
    return cache[scheme];
  };
}
