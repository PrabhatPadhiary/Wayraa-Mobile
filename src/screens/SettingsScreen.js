import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  Pressable,
  TextInput,
  Linking,
  Platform,
  Share,
} from 'react-native';
import SheetModal from '../components/SheetModal';
import WhyDisabled from '../components/WhyDisabled';
import UpiIdSheet from '../components/UpiIdSheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ScreenHeader, SignInPrompt } from '../components';
import useAuth from '../hooks/useAuth';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import {
  getMyProfile,
  signInMethods,
  sendPasswordReset,
  deleteMyAccount,
  logoutUser,
  getNotificationPermission,
  registerForPushNotifications,
  peekMyProfile,
} from '../services';
import appConfig from '../../app.json';
import { showAlert } from '../components/AppDialog';
import { openPrivacyPolicy, openTerms, openAbout, DOWNLOAD_URL, SUPPORT_EMAIL } from '../utils/legal';
import { resetTips } from '../components/Tips';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { showSignIn } from '../components/SignInHost';
import { testReviewBox } from '../services/reviewPrompt';

/** One row in a settings-style group. */
function Row({ icon, label, value, onPress, danger, last, busy }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const content = (
    <View style={[styles.row, !last && styles.rowDivider]}>
      <View style={[styles.rowIcon, danger && styles.rowIconDanger]}>
        <Feather name={icon} size={17} color={danger ? COLORS.error : COLORS.primary} />
      </View>
      <Text style={[styles.rowLabel, danger && styles.rowLabelDanger]} numberOfLines={1}>{label}</Text>
      {!!value && <Text style={styles.rowValue} numberOfLines={1}>{value}</Text>}
      {onPress && !danger && !busy && <Feather name="chevron-right" size={18} color={COLORS.textMuted} />}
      {busy && <ActivityIndicator size="small" color={danger ? COLORS.error : COLORS.textMuted} />}
    </View>
  );
  if (!onPress) return content;
  return (
    <TouchableOpacity onPress={onPress} disabled={busy} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy: !!busy }}>
      {content}
    </TouchableOpacity>
  );
}

