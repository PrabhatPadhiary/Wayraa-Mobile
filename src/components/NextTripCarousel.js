import React from 'react';
import { StyleSheet } from 'react-native';
import { SIZES } from '../constants';
import NextTripCard, { NEXT_TRIP_CARD_HEIGHT } from './NextTripCard';
import TripWalletStack from './TripWalletStack';

/**
 * Your active trips on the home screen, stacked like passes in a wallet (the
 * same stack as the ongoing trips in My Trips): swipe the front card sideways
 * to tuck it behind, or tap one peeking out to bring it forward. A single trip
 * is just the card.
 *
 * @param {Array} trips
 * @param {(trip) => string|null} getImageUri  cover URL for a trip
 * @param {(trip) => void} onPressTrip
 * @param {boolean} [loadPhotos]  false while it's still off screen
 */
export default function NextTripCarousel({ trips, getImageUri, onPressTrip, loadPhotos = true }) {
  if (!trips || trips.length === 0) return null;

  if (trips.length === 1) {
    return (
      <NextTripCard
        trip={trips[0]}
        imageUri={getImageUri(trips[0])}
        loadPhoto={loadPhotos}
        onPress={() => onPressTrip(trips[0])}
      />
    );
  }

  return (
    <TripWalletStack
      style={styles.stack}
      items={trips.map((trip) => ({ key: String(trip.id), label: trip.name, trip }))}
      cardHeight={NEXT_TRIP_CARD_HEIGHT}
      cardRadius={SIZES.radius_lg}
      // Far down the page: the one-time nudge would play before it's seen.
      intro={false}
      renderItem={({ trip }, { isFront }) => (
        <NextTripCard
          trip={trip}
          imageUri={getImageUri(trip)}
          loadPhoto={loadPhotos}
          onPress={() => onPressTrip(trip)}
          stacked
          behind={!isFront}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  stack: {
    marginHorizontal: SIZES.spacing_lg,
    marginBottom: 0,
  },
});
