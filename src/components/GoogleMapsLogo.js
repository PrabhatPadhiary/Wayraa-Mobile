import React from 'react';
import { Image, StyleSheet, Text } from 'react-native';

/**
 * Google's own "Google Maps" logo. Their terms ask for it wherever we show
 * their places (names, ratings, addresses, photos) without a Google map.
 * Keep the picture, its size (16-19 high) and the clear space around it as
 * they are: those are Google's rules too.
 */
export default function GoogleMapsLogo({ style }) {
  return (
    <Image
      source={require('../../assets/google/google-maps.png')}
      style={[styles.logo, style]}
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
  return <Text style={[styles.text, style]} numberOfLines={1}>Google Maps</Text>;
}

const styles = StyleSheet.create({
  logo: {
    width: 87,
    height: 16, // the smallest Google allows
    marginTop: 10,
    marginHorizontal: 10,
    marginBottom: 5,
  },
  text: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    textAlign: 'right',
    fontSize: 12,
    color: '#5E5E5E',
    includeFontPadding: false,
  },
});
