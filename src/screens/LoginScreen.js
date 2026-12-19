import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  StatusBar,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SwapIcon, useShake } from '../components/Motion';
import Reanimated from 'react-native-reanimated';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { signInWithEmail, sendPasswordResetTo } from '../services';
import { showAlert } from '../components/AppDialog';
import useGoogleAuth from '../hooks/useGoogleAuth';
import { finishSignIn } from '../utils/authNavigation';
import { welcomeFrom } from '../components/WelcomeBurst';

/**
 * LoginScreen - Shown when a returning user needs to sign in.
 * Supports password login or Google login depending on the method.
 */
export default function LoginScreen({ navigation, route }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const { email, method } = route.params;
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const googleRef = useRef(null);
  const loginRef = useRef(null);
  const [error, setError] = useState(null);
  const [passwordShake, shakePassword] = useShake(); // empty or wrong

  // Google sign-in (expo-auth-session). onResult fires after the browser flow
  // completes and the Firebase + backend exchange finishes.
  const { promptAsync: promptGoogle, isProcessing: isGoogleProcessing } =
    useGoogleAuth((result) => {
      if (result.success) {
        // The button grows into "Welcome back"; the app opens under it.
        welcomeFrom(googleRef, {
          color: GOOGLE_DARK,
          user: result.user,
          onCovered: () => { setIsLoading(false); finishSignIn(navigation, result.user); },
        });
      } else {
        setIsLoading(false);
        setError(result.error);
      }
    });

  // `value`: a password that just arrived (autofill), before state catches up.
  const handleLogin = async (value) => {
    const pw = typeof value === 'string' ? value : password;
    if (isLoading) return;
    if (!pw.trim()) {
      setError('Please enter your password.');
      shakePassword();
      return;
    }
    setIsLoading(true);
    setError(null);
    const result = await signInWithEmail(email, pw);
    if (result.success) {
      welcomeFrom(loginRef, {
        color: COLORS.accent,
        user: result.user,
        onCovered: () => { setIsLoading(false); finishSignIn(navigation, result.user); },
      });
    } else {
      setIsLoading(false);
      setError(result.error);
      shakePassword();
    }
  };

  // Forgot password: email a reset link to this address, after a quick confirm.
  const [isSendingReset, setIsSendingReset] = useState(false);
  const handleForgotPassword = () => {
    setError(null);
    showAlert(
      'Reset your password?',
      `We'll email a link to ${email} to set a new password.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send link',
          onPress: async () => {
            setIsSendingReset(true);
            const problem = await sendPasswordResetTo(email);
            setIsSendingReset(false);
            if (problem) {
              showAlert('Could not send the link', problem);
            } else {
              showAlert(
                'Check your email',
                `If ${email} has a Wayraa account, a reset link is on its way. It can take a minute; check your spam folder too.`
              );
            }
          },
        },
      ]
    );
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setIsLoading(true);
    // Opens the Google consent screen. useGoogleAuth's onResult handles the
    // outcome once the browser flow returns.
    const result = await promptGoogle();
    if (result?.type !== 'success') {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={statusBar} />
      <KeyboardAvoidingView
        style={styles.content}
        behavior="padding"
      >
        {/* Back Button */}
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={24} color={COLORS.textPrimary} />
        </TouchableOpacity>

        {/* Header */}
        <Text style={styles.title}>Welcome back!</Text>
        <Text style={styles.subtitle}>Sign in as</Text>
        <Text style={styles.emailText}>{email}</Text>

        {method === 'google' ? (
          <>
            <Text style={styles.methodHint}>You previously signed in with Google</Text>
            <TouchableOpacity
              ref={googleRef}
              style={styles.googleButton}
              onPress={handleGoogleLogin}
              activeOpacity={0.85}
              disabled={isLoading || isGoogleProcessing}
            >
              {isLoading || isGoogleProcessing ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <Ionicons name="logo-google" size={20} color={COLORS.white} />
                  <Text style={styles.googleButtonText}>Continue with Google</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        ) : (
          <>
            {/* Password Input */}
            <Reanimated.View style={[styles.inputContainer, passwordShake]}>
              <TextInput
                style={styles.input}
                placeholder="Password"
                placeholderTextColor={COLORS.textMuted}
                secureTextEntry={!showPassword}
                value={password}
                onChangeText={(text) => {
                  // Filled in all at once from empty (the keychain / password
                  // manager): sign in straight away, no second tap. Typing
                  // adds one character at a time, so it never triggers this.
                  const autofilled = password.length === 0 && text.length >= 4;
                  setPassword(text);
                  if (autofilled) handleLogin(text);
                }}
                textContentType="password"
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="go"
                onSubmitEditing={() => handleLogin()}
                autoFocus
              />
              <TouchableOpacity
                style={styles.eyeButton}
                onPress={() => setShowPassword(!showPassword)}
              >
                <SwapIcon
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={22}
                  color={COLORS.textMuted}
                />
              </TouchableOpacity>
            </Reanimated.View>

            {/* Sign In Button */}
            <TouchableOpacity
              ref={loginRef}
              style={[styles.primaryButton, !password.trim() && styles.buttonDisabled]}
              onPress={handleLogin}
              activeOpacity={0.85}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <Text style={styles.primaryButtonText}>Sign in</Text>
              )}
            </TouchableOpacity>

            {/* Forgot Password */}
            <TouchableOpacity
              style={styles.forgotButton}
              onPress={handleForgotPassword}
              disabled={isSendingReset || isLoading}
              accessibilityRole="button"
              accessibilityLabel="Forgot password? Email me a reset link"
            >
              {isSendingReset ? (
                <ActivityIndicator color={COLORS.textMuted} />
              ) : (
                <Text style={styles.forgotText}>Forgot password?</Text>
              )}
            </TouchableOpacity>
          </>
        )}
        {/* Error */}
        {error && <Text style={styles.errorText}>{error}</Text>}
      </KeyboardAvoidingView>
      {/* Waiting: the animated logo over the page (which can't be touched meanwhile). */}
    </SafeAreaView>
  );
}

const GOOGLE_DARK = '#272B2D';

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  content: {
    flex: 1,
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_lg,
  },
  backButton: {
    marginBottom: SIZES.spacing_xl,
  },
  title: {
    fontSize: SIZES.xxl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    marginBottom: SIZES.spacing_sm,
    includeFontPadding: false,
  },
  subtitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  emailText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    marginBottom: SIZES.spacing_xl,
    includeFontPadding: false,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
    paddingHorizontal: SIZES.spacing_base,
    marginBottom: SIZES.spacing_base,
  },
  input: {
    flex: 1,
    paddingVertical: SIZES.spacing_base,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  eyeButton: {
    padding: SIZES.spacing_xs,
  },
  errorText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: isDark ? COLORS.error : '#D33F2F',
    marginBottom: SIZES.spacing_base,
    includeFontPadding: false,
  },
  primaryButton: {
    backgroundColor: COLORS.accent,
    paddingVertical: SIZES.spacing_base,
    borderRadius: SIZES.radius_full,
    alignItems: 'center',
    marginBottom: SIZES.spacing_base,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  primaryButtonText: {
    color: COLORS.white,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  forgotButton: {
    alignItems: 'center',
    paddingVertical: 10,   // a comfortable tap target
  },
  forgotText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  methodHint: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginBottom: SIZES.spacing_lg,
    includeFontPadding: false,
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GOOGLE_DARK,
    // Dark mode: Google's outline, so the button doesn't sink into the page.
    borderWidth: isDark ? 1 : 0,
    borderColor: '#8E918F',
    borderRadius: SIZES.radius_full,
    paddingVertical: SIZES.spacing_base,
    gap: SIZES.spacing_sm,
  },
  googleButtonText: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
}));
