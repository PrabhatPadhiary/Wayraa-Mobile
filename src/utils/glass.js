import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { isLiquidGlassAvailable, isGlassEffectAPIAvailable } from 'expo-glass-effect';

/**
 * Which glass this phone gets:
 *
 *  - 'liquid'  iPhone on iOS 26+: Apple's own Liquid Glass (expo-glass-effect).
 *  - 'blur'    older iPhones, and Android 12+: a real blur of what's behind
 *              (expo-blur), with our frost and sheen on top.
 *  - 'frost'   Android 11 and older: no blur (too slow there), a dense frost.
 *  - 'solid'   iPhone with "Reduce transparency" on: a plain opaque surface
 *              (no glass, no blur), as Apple asks.
 */

// Both checks, as the expo-glass-effect docs advise: some iOS 26 betas
// report Liquid Glass but lack the API and crash.
function liquidGlassSupported() {
  if (Platform.OS !== 'ios') return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}

const LIQUID_SUPPORTED = liquidGlassSupported();
/** Android 12+: real blur (older Android gets a dense frost instead). */
export const ANDROID_BLUR = Platform.OS === 'android' && Platform.Version >= 31;

/** Android blur method: a real blur on 12+, nothing on older (matches ANDROID_BLUR). */
export const ANDROID_BLUR_METHOD = 'dimezisBlurViewSdk31Plus';

/**
 * iPhone "Reduce transparency" (Accessibility): on, iOS draws blurs as a flat
 * opaque grey, so glass should become a plain solid surface instead.
 * Always false on Android (no such setting).
 */
export function useReduceTransparency() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((v) => { if (mounted) setOn(!!v); })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', (v) => setOn(!!v));
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);
  return on;
}

export function useGlassMode() {
  const reduceTransparency = useReduceTransparency();
  // Reduce transparency: a clean solid surface (iOS would turn a blur into
  // flat grey, and Apple asks apps to drop see-through glass then).
  if (reduceTransparency) return 'solid';
  if (LIQUID_SUPPORTED) return 'liquid';
  if (Platform.OS === 'android') return ANDROID_BLUR ? 'blur' : 'frost';
  return 'blur';
}
