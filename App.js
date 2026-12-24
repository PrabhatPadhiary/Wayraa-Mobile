import { useEffect, useMemo, useState } from 'react';
import { useFonts } from 'expo-font';
import { Ionicons, Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
} from '@expo-google-fonts/poppins';
// Ticket details on Create trip (dates, labels, the stamp).
import { DMMono_400Regular, DMMono_500Medium } from '@expo-google-fonts/dm-mono';
// Handwriting on the Memories book's pages.
import { Caveat_600SemiBold, Caveat_700Bold } from '@expo-google-fonts/caveat';
import { View, Text, StyleSheet, LogBox } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { NavigationContainer, createNavigationContainerRef, CommonActions, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { tripOpenParams } from './src/utils/notificationTarget';
import * as Linking from 'expo-linking';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './src/config';
import { getStoredUser, setupNotificationHandler, onNotificationOpened, likesAccountChanged, seedMyPhoto, homeTabName, isAgencyMode, switchToSide } from './src/services';
import { hydrateCache } from './src/services/cache';
import { clearSavedPlacePhotos } from './src/services/placePhotoStore';
import OfflineBanner from './src/components/OfflineBanner';
import './src/config/offlineFetch';
import { AppDialogHost } from './src/components/AppDialog';
import { SignInHost } from './src/components/SignInHost';
import { WelcomeBurstHost } from './src/components/WelcomeBurst';
import { WebPageHost } from './src/components/WebPageHost';
import { AppToastHost } from './src/components/AppToast';
import { PassFlipHost } from './src/components/PassFlipOverlay';
import { TicketHomeHost } from './src/components/TicketHomeOverlay';
import { TipsHost } from './src/components/Tips';
import WayraaLoader from './src/components/WayraaLoader';
import { preloadPublic, preloadSignedIn, waitForHomePreload, restoreHomeSnapshot } from './src/services/homePreload';
import { isBrowsingAsGuest } from './src/utils/authNavigation';
import { HOME_STATIC_IMAGES } from './src/screens/ExploreScreen';
import { WelcomeScreen, LoginScreen, SignUpScreen, WriteJournalScreen, CreateTripScreen } from './src/screens';
import { MainTabs } from './src/navigation';
import { BottomBarProvider } from './src/context/BottomBarContext';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';

/** The navigator's own colours (screen backgrounds between transitions) follow the theme. */
function ThemedNavigationContainer({ children, ...props }) {
  const { isDark, colors } = useTheme();
  const theme = useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.accent,
        background: colors.backgroundWarm,
        card: colors.surface,
        text: colors.textPrimary,
        border: colors.border,
        notification: colors.accent,
      },
    };
  }, [isDark, colors]);
  return <NavigationContainer theme={theme} {...props}>{children}</NavigationContainer>;
}
import { COLORS, SIZES } from './src/constants';

/**
 * Branded loading screen — shown while fonts and Firebase auth state load.
 * The words wait for the fonts: before Poppins is loaded, Android would draw
 * "wayraa." in its default font for a moment (the logo shows meanwhile).
 */
function LoadingScreen({ fontsReady }) {
  // Follows the theme from the first frame (night slate in dark mode).
  const { colors } = useTheme();
  return (
    <SafeAreaProvider>
      <View style={[styles.loading, { backgroundColor: colors.backgroundWarm }]}>
        <View style={styles.loadingContent}>
          {/* The logo, animated: rings ripple, the sun bobs, the waves sway. */}
          <WayraaLoader size={220} />
          {/* Kept the same height either way, so the logo doesn't jump. */}
          <View style={[styles.loadingWords, !fontsReady && styles.loadingWordsHidden]}>
            {fontsReady && (
              <>
                <Text style={[styles.loadingBrand, { color: colors.textPrimary }]}>
                  wayraa<Text style={styles.loadingBrandDot}>.</Text>
                </Text>
                <Text style={styles.loadingTagline}>Plan trips together</Text>
              </>
            )}
          </View>
        </View>
      </View>
    </SafeAreaProvider>
  );
}

const Stack = createNativeStackNavigator();

