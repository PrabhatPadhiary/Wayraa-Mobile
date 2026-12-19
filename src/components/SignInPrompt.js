import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

/**
 * Full-screen "sign in to continue" gate shown on authenticated-only screens
 * (Favorites, My Trips) when the user is browsing as a guest.
 *
 * @param {string} icon - Ionicons name for the illustration
 * @param {string} title
 * @param {string} subtitle
 * @param {() => void} onSignIn - navigate to the Login screen
 * @param {string} [buttonLabel]
 * @param {string} [note] - small line under the button (e.g. "Free, takes a minute")
 * @param {string} [secondaryLabel] - a quieter text button under it (e.g. "I already have an account")
 * @param {() => void} [onSecondary]
 */
export default function SignInPrompt({
  icon = 'lock-closed-outline',
  title = 'Sign in to continue',
  subtitle = 'Create an account or sign in to unlock this.',
  onSignIn,
  buttonLabel = 'Sign in',
  note,
  secondaryLabel,
  onSecondary,
}) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  return (
    <View style={styles.container}>
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={40} color={COLORS.accent} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
      <TouchableOpacity style={styles.button} onPress={onSignIn} activeOpacity={0.9} accessibilityRole="button">
        <Text style={styles.buttonText}>{buttonLabel}</Text>
      </TouchableOpacity>
      {!!note && <Text style={styles.note}>{note}</Text>}
      {!!secondaryLabel && (
        <TouchableOpacity style={styles.secondary} onPress={onSecondary} hitSlop={8} accessibilityRole="button">
          <Text style={styles.secondaryText}>{secondaryLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  secondary: {
    marginTop: SIZES.spacing_lg,
    paddingVertical: SIZES.spacing_xs,
  },
  secondaryText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SIZES.spacing_xl,
  },
  iconCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: 'rgba(217, 72, 28, 0.10)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SIZES.spacing_lg,
  },
  title: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  subtitle: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: SIZES.spacing_sm,
    maxWidth: 280,
    includeFontPadding: false,
  },
  button: {
    marginTop: SIZES.spacing_xl,
    backgroundColor: COLORS.accent,
    paddingHorizontal: SIZES.spacing_xl * 1.5,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
  },
  note: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    textAlign: 'center',
    includeFontPadding: false,
  },
  buttonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
}));
