import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants';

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
 * @param {{ text: string, icon?: string, actionLabel?: string, onAction?: () => void, duration?: number }} toast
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
        styles.toast,
        { bottom: insets.bottom + 96 },
        { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }] },
      ]}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
    >
      <Feather name={shown.icon || 'check-circle'} size={17} color={COLORS.white} />
      <Text style={styles.text} numberOfLines={2}>{shown.text}</Text>
      {!!shown.actionLabel && (
        <TouchableOpacity
          onPress={() => { hideAppToast(); shown.onAction?.(); }}
          hitSlop={10}
          accessibilityRole="button"
        >
          <Text style={styles.action}>{shown.actionLabel}</Text>
        </TouchableOpacity>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: SIZES.spacing_lg,
    right: SIZES.spacing_lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.primary,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  text: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.white,
    includeFontPadding: false,
  },
  action: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_700Bold',
    color: '#F2A087',
    includeFontPadding: false,
  },
});
