import { Dimensions } from 'react-native';

export { COLORS, COLORS_DARK, FONTS, SIZES, PALETTE, PALETTE_DARK } from './theme';

/**
 * Height of the cover photo on the trip detail screen (and its skeleton):
 * about 46% of the screen, so it scales with the device (~390px on iPhone 15).
 */
/** Top tab headers: a soft brand-blue wash fading into white. */
export const HEADER_TINT = ['#E8EEF3', '#F4F7F9', '#ffffff'];
export const HEADER_TINT_DARK = ['#1A2631', '#131C24', '#0E151B'];

export const TRIP_HERO_HEIGHT = Math.round(Dimensions.get('window').height * 0.38);

/**
 * Global bottom navigation tabs, shared across main screens.
 * `route` is the stack screen each tab maps to.
 */
export const MAIN_TABS = [
  { key: 'Explore', label: 'Home', icon: 'home-outline', activeIcon: 'home', route: 'Explore' },
  { key: 'MyTrips', label: 'My trips', icon: 'map-outline', activeIcon: 'map', route: 'MyTrips' },
  { key: 'Favorites', label: 'Favourites', icon: 'heart-outline', activeIcon: 'heart', route: 'Favorites' },
  { key: 'Community', label: 'Community', icon: 'people-outline', activeIcon: 'people', route: 'Community' },
  // Your photo as the icon (a person outline for guests): see AppTabBar.
  { key: 'Profile', label: 'Profile', icon: 'person-outline', activeIcon: 'person', route: 'Profile', avatar: true },
];

// Agency mode (services/agencyMode): the agency's tabs. Trips and Profile keep
// the same keys as above, so links into them work in both modes.
export const AGENCY_TABS = [
  { key: 'Dashboard', label: 'Dashboard', icon: 'grid-outline', activeIcon: 'grid', route: 'Dashboard' },
  { key: 'MyTrips', label: 'Trips', icon: 'map-outline', activeIcon: 'map', route: 'MyTrips' },
  // The agency's logo as the icon: see AppTabBar.
  { key: 'Profile', label: 'Agency', icon: 'briefcase-outline', activeIcon: 'briefcase', route: 'Profile', logo: true },
];