// Expo Go: expo-notifications warns on load that push isn't available there
// (we skip push in Expo Go ourselves). Hide just those two notices in
// development; they never show in a real build.
LogBox.ignoreLogs([
  '`expo-notifications` functionality is not fully supported in Expo Go',
  '[expo-notifications] Push notifications (remote notifications) are unavailable in Expo Go',
]);
const navigationRef = createNavigationContainerRef();

/** The trip open on screen, if any (its updates already show live there). */
function openTripId() {
  const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : null;
  return route?.name === 'TripDetail' ? route.params?.tripId : null;
}

/** The story open on screen, if any. */
function openJournalId() {
  const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : null;
  return route?.name === 'JournalDetail' ? route.params?.journalId : null;
}

// While the app is open: show notifications, except for the trip / story you're on.
setupNotificationHandler(openTripId, openJournalId);

/**
 * Tapping a notification opens its trip, or for a like / comment / reply its
 * story at the comments (once the app is up and you're signed in).
 */
let pendingOpen = null;
function openTripFromNotification(data) {
  if (!data?.tripId && !data?.journalId && !['report', 'agency_new', 'agency_verified'].includes(data?.type)) return;
  const root = navigationRef.isReady() ? navigationRef.getRootState() : null;
  const signedIn = root?.routes?.some((r) => r.name === 'Main');
  if (!signedIn) {
    pendingOpen = data; // the app is still starting: open it once ready
    return;
  }
  pendingOpen = null;
  // For the other side (e.g. an agency trip while on your personal side):
  // switch sides first (the usual "Switching to…" cover), then open it.
  if (data.side === 'agency' || data.side === 'personal') {
    const wait = switchToSide(data.side === 'agency');
    if (wait > 0) {
      setTimeout(() => openTripFromNotification({ ...data, side: undefined }), wait);
      return;
    }
  }
  // Your agency was verified (sent with side "agency", so already switched):
  // the agency's Profile tab, with the tick.
  if (data.type === 'agency_verified') {
    navigationRef.navigate('Main', { screen: 'Profile', params: { screen: 'ProfileHome' } });
    return;
  }
  // Moderators: a new report opens Reports.
  if (data.type === 'report') {
    navigationRef.navigate('Main', { screen: homeTabName(), params: { screen: 'Reports', initial: false } });
    return;
  }
  // Moderators: a new agency opens Agencies to verify.
  if (data.type === 'agency_new') {
    navigationRef.navigate('Main', { screen: homeTabName(), params: { screen: 'VerifyAgencies', initial: false } });
    return;
  }
  if (data.journalId) {
    if (openJournalId() === data.journalId) return;
    navigationRef.navigate('Main', {
      // Agency mode has no Community tab: the story opens on the Dashboard.
      screen: isAgencyMode() ? 'Dashboard' : 'Community',
      params: {
        screen: 'JournalDetail',
        // A story from your trip opens at the top; likes and comments at the comments.
        params: { journalId: data.journalId, title: data.journalTitle, focusComments: data.type !== 'trip_story' },
        initial: false,
      },
    });
    return;
  }
  // "How was your trip?" (the day after it ended): write a story about it.
  if (data.type === 'story_prompt') {
    navigationRef.navigate('WriteJournal', { tripId: data.tripId });
    return;
  }
  // Each kind opens its own spot (see tripOpenParams).
  const target = tripOpenParams(data);
  if (openTripId() === data.tripId) {
    // Already on that trip: move it to the notification's spot.
    if (target.initialTab) navigationRef.dispatch(CommonActions.setParams(target));
    return;
  }
  navigationRef.navigate('Main', {
    screen: 'MyTrips',
    params: {
      screen: 'TripDetail',
      params: { tripId: data.tripId, tripName: data.tripName, ...target },
      initial: false,
    },
  });
}

// Logo screen timing: shown at least MIN so it never just flashes, and while
// the home page preloads, but never longer than MAX (slow network). With a
// saved copy of the home page on the phone (any start after the first), Home
// can open filled straight away, so the logo only shows for QUICK.
const SPLASH_MIN_MS = 1200;
const SPLASH_MAX_MS = 4000;
const SPLASH_QUICK_MS = 450;
const launchedAt = Date.now();

clearSavedPlacePhotos();

// Start loading the public parts of the home page right away.
preloadPublic(HOME_STATIC_IMAGES);

