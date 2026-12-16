import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

/**
 * Remembers whether the 3D shelf works on this phone. A crash inside the
 * phone's graphics driver closes the app without any error JS could
 * catch, and My Trips would crash every time it opened. So before the 3D
 * shelf starts, this notes "trying"; once it has run a while (or the
 * shelf closes normally) it notes "ok". If the app finds "trying" on its
 * next start, the 3D shelf took the app down: this phone gets the flat
 * shelf from then on. A new app version tries 3D again (it may be fixed).
 */

const KEY = 'memories.3d';
const VERSION = Constants.expoConfig?.version || '';

let decided = null; // true: 3D, false: flat
let loading = null;

const save = (state) => AsyncStorage.setItem(KEY, JSON.stringify({ version: VERSION, state })).catch(() => {});

/** Whether to try the 3D shelf (resolves once; remembered for the session). */
export function may3D() {
  if (decided != null) return Promise.resolve(decided);
  if (!loading) {
    loading = AsyncStorage.getItem(KEY)
      .then((raw) => {
        let saved = null;
        try { saved = JSON.parse(raw); } catch { saved = null; }
        const bad = saved && saved.version === VERSION && (saved.state === 'trying' || saved.state === 'off');
        decided = !bad;
        return decided;
      })
      .catch(() => {
        decided = true;
        return decided;
      });
  }
  return loading;
}

/** What's known already (null until may3D has answered). */
export const known3D = () => decided;

/** The 3D shelf is about to start: written down before it does. */
export const starting3D = () => save('trying');

/** It ran fine. */
export const working3D = () => save('ok');

/** It failed (an error JS caught): the flat shelf from now on, this version. */
export function failed3D() {
  decided = false;
  save('off');
}
