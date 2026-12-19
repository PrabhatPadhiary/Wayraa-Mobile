import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import * as Haptics from 'expo-haptics';
import RatingRow from './RatingRow';
import { LazyPhoto } from './LazyPhotos';
import { HeartPop } from './Motion';

/**
 * The place card used in every two-column grid (a destination's places, "See
 * all", a category's "Around the world", "Near you"): photo on top, then the
 * name, the address / country, distance and the rating pill on white. Inside a
 * LazyPhotoArea the photo loads once the card is on screen.
 *
 * @param {string} name
 * @param {string|number|null} [photoUrl]  a link, or a picture shipped with the app
 * @param {number} [rating]
 * @param {number} [reviews]
 * @param {string} [subtitle]   address / country, up to two lines
 * @param {string} [distance]   e.g. "3.2 km away", shown with a pin
 * @param {string} [kicker]     small label over the name, e.g. "Stay" in mixed search results
 * @param {React.ReactNode} [corner]  control over the photo's top-right
 *   (favourite heart, add-to-trip toggle)
 * @param {() => void} onPress
 * @param {string} [accessibilityLabel]
 * @param {object} [style]  e.g. a fixed width outside a FlatList grid
 */
export default function PlaceGridCard({
  name,
  photoUrl,
  rating,
  reviews,
  subtitle,
  distance,
  kicker,
  corner,
  onPress,
  accessibilityLabel,
  style,
}) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [photoUrl]);

  return (
    <TouchableOpacity
      style={[styles.card, style]}
      activeOpacity={0.92}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || name}
    >
      <View>
        {photoUrl && !failed && typeof photoUrl === 'string' ? (
          <LazyPhoto
            uri={photoUrl}
            style={[styles.image, styles.imagePlaceholder]}
            transition={150}
            onError={() => setFailed(true)}
          />
        ) : photoUrl && !failed ? (
          <Image
            source={photoUrl}
            style={styles.image}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={150}
            onError={() => setFailed(true)}
          />
        ) : (
          <View style={[styles.image, styles.imagePlaceholder]}>
            <Ionicons name="image-outline" size={26} color={COLORS.textMuted} />
          </View>
        )}
        {corner}
      </View>
      <View style={styles.content}>
        {!!kicker && <Text style={styles.kicker} numberOfLines={1}>{kicker}</Text>}
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        {!!subtitle && <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text>}
        {!!distance && (
          <View style={styles.distanceRow}>
            <Ionicons name="navigate" size={11} color={COLORS.accentText} />
            <Text style={styles.distance} numberOfLines={1}>{distance}</Text>
          </View>
        )}
        <RatingRow rating={rating} reviews={reviews} variant="soft" style={styles.rating} />
      </View>
    </TouchableOpacity>
  );
}

/**
 * Round control for a card's photo corner (the favourite heart). A filled
 * heart pops in, with a light tap, when you save.
 */
export function CardCornerButton({ icon, color = COLORS.textPrimary, onPress, accessibilityLabel }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const press = () => {
    if (icon === 'heart-outline') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onPress?.();
  };
  return (
    <TouchableOpacity
      style={styles.cornerButton}
      onPress={press}
      activeOpacity={0.8}
      accessibilityLabel={accessibilityLabel}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    >
      <HeartPop liked={icon === 'heart'} size={18} color={COLORS.accent} buzz={false}>
        <Ionicons name={icon} size={18} color={color} />
      </HeartPop>
    </TouchableOpacity>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_lg,
    marginBottom: SIZES.spacing_base,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: 120,
  },
  imagePlaceholder: {
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cornerButton: {
    position: 'absolute',
    top: SIZES.spacing_sm,
    right: SIZES.spacing_sm,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: isDark ? 'rgba(23, 33, 42, 0.9)' : 'rgba(255, 255, 255, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    padding: SIZES.spacing_md,
  },
  kicker: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 1,
    includeFontPadding: false,
  },
  name: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  rating: {
    marginTop: 8,
  },
  distanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  distance: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  subtitle: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginTop: 2,
    includeFontPadding: false,
  },
}));