/**
 * Links that open the app: an invite opens the Join trip screen.
 *  - https://wayraa.com/join/<inviteId>  (Android: verified App Link, opens the
 *    app directly once installed; otherwise the website's join page)
 *  - wayraa://join/<inviteId>            (installed app; the website's
 *    "Open in Wayraa app" button uses this)
 *  - exp://<host>/--/join/<inviteId>     (Expo Go, via Linking.createURL)
 * On iPhone https links still open the website until Universal Links are set
 * up (needs an Apple Developer account). Links can also be pasted into
 * My Trips → Join a trip.
 */
const linking = {
  // https://wayraa.com/join/<id>, trip links (https://wayraa.com/t/<id>) and
  // shared stories (https://wayraa.com/community/journal/<id>) open here directly on Android
  // (App Links: app.json intentFilters + wayraa.com/.well-known/assetlinks.json).
  prefixes: [Linking.createURL('/'), 'wayraa://', 'https://wayraa.com'],
  config: {
    screens: {
      Main: {
        screens: {
          MyTrips: {
            // Put the My Trips list underneath a linked Join screen (and the
            // trip it opens), so back goes to the list. Without it the stack
            // held only Join → TripDetail: back fell through to Home, and the
            // My Trips tab kept reopening that trip until the app restarted.
            initialRouteName: 'MyTripsHome',
            screens: {
              JoinTrip: 'join/:inviteId',
              // A trip's public link: the plan, or the trip itself if you're on it.
              PublicTrip: 't/:shareId',
            },
          },
          // A shared story opens on the Community tab, its list underneath
          // (so back goes to Community, not out of the app).
          Community: {
            initialRouteName: 'CommunityHome',
            screens: {
              JournalDetail: 'community/journal/:journalId',
            },
          },
        },
      },
    },
  },
};

