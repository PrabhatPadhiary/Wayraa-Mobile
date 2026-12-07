import React, { useSyncExternalStore } from 'react';
import { Linking, Platform, StyleSheet, Text } from 'react-native';
import { photoCredit, subscribePhotoCredits } from '../services/placePhotoStore';
import { SIZES } from '../constants';

/**
 * "Photo: Asha Rao" on a large Google photo, opening their Google Maps page.
 * Google's terms ask for it; small pictures that open a larger one can go
 * without. Renders nothing for other photos, or until the name is known.
 *
 * @param {string} uri  the photo's link, as given to PlaceImage
 */
export default function PhotoCredit({ uri, style }) {
  const credit = useSyncExternalStore(subscribePhotoCredits, () => photoCredit(uri));
  if (!credit) return null;
  return (
    <Text
      style={[styles.text, style]}
      numberOfLines={1}
      maxFontSizeMultiplier={1}
      suppressHighlighting
      onPress={credit.url ? () => Linking.openURL(credit.url).catch(() => {}) : undefined}
      accessibilityRole={credit.url ? 'link' : 'text'}
      accessibilityLabel={`Photo by ${credit.name}`}
    >
      Photo: {credit.name}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: {
    flexShrink: 1,
    paddingVertical: 6,
    // Kept small and quiet: it's a legal credit, not content. Android draws
    // Poppins a touch larger, so it gets a smaller size again.
    fontSize: Platform.OS === 'android' ? SIZES.xs - 1 : SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.7)',
    textShadowColor: 'rgba(0,0,0,0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
    includeFontPadding: false,
  },
});
