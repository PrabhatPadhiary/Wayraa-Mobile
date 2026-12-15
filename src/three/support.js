import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

/**
 * Whether this build of the app has the 3D pieces (expo-gl, and view-shot
 * for the covers' pictures). An older build without them gets the flat
 * shelf instead; importing them there would crash, so the 3D code is only
 * required once this says yes.
 */
let ok = null;
export function has3D() {
  if (ok == null) {
    try {
      ok = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoGL') && !!(TurboModuleRegistry.get('RNViewShot') || NativeModules.RNViewShot);
    } catch {
      ok = false;
    }
  }
  return ok;
}

/** What's missing for 3D (for the dev log). */
export function why3D() {
  let gl = false;
  try { gl = !!requireOptionalNativeModule('ExpoGL'); } catch {}
  const shot = !!(TurboModuleRegistry.get('RNViewShot') || NativeModules.RNViewShot);
  return `ExpoGL ${gl ? 'yes' : 'missing'}, RNViewShot ${shot ? 'yes' : 'missing'}`;
}
