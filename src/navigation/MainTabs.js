import React, { useEffect } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AppTabBar } from '../components';
import { MAIN_TABS, AGENCY_TABS } from '../constants';
import {
  ExploreScreen,
  MyTripsScreen,
  FavoritesScreen,
  CommunityScreen,
  DestinationDetailScreen,
  CategoryResultsScreen,
  PlaceDetailScreen,
  ActivityDetailScreen,
  TripDetailScreen,
  JoinTripScreen,
  ProfileScreen,
  JournalDetailScreen,
  DestinationPlacesScreen,
  NearbyPlacesScreen,
  UserProfileScreen,
  MyStoriesScreen,
  MemoriesScreen,
  LikedStoriesScreen,
  BlockedPeopleScreen,
  ReportsScreen,
  SettingsScreen,
  AgencyProfileScreen,
  VerifyAgenciesScreen,
  PublicTripScreen,
  TripIdeasScreen,
  NotificationsScreen,
  AgencyDashboardScreen,
  AgencyAccountScreen,
} from '../screens';
import { registerForPushNotifications, watchPushToken, useAgencyMode } from '../services';
import { AccountSwitchCover } from '../components/AccountSwitch';
import useAuth from '../hooks/useAuth';
import { StyleSheet } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { BlurTargetProvider, useRegisterBlurTarget } from '../context/BlurTargetContext';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const commonStackOptions = { headerShown: false };

/**
 * Each tab owns its own native stack, so a tab remembers the screen it was on
 * (e.g. a destination detail) when you switch away and come back.
 * DestinationDetail lives in the Explore stack.
 */
/**
 * A trip idea opened from its card (route.params.origin): no slide-in. The
 * page draws over the screen below it while the card's photo grows to fill
 * it (TripIdeaView), and shrinks it back on close. Opened from a link: as usual.
 */
const publicTripOptions = ({ route }) => (route?.params?.origin
  ? { presentation: 'transparentModal', animation: 'none', gestureEnabled: false }
  : {});

function ExploreStack({ route }) {
  const user = route?.params?.user;
  return (
    <Stack.Navigator screenOptions={commonStackOptions}>
      <Stack.Screen name="ExploreHome" component={ExploreScreen} initialParams={{ user }} />
      <Stack.Screen name="DestinationDetail" component={DestinationDetailScreen} />
      {/* All places / search inside a destination. */}
      <Stack.Screen name="DestinationPlaces" component={DestinationPlacesScreen} />
      <Stack.Screen name="CategoryResults" component={CategoryResultsScreen} />
      {/* Home's "Near you" → See all. */}
      <Stack.Screen name="NearbyPlaces" component={NearbyPlacesScreen} />
      <Stack.Screen name="PlaceDetail" component={PlaceDetailScreen} />
      <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} />
      {/* Stories that tag a place open from its page. */}
      <Stack.Screen name="JournalDetail" component={JournalDetailScreen} />
      {/* A story's author: their public profile. */}
      <Stack.Screen name="UserProfile" component={UserProfileScreen} />
      {/* The bell on Home: your notifications. A trip opened from one opens
          here too, on top of them: back returns to the notifications. */}
      <Stack.Screen name="Notifications" component={NotificationsScreen} />
      <Stack.Screen name="TripDetail" component={TripDetailScreen} />
      {/* Home's "Ready-made trips": the plan, through its public link. */}
      <Stack.Screen name="PublicTrip" component={PublicTripScreen} options={publicTripOptions} />
      <Stack.Screen name="TripIdeas" component={TripIdeasScreen} />
      <Stack.Screen name="AgencyProfile" component={AgencyProfileScreen} />
      {/* Reports to review, new agencies to verify: from the bell's
          notifications (and their push). */}
      <Stack.Screen name="Reports" component={ReportsScreen} />
      <Stack.Screen name="VerifyAgencies" component={VerifyAgenciesScreen} />
    </Stack.Navigator>
  );
}