export default function App() {
  const [fontsLoaded] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
    DMMono_400Regular,
    DMMono_500Medium,
    Caveat_600SemiBold,
    Caveat_700Bold,
    // The icon fonts too, up front: otherwise each loads the first time a
    // screen uses it (icons pop in late; in a dev build that's a download
    // from Metro, which fails offline).
    ...Ionicons.font,
    ...Feather.font,
    ...MaterialCommunityIcons.font,
  });

  const [isAuthReady, setIsAuthReady] = useState(false);
  const [initialRoute, setInitialRoute] = useState('Welcome');
  const [storedUser, setStoredUser] = useState(null);
  const [preloadDone, setPreloadDone] = useState(false);
  const [hasSnapshot, setHasSnapshot] = useState(false);

  useEffect(() => {
    // Listen for Firebase auth state
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      // Hearts on stories: this account's likes (or none signed out).
      likesAccountChanged(firebaseUser?.uid || null);
      if (firebaseUser) {
        // Your saved trips, favourites and profile, so screens open filled.
        await hydrateCache(firebaseUser.uid);
        // Your photo from the saved profile, so Home has it from the start.
        const savedPhoto = seedMyPhoto();
        // User is signed in — check for stored user data
        const user = await getStoredUser();
        if (user) {
          setStoredUser(user);
          setInitialRoute('Main');
          // Your trips and favourites for the home page, while the logo shows.
          preloadSignedIn(savedPhoto !== undefined ? savedPhoto : (firebaseUser.photoURL || user.photoUrl), firebaseUser.uid);
          setHasSnapshot(await restoreHomeSnapshot(firebaseUser.uid));
        } else {
          setHasSnapshot(await restoreHomeSnapshot(null));
        }
      } else {
        // Looking around as a guest last time: straight back to Home.
        if (await isBrowsingAsGuest()) setInitialRoute('Main');
        setHasSnapshot(await restoreHomeSnapshot(null));
      }
      setIsAuthReady(true);
    });

    return unsubscribe;
  }, []);

  // Notification taps, including the one that opened the app.
  useEffect(() => onNotificationOpened(openTripFromNotification), []);

  // Once signed-in state is known, keep the logo up until the home page's
  // data and photos are in (within the min / max times above).
  useEffect(() => {
    if (!isAuthReady) return undefined;
    let cancelled = false;
    const elapsed = Date.now() - launchedAt;
    const wait = hasSnapshot
      // Home has its saved copy: go now; fresh data fills in on the page.
      ? new Promise((resolve) => setTimeout(resolve, Math.max(0, SPLASH_QUICK_MS - elapsed)))
      : Promise.all([
        waitForHomePreload(Math.max(0, SPLASH_MAX_MS - elapsed)),
        new Promise((resolve) => setTimeout(resolve, Math.max(0, SPLASH_MIN_MS - elapsed))),
      ]);
    wait.then(() => { if (!cancelled) setPreloadDone(true); });
    return () => { cancelled = true; };
  }, [isAuthReady, hasSnapshot]);

  if (!fontsLoaded || !isAuthReady || !preloadDone) {
    return (
      <SafeAreaProvider>
        <ThemeProvider>
          <LoadingScreen fontsReady={fontsLoaded} />
        </ThemeProvider>
      </SafeAreaProvider>
    );
  }

  return (
    // Gesture handler root: native-thread gestures (e.g. swipeable trip cards).
    <GestureHandlerRootView style={styles.root}>
    <ThemeProvider>
    <SafeAreaProvider>
      <BottomBarProvider>
        <ThemedNavigationContainer
          ref={navigationRef}
          linking={linking}
          onReady={() => { if (pendingOpen) openTripFromNotification(pendingOpen); }}
          onStateChange={() => { if (pendingOpen) openTripFromNotification(pendingOpen); }}
        >
          <Stack.Navigator
            initialRouteName={initialRoute}
            screenOptions={{ headerShown: false }}
          >
            <Stack.Screen name="Welcome" component={WelcomeScreen} />
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="SignUp" component={SignUpScreen} />
            <Stack.Screen
              name="Main"
              component={MainTabs}
              initialParams={{ user: storedUser }}
              options={{ gestureEnabled: false }}
            />
            {/* Story composer: full screen over the tabs, sliding up like a
                "new post". A plain card, not a native modal: leaving an iOS
                fullScreenModal into a nested tab screen could leave the safe-area
                insets stale and push the whole app down. */}
            {/* Create a trip: over the tabs, sliding up, so a tab button can't
                drop a half-made trip (it also asks before discarding). */}
            <Stack.Screen
              name="CreateTrip"
              component={CreateTripScreen}
              options={{ animation: 'slide_from_bottom', gestureEnabled: false }}
            />
            <Stack.Screen
              name="WriteJournal"
              component={WriteJournalScreen}
              options={{ animation: 'slide_from_bottom', gestureEnabled: false }}
            />
          </Stack.Navigator>
        </ThemedNavigationContainer>
        {/* "You're offline" pill, above the screens (touches pass through). */}
        <OfflineBanner />
        {/* One-time tips (useTip): a spotlight on a button, above the screens. */}
        <TipsHost />
        {/* A new, joined or copied trip's ticket flipping into its pass (showPassFlip). */}
        <PassFlipHost />
        {/* Back from a trip page: its ticket shrinks onto its My Trips pass. */}
        <TicketHomeHost />
        {/* Short notes like "Saved to drafts" (showAppToast), over the screens. */}
        <AppToastHost />
        {/* Sign in on a sheet over the page you're on (showSignIn). */}
        <SignInHost />
        {/* Signed in: the button grows into "Welcome back" (playWelcome). */}
        <WelcomeBurstHost />
        {/* Wayraa's own web pages (privacy, terms, About) as in-app pages (openWebPage). */}
        <WebPageHost />
        {/* Wayraa's own alerts and menus (showAlert), above everything. */}
        <AppDialogHost />
      </BottomBarProvider>
    </SafeAreaProvider>
    </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  loading: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Same size and type as the Welcome screen's splash, so the logo looks
  // the same whether or not you're signed in.
  loadingContent: {
    alignItems: 'center',
  },
  loadingWords: {
    alignItems: 'center',
    minHeight: 104, // wordmark (24 gap + 56) + tagline (~22)
  },
  loadingWordsHidden: {
    opacity: 0,
  },
  loadingBrand: {
    marginTop: SIZES.spacing_lg,
    fontSize: 40,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    letterSpacing: -1,
    marginBottom: 2,
  },
  loadingBrandDot: {
    color: COLORS.accent,
  },
  loadingTagline: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.accent,
    letterSpacing: 0.5,
  },
});
