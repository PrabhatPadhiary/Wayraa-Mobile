import AsyncStorage from '@react-native-async-storage/async-storage';

// "Explore as a guest" was chosen: next start opens Home, not Welcome.
// Cleared on log out (after a deliberate log out, Welcome is the right start).
const GUEST_KEY = 'wayraa_browsing_as_guest';

export async function isBrowsingAsGuest() {
  try {
    return (await AsyncStorage.getItem(GUEST_KEY)) === '1';
  } catch {
    return false;
  }
}

export function forgetGuestBrowsing() {
  return AsyncStorage.removeItem(GUEST_KEY).catch(() => {});
}

/**
 * Where the sign-in screens (Welcome, Login, SignUp) go when they're done.
 *
 * Opened from inside the app (a guest tapped "Sign in" on My trips, a story,
 * Favourites...): back to exactly where they were, now signed in. The tabs
 * underneath are kept, so they land on the same tab and screen, not Home.
 * Opened from a screen over the tabs (Create trip, as a guest tapping
 * Create): back to that screen, which carries on (creates the trip).
 *
 * Opened at app start (nothing underneath): into the app.
 */
const SIGN_IN_ROUTES = ['Welcome', 'Login', 'SignUp'];

/** The screen sign-in was opened from (the top one that isn't sign-in), or null. */
function openedFrom(navigation) {
  const routes = navigation.getState?.()?.routes || [];
  const from = [...routes].reverse().find((r) => !SIGN_IN_ROUTES.includes(r.name));
  return from?.name || null;
}

function backToApp(navigation, user) {
  const from = openedFrom(navigation);
  if (from === 'Main') navigation.popTo('Main');
  // merge: popTo would otherwise wipe that screen's params.
  else if (from) navigation.popTo(from, undefined, { merge: true });
  else navigation.replace('Main', { user });
}

/** Signed in (or account created). */
export function finishSignIn(navigation, user) {
  backToApp(navigation, user);
}

/** "Explore as a guest" / not now. */
export function continueAsGuest(navigation) {
  AsyncStorage.setItem(GUEST_KEY, '1').catch(() => {});
  backToApp(navigation, null);
}
