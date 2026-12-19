import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

/**
 * A short note at the bottom of the screen, from anywhere in the app (it
 * stays up while screens change, e.g. "Saved to drafts" as the composer
 * closes), with an optional action such as Undo. One at a time: a new one
 * replaces the last.
 *
 *   showAppToast({ text: 'Draft deleted', actionLabel: 'Undo', onAction })
 *
 * Mount <AppToastHost /> once, above the screens (App.js).
 */
let current = null;
const listeners = new Set();

/**
 * Only for news that has no place on screen (the screen it's about has
 * closed, or a sign-in failed). A change you can see in a list shows there
 * instead (a glow, an Undo row in its place).
 *
 * @param {{ text: string, icon?: string, tone?: 'ok' | 'error', actionLabel?: string, onAction?: () => void, duration?: number }} toast
 */
export function showAppToast(toast) {
  current = { ...toast, key: Date.now() };
  listeners.forEach((l) => l(current));
}

export function hideAppToast() {
  current = null;
  listeners.forEach((l) => l(null));
}

export function AppToastHost() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState(current);
  const [shown, setShown] = useState(null); // stays while fading out
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef(null);

  useEffect(() => {
    listeners.add(setToast);
    return () => listeners.delete(setToast);
  }, []);

  useEffect(() => {
    clearTimeout(timer.current);
    if (toast) {
      setShown(toast);
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, friction: 9, tension: 90, useNativeDriver: true }).start();
      timer.current = setTimeout(hideAppToast, toast.duration || (toast.actionLabel ? 5000 : 2500));
    } else {
      Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setShown(null));
    }
    return () => clearTimeout(timer.current);
  }, [toast, anim]);

  if (!shown) return null;
  return (
    <Animated.View
      pointerEvents={toast ? 'box-none' : 'none'}
      style={[
        styles.row,
        { bottom: insets.bottom + 96 },
        { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] },
      ]}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
    >
      {/* A small pill, sized to its words, in the middle. */}
      <View style={styles.toast}>
        <Feather
          name={shown.icon || (shown.tone === 'error' ? 'alert-circle' : 'check-circle')}
          size={15}
          color={shown.tone === 'error' ? '#F4A59A' : '#8FD3B0'}
        />
        <Text style={styles.text} numberOfLines={2}>{shown.text}</Text>
        {!!shown.actionLabel && (
          <TouchableOpacity
            style={styles.actionHit}
            onPress={() => { hideAppToast(); shown.onAction?.(); }}
            hitSlop={10}
            accessibilityRole="button"
          >
            <Text style={styles.action}>{shown.actionLabel}</Text>
          </TouchableOpacity>
        )}
      </View>
    </Animated.View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  row: {
    position: 'absolute',
    left: SIZES.spacing_lg,
    right: SIZES.spacing_lg,
    alignItems: 'center',
  },
  toast: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingLeft: SIZES.spacing_md,
    paddingRight: SIZES.spacing_base,
    paddingVertical: 8,
    borderRadius: SIZES.radius_full,
    backgroundColor: 'rgba(30, 44, 57, 0.94)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 6,
  },
  text: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.white,
    includeFontPadding: false,
  },
  actionHit: {
    marginLeft: 2,
    paddingLeft: SIZES.spacing_sm,
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(255,255,255,0.2)',
  },
  action: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_700Bold',
    color: '#F2A087',
    includeFontPadding: false,
  },
}));