// Appearance: follow the phone, or always light / dark.
const APPEARANCE = [
  { key: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { key: 'light', label: 'Light', icon: 'sunny-outline' },
  { key: 'dark', label: 'Dark', icon: 'moon-outline' },
];

/** Three tiles; the new look spreads from the tile you tap. */
function AppearancePicker() {
  const styles = useStyles();
  const { colors: COLORS, mode, revealMode } = useTheme();
  return (
    <View style={styles.appearance} accessibilityRole="radiogroup">
      {APPEARANCE.map((o) => {
        const on = mode === o.key;
        return (
          <TouchableOpacity
            key={o.key}
            style={[styles.appearanceTile, on && styles.appearanceTileOn]}
            activeOpacity={0.8}
            onPress={(e) => { if (!on) revealMode(o.key, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }); }}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.key === 'system' ? 'Match the phone' : `${o.label} mode`}
          >
            <Ionicons name={o.icon} size={22} color={on ? COLORS.accentText : COLORS.textSecondary} />
            <Text style={[styles.appearanceLabel, on && styles.appearanceLabelOn]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/**
 * SettingsScreen — the app's settings, apart from your profile (opened from
 * the menu icon on Home): account security (email, sign-in method, password),
 * privacy and safety (blocked people), about (privacy policy, terms,
 * version), log out and delete account.
 *
 * Your photo, name, stats and trips live on Profile.
 */
// Why someone is leaving (the keys the server accepts).
const LEAVE_REASONS = [
  { key: 'not_using', label: "I'm not using it anymore" },
  { key: 'missing_feature', label: 'Missing a feature I need' },
  { key: 'privacy', label: 'Privacy concerns' },
  { key: 'other_app', label: 'Found another app' },
  { key: 'other', label: 'Other' },
];

export default function SettingsScreen({ navigation }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  // The bottom bar slides away while scrolling down, back on scroll up.
  const onBarScroll = useHideTabBarOnScroll();
  const insets = useSafeAreaInsets();
  const { user: firebaseUser, isAuthenticated, isAuthReady } = useAuth();
  const keyboardHeight = useKeyboardHeight();
  const [headerHeight, setHeaderHeight] = useState(0);
  const [profile, setProfile] = useState(() => peekMyProfile() || null);
  // 'granted' | 'denied' | 'undetermined', null while checking.
  const [notifications, setNotifications] = useState(null);

  const [loggingOut, setLoggingOut] = useState(false);
  const [upiOpen, setUpiOpen] = useState(false);
  // Delete account: typed confirmation sheet.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  // Why they're leaving: optional, one reason plus an optional note.
  const [leaveReason, setLeaveReason] = useState(null);
  const [leaveNote, setLeaveNote] = useState('');
  const [reasonMenuOpen, setReasonMenuOpen] = useState(false);

  // The email shown under Account (from your profile, else the sign-in).
  useFocusEffect(useCallback(() => {
    if (!isAuthReady || !isAuthenticated) return;
    getMyProfile().then(setProfile).catch(() => {});
    // Fresh each visit: you may have just changed it in the phone's settings.
    getNotificationPermission().then(setNotifications);
  }, [isAuthReady, isAuthenticated]));

  // Not asked yet: ask now. Otherwise the switch lives in the phone's
  // settings (an app can't turn its own notifications back on).
  const openNotifications = async () => {
    if (notifications === 'undetermined') {
      await registerForPushNotifications();
      setNotifications(await getNotificationPermission());
      return;
    }
    Linking.openSettings().catch(() => {});
  };

  const email = profile?.email || firebaseUser?.email || '';
  const methods = signInMethods();

  const resetPassword = () => {
    showAlert(
      'Change password',
      `We'll email a link to ${email} to set a new password.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send link',
          onPress: async () => {
            try {
              const to = await sendPasswordReset();
              showAlert('Check your email', `A reset link is on its way to ${to}.`);
            } catch (e) {
              showAlert('Could not send the link', e?.message || 'Please try again later.');
            }
          },
        },
      ]
    );
  };

  // Feedback goes straight to Prabhat, with the version and phone filled in (handy in the beta).
  const sendFeedback = async () => {
    const version = appConfig?.expo?.version || '';
    const device = Platform.OS === 'android'
      ? `Android ${Platform.Version}${Platform.constants?.Model ? ` · ${Platform.constants.Model}` : ''}`
      : `iOS ${Platform.Version}`;
    const subject = encodeURIComponent(`Wayraa feedback (v${version})`);
    const body = encodeURIComponent(`\n\n\n—\nWayraa v${version} · ${device}`);
    const url = `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
    try {
      await Linking.openURL(url);
    } catch {
      showAlert('No email app found', `You can write to ${SUPPORT_EMAIL} from any email app.`);
    }
  };

  // The one-time tips (search, saving, sharing, inviting) show again as you go.
  const showTipsAgain = async () => {
    await resetTips();
    showAlert('Tips are back', "You'll see them again as you move around the app.");
  };

  const shareApp = () => {
    Share.share({
      message: `I plan my trips with Wayraa: find places, plan every day and plan it together with friends. Get it here: ${DOWNLOAD_URL}`,
    }).catch(() => {});
  };

  const logOut = () => {
    showAlert('Log out?', 'You can sign back in any time.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          setLoggingOut(true);
          await logoutUser();
          resetToWelcome();
        },
      },
    ]);
  };

  const resetToWelcome = () => {
    let root = navigation;
    while (root.getParent && root.getParent()) root = root.getParent();
    root.reset({ index: 0, routes: [{ name: 'Welcome' }] });
  };

  const openDelete = () => {
    setDeleteText('');
    setDeleteError('');
    setLeaveReason(null);
    setLeaveNote('');
    setReasonMenuOpen(false);
    setDeleteOpen(true);
  };

  const confirmDelete = async () => {
    if (deleteText.trim().toUpperCase() !== 'DELETE' || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteMyAccount(leaveReason ? { reason: leaveReason, note: leaveNote } : undefined);
      setDeleteOpen(false);
      resetToWelcome();
      showAlert('Account deleted', 'Your account and data have been removed. Safe travels!');
    } catch (e) {
      setDeleteError(e?.message || 'Could not delete your account. Please try again.');
      setDeleting(false);
    }
  };

  const header = (
    <ScreenHeader
      title="Settings"
      subtitle="Account, privacy and the app"
      onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
      left={(
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={24} color={COLORS.textPrimary} />
        </TouchableOpacity>
      )}
    />
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle={statusBar} />
      <ScrollView
        onScroll={onBarScroll}
        {...onBarScroll.drag}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: headerHeight + SIZES.spacing_sm, paddingBottom: 140 }}
      >
        {isAuthenticated && (
          <>
            {/* Account: how you sign in. Your name and photo are on Profile. */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Account</Text>
              <View style={styles.group}>
                <Row icon="mail" label="Email" value={email} />
                <Row
                  icon="log-in"
                  label="Signed in with"
                  value={methods.google && methods.password ? 'Google & email' : methods.google ? 'Google' : 'Email'}
                  last={!methods.password}
                />
                {methods.password && (
                  <Row icon="lock" label="Change password" onPress={resetPassword} last />
                )}
              </View>
            </View>

            {/* Notifications: trip updates from friends and trip reminders. */}
            {Platform.OS !== 'web' && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Notifications</Text>
                <View style={styles.group}>
                  <Row
                    icon="bell"
                    label="Trip updates and reminders"
                    value={notifications === 'granted' ? 'On' : notifications ? 'Off' : ''}
                    onPress={openNotifications}
                    last
                  />
                </View>
                <Text style={styles.sectionHint}>
                  When friends join your trips or add places, expenses and plans, when the owner posts an announcement, when a poll starts or closes, and the day before a trip starts.
                </Text>
              </View>
            )}

            {/* Payments: your UPI ID, so trip friends can pay you back. */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Payments</Text>
              <View style={styles.group}>
                <Row
                  icon="credit-card"
                  label="UPI ID"
                  value={profile?.upiId || 'Add'}
                  onPress={() => setUpiOpen(true)}
                  last
                />
              </View>
              <Text style={styles.sectionHint}>
                People on your trips can pay you back from the Budget tab with their UPI app.
              </Text>
            </View>

            {/* Privacy and safety */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Privacy and safety</Text>
              <View style={styles.group}>
                <Row
                  icon="slash"
                  label="Blocked people"
                  onPress={() => navigation.navigate('BlockedPeople')}
                  last={!profile?.isModerator}
                />
                {profile?.isModerator && (
                  <Row icon="flag" label="Reports to review" onPress={() => navigation.navigate('Reports')} />
                )}
                {profile?.isModerator && (
                  <Row icon="check-circle" label="Agencies to verify" onPress={() => navigation.navigate('VerifyAgencies')} />
                )}
                {/* Moderators: try Google's review box (services/reviewPrompt). */}
                {profile?.isModerator && (
                  <Row
                    icon="star"
                    label="Test the review box"
                    onPress={() => {
                      testReviewBox()
                        .then((why) => showAlert(
                          why ? 'Can\'t show it' : 'Asked Google for the review box',
                          why || 'Nothing showed? Google only shows it in a build installed from Google Play, and not to a Google account that has reviewed the app already.'
                        ))
                        .catch((e) => showAlert('Couldn\'t ask for it', e?.message || 'Please try again.'));
                    }}
                    last
                  />
                )}
              </View>
            </View>
          </>
        )}

        {/* Appearance: light, dark, or as the phone is set. */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Appearance</Text>
          <AppearancePicker />
          <Text style={styles.appearanceNote}>System follows your phone's dark mode setting. You can also pull the light bulb on Home.</Text>
        </View>

        {/* Help and feedback */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Help and feedback</Text>
          <View style={styles.group}>
            <Row icon="message-circle" label="Send feedback" onPress={sendFeedback} />
            <Row icon="help-circle" label="Show tips again" onPress={showTipsAgain} />
            <Row icon="share-2" label="Share Wayraa" onPress={shareApp} last />
          </View>
        </View>

        {/* About: the story and the legal pages (also linked on Welcome and Sign up). */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>About</Text>
          <View style={styles.group}>
            <Row icon="heart" label="About Wayraa" onPress={openAbout} />
            <Row icon="shield" label="Privacy policy" onPress={openPrivacyPolicy} />
            <Row icon="file-text" label="Terms of use" onPress={openTerms} />
            <Row icon="info" label="Version" value={appConfig?.expo?.version ? `v${appConfig.expo.version}` : '—'} last />
          </View>
        </View>

        {isAuthenticated ? (
          <View style={styles.section}>
            <View style={styles.group}>
              {/* Logging out: the row itself says so (no full-screen loader). */}
              <Row icon="log-out" label={loggingOut ? 'Logging out…' : 'Log out'} onPress={logOut} danger last busy={loggingOut} />
            </View>
            <TouchableOpacity
              style={styles.deleteLink}
              onPress={openDelete}
              accessibilityRole="button"
              accessibilityLabel="Delete account"
              hitSlop={8}
            >
              <Text style={styles.deleteLinkText}>Delete account</Text>
            </TouchableOpacity>
          </View>
        ) : isAuthReady && (
          <SignInPrompt
            icon="person-circle-outline"
            title="Not signed in"
            subtitle="Sign in to manage your account."
            onSignIn={() => showSignIn()}
          />
        )}
        <Text style={styles.version}>Wayraa {appConfig?.expo?.version ? `v${appConfig.expo.version}` : ''}</Text>
      </ScrollView>

      {header}

      {/* Delete account: explains what happens, then needs "DELETE" typed. */}
      <UpiIdSheet
        visible={upiOpen}
        upiId={profile?.upiId || null}
        onSaved={(upiId) => setProfile((p) => ({ ...(p || {}), upiId }))}
        onClose={() => setUpiOpen(false)}
      />

      <SheetModal visible={deleteOpen} onRequestClose={() => !deleting && setDeleteOpen(false)} style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => !deleting && setDeleteOpen(false)} accessibilityLabel="Close" />
        <View style={[styles.sheet, styles.deleteSheet, { marginBottom: keyboardHeight }]}>
          <View style={styles.grabber} />
          <ScrollView
            style={styles.deleteScroll}
            contentContainerStyle={{ paddingBottom: (keyboardHeight ? 0 : insets.bottom) + SIZES.spacing_lg }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
          <View style={styles.deleteIcon}>
            <Feather name="alert-triangle" size={22} color={COLORS.error} />
          </View>
          <Text style={styles.sheetTitle}>Delete your account?</Text>
          <Text style={styles.sheetHint}>This can't be undone. Here's what happens:</Text>
          {[
            'Your profile, sign-in, favourites and journals are deleted.',
            'Trips only you are on are deleted.',
            'Trips shared with friends stay with them; the longest-standing editor becomes the owner.',
            'Expenses you paid on shared trips stay, shown as "Former traveller".',
          ].map((line) => (
            <View key={line} style={styles.deletePoint}>
              <View style={styles.deleteBullet} />
              <Text style={styles.deletePointText}>{line}</Text>
            </View>
          ))}

          {/* Why they're leaving: optional, a dropdown that opens in place. */}
          <Text style={styles.deleteType}>Why are you leaving? <Text style={styles.deleteOptional}>(optional)</Text></Text>
          <TouchableOpacity
            style={[styles.input, styles.reasonField, reasonMenuOpen && styles.reasonFieldOpen]}
            onPress={() => setReasonMenuOpen((v) => !v)}
            disabled={deleting}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Why are you leaving: ${LEAVE_REASONS.find((r) => r.key === leaveReason)?.label || 'not chosen'}`}
            accessibilityState={{ expanded: reasonMenuOpen }}
          >
            <Text style={[styles.reasonFieldText, !leaveReason && styles.reasonFieldPlaceholder]} numberOfLines={1}>
              {LEAVE_REASONS.find((r) => r.key === leaveReason)?.label || 'Choose a reason'}
            </Text>
            <Feather name={reasonMenuOpen ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.textMuted} />
          </TouchableOpacity>
          {reasonMenuOpen && (
            <View style={styles.reasonMenu}>
              {[{ key: null, label: 'Prefer not to say' }, ...LEAVE_REASONS].map((r, i, all) => {
                const on = leaveReason === r.key;
                return (
                  <TouchableOpacity
                    key={r.key || 'none'}
                    style={[styles.reasonOption, i < all.length - 1 && styles.reasonOptionDivider]}
                    onPress={() => { setLeaveReason(r.key); setReasonMenuOpen(false); }}
                    activeOpacity={0.7}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.reasonOptionText, !r.key && styles.reasonFieldPlaceholder, on && styles.reasonOptionTextOn]}>{r.label}</Text>
                    {on && <Feather name="check" size={16} color={COLORS.primary} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
          {(leaveReason === 'missing_feature' || leaveReason === 'other') && (
            <TextInput
              style={[styles.input, styles.reasonNote]}
              value={leaveNote}
              onChangeText={setLeaveNote}
              placeholder={leaveReason === 'missing_feature' ? 'What were you missing?' : 'Tell us a little more'}
              placeholderTextColor={COLORS.textMuted}
              maxLength={500}
              multiline
              editable={!deleting}
              accessibilityLabel={leaveReason === 'missing_feature' ? 'What were you missing?' : 'Tell us a little more'}
            />
          )}

          <Text style={styles.deleteType}>Type DELETE to confirm</Text>
          <TextInput
            style={styles.input}
            value={deleteText}
            onChangeText={(t) => { setDeleteText(t); setDeleteError(''); }}
            placeholder="DELETE"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!deleting}
            accessibilityLabel="Type DELETE to confirm"
          />
          {!!deleteError && <Text style={styles.nameError}>{deleteError}</Text>}
          <WhyDisabled
            reason={!deleting && deleteText.trim().toUpperCase() !== 'DELETE' ? 'Type DELETE in the box above to confirm' : null}
            label="Delete my account"
          >
            <TouchableOpacity
              style={[styles.deleteButton, (deleting || deleteText.trim().toUpperCase() !== 'DELETE') && styles.saveButtonDisabled]}
              onPress={confirmDelete}
              disabled={deleting || deleteText.trim().toUpperCase() !== 'DELETE'}
              activeOpacity={0.9}
              accessibilityRole="button"
            >
              {deleting ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.saveText}>Delete my account</Text>}
            </TouchableOpacity>
          </WhyDisabled>
          <TouchableOpacity
            style={styles.cancelButton}
            onPress={() => setDeleteOpen(false)}
            disabled={deleting}
            accessibilityRole="button"
          >
            <Text style={styles.cancelText}>Keep my account</Text>
          </TouchableOpacity>
          </ScrollView>
        </View>
      </SheetModal>

    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.backgroundWarm, // alpine frost (60%)
  },
  section: {
    marginTop: SIZES.spacing_lg,
    marginHorizontal: SIZES.spacing_base,
  },
  appearance: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
  },
  appearanceTile: {
    flex: 1,
    height: 78,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
  },
  appearanceTileOn: {
    borderColor: COLORS.accent,
    backgroundColor: isDark ? '#2A2522' : '#FEF6F4',
  },
  appearanceLabel: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  appearanceLabelOn: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
  },
  appearanceNote: {
    marginTop: SIZES.spacing_sm,
    marginHorizontal: SIZES.spacing_xs,
    fontSize: SIZES.xs,
    lineHeight: 17,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  sectionTitle: {
    marginLeft: SIZES.spacing_xs,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  sectionHint: {
    marginTop: SIZES.spacing_sm,
    marginHorizontal: SIZES.spacing_xs,
    fontSize: SIZES.xs,
    lineHeight: 17,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  group: {
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 54,
    paddingHorizontal: SIZES.spacing_base,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: SIZES.radius_sm,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#1F2B36' : '#ECF1F5',
  },
  rowIconDanger: {
    backgroundColor: isDark ? '#3A1E1C' : '#FBEEEC',
  },
  rowLabel: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  rowLabelDanger: {
    color: COLORS.error,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
  },
  rowValue: {
    maxWidth: '50%',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  deleteLink: {
    alignSelf: 'center',
    marginTop: SIZES.spacing_lg,
  },
  deleteLinkText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.error,
    includeFontPadding: false,
  },
  deleteIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#3A1E1C' : '#FBEEEC',
    marginBottom: SIZES.spacing_md,
  },
  deletePoint: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
    marginBottom: 6,
  },
  deleteBullet: {
    width: 5,
    height: 5,
    borderRadius: 3,
    marginTop: 8,
    backgroundColor: COLORS.textSecondary,
  },
  deletePointText: {
    flex: 1,
    fontSize: SIZES.sm,
    lineHeight: 20,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  // The sheet scrolls once the keyboard or a small screen leaves no room.
  deleteSheet: {
    maxHeight: '92%',
  },
  deleteScroll: {
    flexGrow: 0,
  },
  deleteOptional: {
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
  },
  reasonField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  reasonFieldOpen: {
    borderColor: COLORS.primary,
  },
  reasonFieldText: {
    flex: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  reasonFieldPlaceholder: {
    color: COLORS.textMuted,
  },
  reasonMenu: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  reasonOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
  },
  reasonOptionDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  reasonOptionText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  reasonOptionTextOn: {
    fontFamily: 'Poppins_600SemiBold',
  },
  reasonNote: {
    marginTop: SIZES.spacing_sm,
    minHeight: 64,
    textAlignVertical: 'top',
  },
  deleteType: {
    marginTop: SIZES.spacing_md,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  deleteButton: {
    marginTop: SIZES.spacing_base,
    height: 50,
    borderRadius: SIZES.radius_full,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#C4392A',
  },
  cancelButton: {
    alignSelf: 'center',
    paddingVertical: SIZES.spacing_md,
    marginTop: SIZES.spacing_xs,
  },
  cancelText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  version: {
    marginTop: SIZES.spacing_md,
    textAlign: 'center',
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_sm,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    marginBottom: SIZES.spacing_md,
  },
  sheetTitle: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  sheetHint: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginBottom: SIZES.spacing_md,
    includeFontPadding: false,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  nameError: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: '#D33F2F',
    includeFontPadding: false,
  },
  saveButtonDisabled: {
    opacity: 0.5,
  },
  saveText: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