function MyTripsStack() {
  return (
    <Stack.Navigator screenOptions={commonStackOptions}>
      <Stack.Screen name="MyTripsHome" component={MyTripsScreen} />
      {/* Every finished trip (My Trips' "See all" under Memories). */}
      <Stack.Screen name="Memories" component={MemoriesScreen} />
      <Stack.Screen name="TripDetail" component={TripDetailScreen} />
      {/* Saved places on a trip open the shared place page from this stack. */}
      <Stack.Screen name="PlaceDetail" component={PlaceDetailScreen} />
      <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} />
      {/* Stories that tag a place open from its page. */}
      <Stack.Screen name="JournalDetail" component={JournalDetailScreen} />
      {/* A story's author: their public profile. */}
      <Stack.Screen name="UserProfile" component={UserProfileScreen} />
      {/* "Add place" on a trip opens the destination here, in picking mode, so
          back returns to the trip instead of switching to the Explore tab. */}
      <Stack.Screen name="DestinationDetail" component={DestinationDetailScreen} />
      {/* All places / search inside a destination. */}
      <Stack.Screen name="DestinationPlaces" component={DestinationPlacesScreen} />
      {/* Joining a shared trip: from an invite link, or by pasting one. */}
      <Stack.Screen name="JoinTrip" component={JoinTripScreen} />
      {/* A trip's public link (wayraa.com/t/<id>): the plan, or the trip if you're on it. */}
      <Stack.Screen name="PublicTrip" component={PublicTripScreen} options={publicTripOptions} />
      <Stack.Screen name="TripIdeas" component={TripIdeasScreen} />
      {/* From a trip's share sheet: "Register as an agency". */}
      <Stack.Screen name="AgencyProfile" component={AgencyProfileScreen} />
    </Stack.Navigator>
  );
}

function FavoritesStack() {
  return (
    <Stack.Navigator screenOptions={commonStackOptions}>
      <Stack.Screen name="FavoritesHome" component={FavoritesScreen} />
      {/* Tapping a saved place opens its details. */}
      <Stack.Screen name="PlaceDetail" component={PlaceDetailScreen} />
      <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} />
      {/* Stories that tag a place open from its page. */}
      <Stack.Screen name="JournalDetail" component={JournalDetailScreen} />
      {/* A story's author: their public profile. */}
      <Stack.Screen name="UserProfile" component={UserProfileScreen} />
    </Stack.Navigator>
  );
}

/** The Profile tab: you, your stats and rank, and Settings behind the gear. */
function ProfileStack() {
  return (
    <Stack.Navigator screenOptions={commonStackOptions}>
      <Stack.Screen name="ProfileHome" component={ProfileScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      {/* From Settings: the travel agency profile (makes this an agency account). */}
      <Stack.Screen name="AgencyProfile" component={AgencyProfileScreen} />
      {/* From Settings: blocked people, and reports to review (admins). */}
      <Stack.Screen name="BlockedPeople" component={BlockedPeopleScreen} />
      <Stack.Screen name="Reports" component={ReportsScreen} />
      <Stack.Screen name="VerifyAgencies" component={VerifyAgenciesScreen} />
      {/* Your stories on the profile, and what a report points at. */}
      <Stack.Screen name="JournalDetail" component={JournalDetailScreen} />
      <Stack.Screen name="UserProfile" component={UserProfileScreen} />
      <Stack.Screen name="PlaceDetail" component={PlaceDetailScreen} />
      <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} />
    </Stack.Navigator>
  );
}

function CommunityStack() {
  return (
    <Stack.Navigator screenOptions={commonStackOptions}>
      <Stack.Screen name="CommunityHome" component={CommunityScreen} />
      {/* The Community menu (and Profile → Your stories): your stories and
          drafts, liked, blocked. */}
      <Stack.Screen name="MyStories" component={MyStoriesScreen} />
      <Stack.Screen name="LikedStories" component={LikedStoriesScreen} />
      <Stack.Screen name="BlockedPeople" component={BlockedPeopleScreen} />
      <Stack.Screen name="JournalDetail" component={JournalDetailScreen} />
      {/* A story's author: their public profile. */}
      <Stack.Screen name="UserProfile" component={UserProfileScreen} />
      {/* Places mentioned in a journal open the shared place page. */}
      <Stack.Screen name="PlaceDetail" component={PlaceDetailScreen} />
      <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} />
    </Stack.Navigator>
  );
}

// ── Agency mode (services/agencyMode): Dashboard, Trips, Profile ──

/** The agency's first tab: trips going on and coming up, the bell. */
function DashboardStack() {
  return (
    <Stack.Navigator screenOptions={commonStackOptions}>
      <Stack.Screen name="DashboardHome" component={AgencyDashboardScreen} />
      <Stack.Screen name="TripDetail" component={TripDetailScreen} />
      <Stack.Screen name="PlaceDetail" component={PlaceDetailScreen} />
      <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} />
      <Stack.Screen name="DestinationDetail" component={DestinationDetailScreen} />
      <Stack.Screen name="DestinationPlaces" component={DestinationPlacesScreen} />
      {/* The bell, and what its notifications open (as on Home). */}
      <Stack.Screen name="Notifications" component={NotificationsScreen} />
      <Stack.Screen name="JournalDetail" component={JournalDetailScreen} />
      <Stack.Screen name="UserProfile" component={UserProfileScreen} />
      <Stack.Screen name="AgencyProfile" component={AgencyProfileScreen} />
      <Stack.Screen name="Reports" component={ReportsScreen} />
      <Stack.Screen name="VerifyAgencies" component={VerifyAgenciesScreen} />
    </Stack.Navigator>
  );
}

