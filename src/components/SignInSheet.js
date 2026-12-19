import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, TextInput, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { checkEmailExists, signInWithEmail, createAccountWithEmail, sendPasswordResetTo } from '../services';
import useGoogleAuth from '../hooks/useGoogleAuth';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import { openPrivacyPolicy, openTerms } from '../utils/legal';
import { checkPassword, initialPasswordRules } from '../utils/passwordPolicy';
import { showAlert } from './AppDialog';
import { SwapIcon, useShake } from './Motion';
import SheetModal from './SheetModal';
import WelcomeBurst, { measureButton, welcomeLine } from './WelcomeBurst';
import PlaceImage from './PlaceImage';

/**
 * Sign in or sign up from a sheet over the screen you're on, at the moment
 * something needs an account (a guest saving their first trip), instead of
 * leaving for the Welcome screen. Shows what's being saved, then Google or
 * email, all inside the sheet:
 *
 *  - start:    Continue with Google, or an email
 *  - password: the email has an account: its password (and Forgot password)
 *  - signup:   a new email: name and a password (with the password rules)
 *  - google:   the email's account signs in with Google: that button
 *
 * Signed in any way: `onSignedIn(user)`.
 *
 * @param {boolean} visible
 * @param {() => void} onClose
 * @param {(user) => void} onSignedIn
 * @param {string} title
 * @param {string} subtitle
 * @param {{ photoUrl?: string, title: string, meta?: string }} [preview]  what's being saved
 * @param {number} [minHeight]  at least this tall (to cover a sheet behind it exactly)
 */
