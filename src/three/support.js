import { TurboModuleRegistry } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

/**
 * Whether this build of the app has the 3D pieces (expo-gl and Skia). An
 * older build without them gets the flat shelf instead; importing them
 * there would crash, so the 3D code is only required once this says yes.
 */
let ok = null;
export function has3D() {
  if (ok == null) {
    try {
      ok = !!requireOptionalNativeModule('ExpoGL') && !!TurboModuleRegistry.get('RNSkiaModule');
    } catch {
      ok = false;
    }
  }
  return ok;
}
