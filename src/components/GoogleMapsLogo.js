import React from 'react';
import { Image, StyleSheet, Text } from 'react-native';
import { useTheme } from '../context/ThemeContext';

/**
 * Google's own "Google Maps" logo. Their terms ask for it wherever we show
 * their places (names, ratings, addresses, photos) without a Google map.
 * Keep the picture, its size (16-19 high) and the clear space around it as
 * they are: those are Google's rules too. Google gives the wordmark in dark
 * grey for light backgrounds and white for dark ones: in dark mode it's the
 * same picture, white.
 */
export default function GoogleMapsLogo({ style }) {
  const { isDark } = useTheme();
  return (
    <Image
      source={require('../../assets/google/google-maps.png')}
      style={[styles.logo, isDark && styles.logoOnDark, style]}
      resizeMode="contain"
      accessible
      accessibilityRole="image"
      accessibilityLabel="Google Maps"
    />
  );
}

/**
 * The same in plain words, which Google allows where space is tight (search
 * suggestions, a subtitle). Exactly "Google Maps", on one line, 12 or larger.
 */
export function GoogleMapsText({ style }) {
  const { isDark } = useTheme();
  return <Text style={[styles.text, isDark && styles.textOnDark, style]} numberOfLines={1}>Google Maps</Text>;
}

const styles = StyleSheet.create({
  logo: {
    width: 87,
    height: 16, // the smallest Google allows
    marginTop: 10,
    marginHorizontal: 10,
    marginBottom: 5,
  },
  logoOnDark: { tintColor: '#FFFFFF' },
  text: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    textAlign: 'right',
    fontSize: 12,
    color: '#5E5E5E',
    includeFontPadding: false,
  },
  textOnDark: { color: '#C9D1D8' },
});