export default function SignInSheet({ visible, onClose, onSignedIn, title, subtitle, preview, minHeight }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [step, setStep] = useState('start');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  // Wrong or missing: the field shakes (email/password, or the name).
  const [fieldShake, shakeField] = useShake();
  const [nameShake, shakeName] = useShake();
  // null, or the button that's working: 'email', 'google', 'password', 'signup'.
  // That button spins; the rest of the sheet waits, greyed.
  const [busy, setBusy] = useState(null);
  // Signed in: the button grows into "Welcome back" ({ from, color, title }).
  const [burst, setBurst] = useState(null);
  const passwordRef = useRef(null);
  const primaryRef = useRef(null);
  const googleRef = useRef(null);
  const viaGoogle = useRef(false); // which button the burst grows from

  // Opened again: from the start (the email stays, to save retyping it).
  useEffect(() => {
    if (!visible) return;
    setStep('start');
    setPassword('');
    setShowPassword(false);
    setError('');
    setBusy(null);
    setBurst(null);
  }, [visible]);

  // A new account's password rules (Firebase's policy), checked as you type.
  const [passwordCheck, setPasswordCheck] = useState({ isValid: false, rules: initialPasswordRules() });
  const latestPassword = useRef(password);
  useEffect(() => {
    if (step !== 'signup') return;
    latestPassword.current = password;
    checkPassword(password).then((result) => {
      if (latestPassword.current === password) setPasswordCheck(result);
    });
  }, [password, step]);

  // `kind`: 'new' for a new account (says "Welcome to Wayraa").
  const done = async (result, kind = 'back') => {
    if (!result.success) {
      setBusy(null);
      setError(result.error || 'Something went wrong. Please try again.');
      return;
    }
    // The button that did it grows to fill the screen; once it's fading,
    // the sheet goes (fading too, not sliding) and the app carries on.
    const fromGoogle = viaGoogle.current || !primaryRef.current;
    const from = await measureButton(fromGoogle ? googleRef : primaryRef);
    setBurst({
      from,
      color: fromGoogle ? GOOGLE_DARK : COLORS.accent,
      title: welcomeLine(result.user, kind),
      user: result.user,
    });
  };

  const { promptAsync, isProcessing } = useGoogleAuth(done);
  const google = async () => {
    setError('');
    viaGoogle.current = true;
    setBusy('google');
    const result = await promptAsync();
    // Closed the Google screen: no result comes.
    if (result?.type !== 'success') setBusy(null);
  };

  const go = (next) => {
    setError('');
    setPassword('');
    setShowPassword(false);
    setStep(next);
  };

  const continueWithEmail = async () => {
    const value = email.trim();
    if (!value) {
      setError('Enter your email address.');
      shakeField();
      return;
    }
    setError('');
    setBusy('email');
    const result = await checkEmailExists(value);
    setBusy(null);
    if (result.error) {
      setError(result.error);
      shakeField();
      return;
    }
    if (!result.exists) go('signup');
    else if (result.methods.includes('password')) go('password');
    else if (result.methods.includes('google.com')) go('google');
    else go('password');
  };

  const signIn = async (value) => {
    const pw = typeof value === 'string' ? value : password;
    if (busy) return;
    if (!pw) {
      setError('Enter your password.');
      shakeField();
      return;
    }
    setError('');
    viaGoogle.current = false;
    setBusy('password');
    const result = await signInWithEmail(email.trim(), pw);
    if (!result.success) shakeField(); // wrong password, most often
    done(result);
  };

  const signUp = async () => {
    if (!name.trim()) {
      setError('Enter your name.');
      shakeName();
      return;
    }
    if (!passwordCheck.isValid) {
      setError('Choose a password that meets the rules below.');
      shakeField();
      return;
    }
    setError('');
    viaGoogle.current = false;
    setBusy('signup');
    const result = await createAccountWithEmail(email.trim(), password, name.trim());
    // The email check can miss an account (Firebase may hide which emails
    // exist): it's there after all, so ask for its password instead.
    if (!result.success && /already exists/i.test(result.error || '')) {
      setBusy(null);
      go('password');
      setError('You already have an account with this email. Enter its password.');
      return;
    }
    done(result, 'new');
  };

  const forgotPassword = () => {
    const to = email.trim();
    showAlert('Reset your password?', `We'll email a link to ${to} to set a new password.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Send link',
        onPress: async () => {
          const problem = await sendPasswordResetTo(to);
          if (problem) showAlert('Could not send the link', problem);
          else showAlert('Check your email', `If ${to} has a Wayraa account, a reset link is on its way. Check your spam folder too.`);
        },
      },
    ]);
  };

  const close = () => { if (!busy && !burst) onClose(); };
  const typing = !!keyboardHeight;

  // The email, with a way back to change it (every step after the first).
  const emailChip = (
    <TouchableOpacity style={styles.emailChip} onPress={() => go('start')} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={`${email.trim()}. Change email`}>
      <Ionicons name="mail-outline" size={15} color={COLORS.textSecondary} />
      <Text style={styles.emailChipText} numberOfLines={1}>{email.trim()}</Text>
      <Text style={styles.emailChipChange}>Change</Text>
    </TouchableOpacity>
  );

  const passwordField = (placeholder, onSubmit) => (
    <Reanimated.View style={[styles.passwordRow, fieldShake]}>
      <TextInput
        ref={passwordRef}
        style={[styles.input, styles.passwordInput]}
        placeholder={placeholder}
        placeholderTextColor={COLORS.textMuted}
        secureTextEntry={!showPassword}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={step === 'signup' ? 'new-password' : 'current-password'}
        textContentType={step === 'signup' ? 'newPassword' : 'password'}
        value={password}
        onChangeText={(t) => {
          setPassword(t);
          if (error) setError('');
          // Autofill drops in the whole password at once: sign in with it.
          if (step === 'password' && t.length - password.length > 3) signIn(t);
        }}
        onSubmitEditing={onSubmit}
        returnKeyType="go"
        autoFocus
        accessibilityLabel="Password"
      />
      <TouchableOpacity style={styles.eye} onPress={() => setShowPassword((v) => !v)} hitSlop={8} accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
        <SwapIcon name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={21} color={COLORS.textMuted} />
      </TouchableOpacity>
    </Reanimated.View>
  );

  const primary = (label, onPress, disabled, working) => (
    <TouchableOpacity
      ref={primaryRef}
      style={[styles.primaryButton, disabled && !working && styles.dim, !!busy && !working && styles.dim]}
      onPress={onPress}
      disabled={!!busy}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!working, disabled: !!busy }}
    >
      {working
        ? <ActivityIndicator color={COLORS.white} />
        : <Text style={styles.primaryText}>{label}</Text>}
    </TouchableOpacity>
  );

  const googleWorking = busy === 'google' || isProcessing;
  const googleButton = (
    <TouchableOpacity
      ref={googleRef}
      style={[styles.googleButton, !!busy && !googleWorking && styles.dim]}
      onPress={google}
      disabled={!!busy || isProcessing}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      accessibilityState={{ busy: googleWorking }}
    >
      {googleWorking
        ? <ActivityIndicator color={COLORS.white} size="small" />
        : <Ionicons name="logo-google" size={19} color={COLORS.white} />}
      <Text style={styles.googleText}>{googleWorking ? 'Connecting…' : 'Continue with Google'}</Text>
    </TouchableOpacity>
  );

  return (
    <SheetModal visible={visible} fadeOut={!!burst} onRequestClose={() => (step !== 'start' && !busy ? go('start') : close())} style={styles.backdrop}>
      <Pressable style={styles.fill} onPress={close} accessibilityLabel="Close" />
      <View
        style={[
          styles.sheet,
          { marginBottom: keyboardHeight, paddingBottom: (typing ? SIZES.spacing_base : insets.bottom + SIZES.spacing_lg) },
          // Not while typing: then it sits on the keyboard, as short as it can be.
          !typing && !!minHeight && { minHeight },
        ]}
      >
        <View style={styles.grabber} />

        {/* What you're saving, so the account has a reason. */}
        {!!preview && !typing && (
          <View style={styles.preview}>
            <View style={styles.thumb}>
              {preview.photoUrl
                ? <PlaceImage source={{ uri: preview.photoUrl }} style={styles.fill} contentFit="cover" />
                : <Ionicons name="airplane" size={22} color={COLORS.accentText} />}
            </View>
            <View style={styles.previewText}>
              <Text style={styles.previewTitle} numberOfLines={1}>{preview.title}</Text>
              {!!preview.meta && <Text style={styles.previewMeta} numberOfLines={1}>{preview.meta}</Text>}
            </View>
            <Ionicons name="bookmark" size={18} color={COLORS.accent} />
          </View>
        )}

        <Reanimated.View key={step} entering={FadeIn.duration(220)}>
          {step === 'start' && (
            <>
              <Text style={styles.title} accessibilityRole="header">{title}</Text>
              {!!subtitle && !typing && <Text style={styles.subtitle}>{subtitle}</Text>}
              {/* Google first: one tap, no typing. Hidden while typing an
                  email, so the sheet fits above the keyboard. */}
              {!typing && (
                <>
                  {googleButton}
                  <View style={styles.dividerRow}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>or with email</Text>
                    <View style={styles.dividerLine} />
                  </View>
                </>
              )}
              <Reanimated.View style={[styles.emailRow, typing && styles.gapTop, fieldShake]}>
                <TextInput
                  style={[styles.input, styles.flex]}
                  placeholder="name@email.com"
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  value={email}
                  onChangeText={(t) => { setEmail(t); if (error) setError(''); }}
                  onSubmitEditing={continueWithEmail}
                  returnKeyType="go"
                  accessibilityLabel="Email address"
                />
                <TouchableOpacity
                  style={[styles.emailButton, !email.trim() && busy !== 'email' && styles.dim]}
                  onPress={continueWithEmail}
                  disabled={!!busy}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Continue with email"
                  accessibilityState={{ busy: busy === 'email' }}
                >
                  {busy === 'email'
                    ? <ActivityIndicator color={COLORS.white} size="small" />
                    : <Ionicons name="arrow-forward" size={20} color={COLORS.white} />}
                </TouchableOpacity>
              </Reanimated.View>
            </>
          )}

          {step === 'password' && (
            <>
              <Text style={styles.title} accessibilityRole="header">Welcome back</Text>
              {emailChip}
              {passwordField('Your password', signIn)}
              {primary('Sign in and save', signIn, !password, busy === 'password')}
              <TouchableOpacity style={styles.linkButton} onPress={forgotPassword} hitSlop={8} accessibilityRole="button">
                <Text style={styles.linkText}>Forgot password?</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'signup' && (
            <>
              <Text style={styles.title} accessibilityRole="header">Create your account</Text>
              {emailChip}
              <Reanimated.View style={nameShake}>
              <TextInput
                style={styles.input}
                placeholder="Your name"
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                value={name}
                onChangeText={(t) => { setName(t); if (error) setError(''); }}
                onSubmitEditing={() => passwordRef.current?.focus()}
                returnKeyType="next"
                autoFocus
                accessibilityLabel="Your name"
              />
              </Reanimated.View>
              <View style={styles.gapTopSm}>{passwordField('Choose a password', signUp)}</View>
              {/* The rules: ticked off as the password meets them. */}
              <View style={styles.rules}>
                {passwordCheck.rules.map((rule) => (
                  <View key={rule.key} style={styles.rule} accessible accessibilityLabel={`${rule.label}, ${rule.met ? 'met' : 'not met'}`}>
                    <SwapIcon name={rule.met ? 'checkmark-circle' : 'ellipse-outline'} size={14} color={rule.met ? COLORS.success : COLORS.textMuted} />
                    <Text style={[styles.ruleText, rule.met && styles.ruleTextMet]}>{rule.label}</Text>
                  </View>
                ))}
              </View>
              {primary('Create account and save', signUp, !name.trim() || !passwordCheck.isValid, busy === 'signup')}
            </>
          )}

          {step === 'google' && (
            <>
              <Text style={styles.title} accessibilityRole="header">Welcome back</Text>
              {emailChip}
              <Text style={styles.subtitle}>This account signs in with Google.</Text>
              {googleButton}
            </>
          )}
        </Reanimated.View>

        {!!error && (
          <View style={styles.errorRow} accessibilityLiveRegion="polite">
            <Ionicons name="alert-circle" size={15} color={COLORS.error} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {!typing && (
          <Text style={[styles.terms, !!minHeight && styles.termsLow]}>
            Free. By continuing you agree to Wayraa's{' '}
            <Text style={styles.termsLink} onPress={openTerms} accessibilityRole="link">Terms</Text>
            {' '}and{' '}
            <Text style={styles.termsLink} onPress={openPrivacyPolicy} accessibilityRole="link">Privacy Policy</Text>.
          </Text>
        )}

      </View>

      {!!burst && (
        <WelcomeBurst
          from={burst.from}
          color={burst.color}
          title={burst.title}
          onLeaving={() => onSignedIn?.(burst.user)}
        />
      )}
    </SheetModal>
  );
}

const GOOGLE_DARK = '#272B2D';

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  flex: { flex: 1 },
  gapTop: { marginTop: SIZES.spacing_base },
  gapTopSm: { marginTop: SIZES.spacing_sm },
  emailChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginTop: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_lg,
    paddingVertical: 6,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.backgroundWarm,
  },
  emailChipText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  emailChipChange: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  passwordRow: {
    justifyContent: 'center',
  },
  passwordInput: {
    paddingRight: 52,
  },
  eye: {
    position: 'absolute',
    right: SIZES.spacing_base,
  },
  primaryButton: {
    marginTop: SIZES.spacing_base,
    minHeight: 54,
    borderRadius: SIZES.radius_full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
  },
  primaryText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  linkButton: {
    alignSelf: 'center',
    marginTop: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_xs,
  },
  linkText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  rules: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: SIZES.spacing_md,
    rowGap: 6,
    marginTop: SIZES.spacing_sm,
  },
  rule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  ruleText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  ruleTextMet: {
    color: COLORS.success,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(16, 24, 32, 0.45)',
  },
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  sheet: {
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_sm,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: COLORS.surface,
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: SIZES.spacing_lg,
  },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.backgroundWarm,
    marginBottom: SIZES.spacing_lg,
  },
  thumb: {
    width: 52,
    height: 52,
    borderRadius: SIZES.radius_md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  previewText: {
    flex: 1,
    minWidth: 0,
  },
  previewTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  previewMeta: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  title: {
    fontSize: SIZES.xxl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  subtitle: {
    marginTop: 6,
    fontSize: SIZES.md,
    lineHeight: 21,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  googleButton: {
    marginTop: SIZES.spacing_lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    minHeight: 54,
    borderRadius: SIZES.radius_full,
    backgroundColor: GOOGLE_DARK,
    // Dark mode: Google's outline, so the button doesn't sink into the page.
    borderWidth: isDark ? 1 : 0,
    borderColor: '#8E918F',
  },
  googleText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: SIZES.spacing_lg,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border,
  },
  dividerText: {
    paddingHorizontal: SIZES.spacing_md,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  emailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  input: {
    flex: 1,
    minHeight: 54,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_full,
    paddingHorizontal: SIZES.spacing_lg,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  emailButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
  },
  dim: { opacity: 0.55 },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: SIZES.spacing_sm,
  },
  errorText: {
    flex: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    includeFontPadding: false,
  },
  terms: {
    marginTop: SIZES.spacing_lg,
    fontSize: SIZES.sm,
    lineHeight: 18,
    textAlign: 'center',
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  // A tall sheet: the terms sit at the bottom, not under the field.
  termsLow: {
    marginTop: 'auto',
    paddingTop: SIZES.spacing_lg,
  },
  termsLink: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primaryLight,
    textDecorationLine: 'underline',
  },
}));
