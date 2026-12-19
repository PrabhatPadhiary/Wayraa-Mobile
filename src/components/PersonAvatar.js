import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { avatarColorFor, initialsFor } from '../utils/avatars';

/** A traveller's photo, or their initials on their colour. */
export default function PersonAvatar({ name, photoUrl, size = 20, style }) {
  const styles = useStyles();
  const ring = { width: size, height: size, borderRadius: size / 2 };
  if (photoUrl) return <Image source={{ uri: photoUrl }} style={[ring, style]} contentFit="cover" />;
  return (
    <View style={[ring, styles.avatar, { backgroundColor: avatarColorFor(name) }, style]}>
      <Text style={[styles.text, { fontSize: Math.round(size * 0.42) }]}>{initialsFor(name)}</Text>
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  avatar: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  text: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
}));
