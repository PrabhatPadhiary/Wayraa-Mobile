import React, { useSyncExternalStore } from 'react';
import { Linking, StyleSheet, Text } from 'react-native';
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
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.9)',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
    includeFontPadding: false,
  },
});