/** The agency's Profile tab: the agency, the switch, Settings. */
function AgencyAccountStack() {
  return (
    <Stack.Navigator screenOptions={commonStackOptions}>
      <Stack.Screen name="ProfileHome" component={AgencyAccountScreen} />
      <Stack.Screen name="AgencyProfile" component={AgencyProfileScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} />
      <Stack.Screen name="BlockedPeople" component={BlockedPeopleScreen} />
      <Stack.Screen name="Reports" component={ReportsScreen} />
      <Stack.Screen name="VerifyAgencies" component={VerifyAgenciesScreen} />
      <Stack.Screen name="JournalDetail" component={JournalDetailScreen} />
      <Stack.Screen name="UserProfile" component={UserProfileScreen} />
      <Stack.Screen name="PlaceDetail" component={PlaceDetailScreen} />
      <Stack.Screen name="ActivityDetail" component={ActivityDetailScreen} />
    </Stack.Navigator>
  );
}

const STACKS = {
  Explore: ExploreStack,
  MyTrips: MyTripsStack,
  Favorites: FavoritesStack,
  Community: CommunityStack,
  Profile: ProfileStack,
};

/**
 * Each tab's screens sit in a BlurTargetView, so on Android the floating
 * bottom bar can really blur what's behind it (BlurTargetContext). A plain
 * View on iPhone. Made once per tab, so the screens never remount.
 */
function withBlurTarget(name, StackComponent) {
  function TabContent(props) {
    const register = useRegisterBlurTarget(name);
    return (
      <BlurTargetView ref={register} style={styles.tabContent} collapsable={false}>
        <StackComponent {...props} />
      </BlurTargetView>
    );
  }
  TabContent.displayName = `${name}Tab`;
  return TabContent;
}

const TAB_SCREENS = Object.fromEntries(
  Object.entries(STACKS).map(([name, Stack]) => [name, withBlurTarget(name, Stack)])
);
// Agency mode: Trips is the same stack (My Trips shows agency trips there).
const AGENCY_TAB_SCREENS = {
  Dashboard: withBlurTarget('Dashboard', DashboardStack),
  MyTrips: TAB_SCREENS.MyTrips,
  Profile: withBlurTarget('Profile', AgencyAccountStack),
};

const styles = StyleSheet.create({
  tabContent: { flex: 1 },
});

/**
 * MainTabs — bottom-tab navigator with one persistent custom glass tab bar
 * (AppTabBar). Each tab is a native stack (see above).
 */
export default function MainTabs({ route }) {
  const user = route?.params?.user;
  const { user: firebaseUser } = useAuth();
  const uid = firebaseUser?.uid || null;

  // Signed in (at app start, or later from a guest's "Sign in": the tabs
  // stay, so this watches the account): ask for notifications the first
  // time, and register this phone for trip and story updates.
  useEffect(() => {
    if (!uid) return undefined;
    registerForPushNotifications();
    return watchPushToken();
  }, [uid]);

  // Agency mode switches the whole set of tabs (Profile → Switch account):
  // a new navigator, so each side starts at its first tab.
  const agencyMode = useAgencyMode();
  const tabs = agencyMode ? AGENCY_TABS : MAIN_TABS;
  const screens = agencyMode ? AGENCY_TAB_SCREENS : TAB_SCREENS;

  return (
    <BlurTargetProvider>
    <Tab.Navigator
      key={agencyMode ? 'agency' : 'personal'}
      tabBar={(props) => <AppTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarStyle: { position: 'absolute', backgroundColor: 'transparent', borderTopWidth: 0, elevation: 0 },
      }}
    >
      {tabs.map((tab) => (
        <Tab.Screen
          key={tab.key}
          name={tab.key}
          component={screens[tab.key]}
          initialParams={tab.key === 'Explore' ? { user } : undefined}
        />
      ))}
    </Tab.Navigator>
    <AccountSwitchCover />
    </BlurTargetProvider>
  );
}
