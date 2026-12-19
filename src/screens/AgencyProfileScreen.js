import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Switch,
  Pressable,
} from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeInLeft, FadeInRight } from 'react-native-reanimated';
import { SIZES, PALETTE } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ScreenHeader } from '../components';
import { showAlert } from '../components/AppDialog';
import AgencyPreview from '../components/AgencyPreview';
import AgencyWelcome from '../components/AgencyWelcome';
import RegionPickerSheet from '../components/RegionPickerSheet';
import { SaveLabel, useSaveConfirm, useShake } from '../components/Motion';
import {
  getMyAgency,
  peekMyAgency,
  saveMyAgency,
  deleteMyAgency,
  uploadAgencyLogo,
  removeAgencyLogo,
} from '../services';
import { isAgencyMode, switchAccount } from '../services/agencyMode';
import { localDigits, prettyLocal, isFullNumber, phoneForSave, whatsAppForSave, numbersFrom } from '../utils/agencyPhone';

const STEPS = 4;

const formFrom = (a) => ({
  name: a?.name || '',
  city: a?.city || '',
  email: a?.email || '',
  website: a?.website || '',
  ...numbersFrom(a),
});

/** What the backend gets. */
const payloadOf = (f) => ({
  name: f.name.trim(),
  city: f.city.trim() || null,
  phone: phoneForSave(f.phone),
  whatsApp: whatsAppForSave(f.whatsAppSame ? f.phone : f.whatsApp),
  email: f.email.trim() || null,
  website: f.website.trim() || null,
});

const contactsOf = (f) => ({
  whatsApp: isFullNumber(f.whatsAppSame ? f.phone : f.whatsApp),
  phone: isFullNumber(f.phone),
  email: !!f.email.trim(),
  website: !!f.website.trim(),
});

/** One row of a form card: icon, label, input. */
function Field({ icon, label, optional, required, focused, onFocusChange, inputRef, prefix, last, children, ...input }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  return (
    <Pressable onPress={() => inputRef?.current?.focus()} style={[styles.field, !last && styles.fieldDivider]}>
      <View style={[styles.fieldIcon, focused && styles.fieldIconOn]}>
        <Ionicons name={icon} size={17} color={focused ? COLORS.accent : COLORS.textSecondary} />
      </View>
      <View style={styles.fieldBody}>
        <Text style={[styles.label, focused && styles.labelOn]}>
          {label}
          {required ? <Text style={styles.labelHint}>  Required</Text> : null}
          {optional ? <Text style={styles.labelHint}>  Optional</Text> : null}
        </Text>
        <View style={styles.inputRow}>
          {!!prefix && <Text style={styles.prefix}>{prefix}</Text>}
          <TextInput
            ref={inputRef}
            style={styles.input}
            placeholderTextColor={COLORS.textLight}
            autoCorrect={false}
            onFocus={() => onFocusChange(true)}
            onBlur={() => onFocusChange(false)}
            accessibilityLabel={label}
            {...input}
          />
        </View>
        {children}
      </View>
    </Pressable>
  );
}

/**
 * Register as a travel agency (three steps: name, logo, contact), or edit it
 * (one form). A live card on top shows how customers will see the agency as
 * it's filled in. Registering ends on "You're an agency now". Opened from
 * Profile, a trip's share sheet, or a wayraa.com/agency link.
 */
export default function AgencyProfileScreen({ navigation, route }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const fromTrip = route?.params?.from === 'trip';
  const [headerHeight, setHeaderHeight] = useState(0);
  const [agency, setAgency] = useState(() => peekMyAgency()); // undefined = loading
  const [form, setForm] = useState(() => formFrom(peekMyAgency()));
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1); // which way the steps slide
  const [focused, setFocused] = useState(null);
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  // A logo picked while registering: shown at once, uploaded on register.
  const [pendingLogo, setPendingLogo] = useState(null);
  const [error, setError] = useState('');
  const [welcome, setWelcome] = useState(false);
  const [regionOpen, setRegionOpen] = useState(false);
  const [saved, confirmSaved] = useSaveConfirm();
  const [shakeStyle, shake] = useShake();
  const refs = {
    name: useRef(null),
    phone: useRef(null),
    whatsApp: useRef(null),
    email: useRef(null),
    website: useRef(null),
  };
  const scrollRef = useRef(null);

  const registering = !agency;
  const dirty = !!agency && JSON.stringify(payloadOf(formFrom(agency))) !== JSON.stringify(payloadOf(form));

  useEffect(() => {
    // The fresh answer can land after typing has started: only refill the
    // form when it brings a saved agency (never wipe what's being typed).
    getMyAgency()
      .then((a) => {
        setAgency(a);
        if (a) setForm(formFrom(a));
      })
      .catch(() => setAgency((prev) => (prev === undefined ? null : prev)));
  }, []);

  const set = (key) => (v) => setForm((prev) => ({ ...prev, [key]: v }));
  const setNumber = (key) => (v) => setForm((prev) => ({ ...prev, [key]: localDigits(v) }));
  const focusProps = (key) => ({
    focused: focused === key,
    onFocusChange: (on) => setFocused((k) => (on ? key : k === key ? null : k)),
    inputRef: refs[key],
  });

  const fail = (message, focusKey) => {
    setError(message);
    shake();
    if (focusKey) refs[focusKey].current?.focus();
    return false;
  };

  /** Is this step (or the whole form) good to go? Says what's missing if not. */
  const check = (which) => {
    if ((which === 0 || which === 'all') && !form.name.trim()) return fail('Add your agency\'s name.', 'name');
    if (which === 2 || which === 'all') {
      if (!isFullNumber(form.phone)) return fail('Add your 10-digit phone number.', 'phone');
      if (!form.whatsAppSame && form.whatsApp && !isFullNumber(form.whatsApp)) return fail('The WhatsApp number needs 10 digits.', 'whatsApp');
    }
    setError('');
    return true;
  };

  const goTo = (next) => {
    setError('');
    setDir(next > step ? 1 : -1);
    setStep(next);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const save = async () => {
    if (saving || !check('all')) return;
    setSaving(true);
    setError('');
    try {
      let a = await saveMyAgency(payloadOf(form));
      if (registering && pendingLogo) {
        try { a = await uploadAgencyLogo(pendingLogo); } catch { /* can be added again later */ }
      }
      setAgency(a);
      setForm(formFrom(a));
      setPendingLogo(null);
      if (registering) setWelcome(true);
      else confirmSaved();
    } catch (e) {
      fail(e?.message || 'Couldn\'t save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const next = () => {
    if (!check(step)) return;
    if (step < STEPS - 1) goTo(step + 1);
    else save();
  };

  const back = () => {
    if (registering && step > 0) goTo(step - 1);
    else navigation.goBack();
  };

  const pickLogo = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    if (registering) { setPendingLogo(asset); return; }
    setLogoBusy(true);
    setError('');
    try {
      setAgency(await uploadAgencyLogo(asset));
    } catch (e) {
      setError(e?.message || 'Couldn\'t upload the logo.');
    } finally {
      setLogoBusy(false);
    }
  };

  const removeLogo = async () => {
    if (registering) { setPendingLogo(null); return; }
    setLogoBusy(true);
    try { setAgency(await removeAgencyLogo()); } catch (e) { setError(e?.message || 'Couldn\'t remove the logo.'); } finally { setLogoBusy(false); }
  };

  const onLogoPress = () => {
    const has = registering ? !!pendingLogo : !!agency?.logoUrl;
    if (!has) { pickLogo(); return; }
    showAlert('Your logo', undefined, [
      { text: 'Choose another', icon: 'image-outline', onPress: pickLogo },
      { text: 'Remove', icon: 'trash-outline', style: 'destructive', onPress: removeLogo },
      { text: 'Cancel', style: 'cancel' },
    ], { sheet: true });
  };

  // Delete the agency for good. (Just using the app for yourself for a while
  // is Switch account on Profile: nothing is deleted.)
  const askDelete = () => showAlert(
    'Delete your agency?',
    'Removed: your agency name, logo, phone, WhatsApp, email, website and the Verified badge. Customers stop seeing your agency card on your trips.\n\n'
      + 'Kept: all your trips and plans. Links you sent keep working, and customers who joined keep getting updates.\n\n'
      + 'Only taking a break? Use Switch account on Profile instead. You can register again anytime, but Verified has to be checked again.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete agency',
        style: 'destructive',
        onPress: async () => {
          setSaving(true);
          // In agency mode, deleting switches the app to the personal side
          // (new tabs), so this screen is gone: nothing to go back from.
          const wasAgencyMode = isAgencyMode();
          try {
            await deleteMyAgency();
            if (!wasAgencyMode) navigation.goBack();
          } catch (e) {
            setError(e?.message || 'Couldn\'t delete the agency.');
            setSaving(false);
          }
        },
      },
    ],
  );

  const logoUri = registering ? pendingLogo?.uri : agency?.logoUrl;

  // ── Pieces shared by the steps and the edit form ──
  const nameFields = (
    <View style={styles.group}>
      <Field
        icon="briefcase-outline"
        label="Agency name"
        required={!registering}
        {...focusProps('name')}
        value={form.name}
        onChangeText={set('name')}
        placeholder="e.g. Himalayan Trails"
        maxLength={80}
        autoCapitalize="words"
        returnKeyType={registering ? 'done' : 'next'}
        submitBehavior={registering ? 'blurAndSubmit' : 'submit'}
        onSubmitEditing={() => (registering ? next() : refs.phone.current?.focus())}
      />
      {/* Based in: picked from a list (All of India, a state or UT) */}
      <Pressable
        onPress={() => { setFocused(null); setRegionOpen(true); }}
        style={({ pressed }) => [styles.field, pressed && styles.fieldPressed]}
        accessibilityRole="button"
        accessibilityLabel={form.city ? `Based in ${form.city}. Change` : 'Choose where you are based'}
      >
        <View style={styles.fieldIcon}>
          <Ionicons name="location-outline" size={17} color={COLORS.textSecondary} />
        </View>
        <View style={styles.fieldBody}>
          <Text style={styles.label}>Based in<Text style={styles.labelHint}>  Optional</Text></Text>
          <Text style={[styles.pickValue, !form.city && styles.pickPlaceholder]} numberOfLines={1}>
            {form.city || 'All of India, or a state'}
          </Text>
        </View>
        <Ionicons name="chevron-down" size={18} color={COLORS.textMuted} style={styles.pickChevron} />
      </Pressable>
    </View>
  );

  const contactFields = (
    <>
      <View style={styles.group}>
        <Field
          icon="call-outline"
          label="Phone"
          required
          prefix="+91"
          {...focusProps('phone')}
          value={prettyLocal(form.phone)}
          onChangeText={setNumber('phone')}
          placeholder="10-digit mobile number"
          maxLength={11}
          keyboardType="number-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
        />
        <View style={[styles.switchRow, form.whatsAppSame && styles.switchRowLast]}>
          <View style={[styles.fieldIcon, styles.waIcon]}>
            <Ionicons name="logo-whatsapp" size={17} color={COLORS.white} />
          </View>
          <Text style={styles.switchText}>WhatsApp on this number</Text>
          <Switch
            value={form.whatsAppSame}
            onValueChange={(on) => setForm((prev) => ({ ...prev, whatsAppSame: on }))}
            trackColor={{ true: COLORS.accent, false: COLORS.border }}
            thumbColor={COLORS.white}
            ios_backgroundColor={COLORS.border}
            accessibilityLabel="WhatsApp on this number"
          />
        </View>
        {!form.whatsAppSame && (
          <Animated.View entering={FadeInDown.duration(220)}>
            <Field
              icon="logo-whatsapp"
              label="WhatsApp number"
              optional
              prefix="+91"
              last
              {...focusProps('whatsApp')}
              value={prettyLocal(form.whatsApp)}
              onChangeText={setNumber('whatsApp')}
              placeholder="10-digit mobile number"
              maxLength={11}
              keyboardType="number-pad"
            />
          </Animated.View>
        )}
      </View>
      <View style={[styles.group, styles.groupGap]}>
        <Field
          icon="mail-outline"
          label="Email"
          optional
          {...focusProps('email')}
          value={form.email}
          onChangeText={set('email')}
          placeholder="hello@agency.com"
          maxLength={120}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => refs.website.current?.focus()}
        />
        <Field
          icon="globe-outline"
          label="Website"
          optional
          last
          {...focusProps('website')}
          value={form.website}
          onChangeText={set('website')}
          placeholder="agency.com"
          maxLength={200}
          keyboardType="url"
          autoCapitalize="none"
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
          onSubmitEditing={registering ? next : save}
        />
      </View>
    </>
  );

  // ── Registering: one step at a time ──
  const STEP_COPY = [
    { title: 'What\'s your agency called?', text: 'This is the name customers see on every trip you send.' },
    { title: 'Add your logo', text: 'It sits on your trips next to your name. A square logo looks best.' },
    { title: 'How do customers reach you?', text: 'Each one becomes a button on your trips. Most customers will tap WhatsApp.' },
    { title: 'Looking good', text: 'Customers see this on every trip you send. Go back to change anything, or edit it later.' },
  ];
  const enter = (dir > 0 ? FadeInRight : FadeInLeft).duration(260);

  const renderStep = () => (
    <Animated.View key={step} entering={enter}>
      <Text style={styles.stepTitle}>{STEP_COPY[step].title}</Text>
      <Text style={styles.stepText}>{STEP_COPY[step].text}</Text>
      {step === 0 && nameFields}
      {step === 1 && (
        <View style={styles.logoStep}>
          <Pressable
            onPress={onLogoPress}
            style={({ pressed }) => [styles.logoDrop, !!logoUri && styles.logoDropFilled, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={logoUri ? 'Change your logo' : 'Add your logo'}
          >
            {logoUri ? (
              <Image source={{ uri: logoUri }} style={styles.logoDropImage} contentFit="cover" transition={150} />
            ) : (
              <>
                <View style={styles.logoDropIcon}>
                  <Ionicons name="image-outline" size={26} color={COLORS.accent} />
                </View>
                <Text style={styles.logoDropText}>Choose a logo</Text>
                <Text style={styles.logoDropHint}>PNG or JPG</Text>
              </>
            )}
          </Pressable>
          {!!logoUri && (
            <View style={styles.logoActions}>
              <TouchableOpacity onPress={pickLogo} accessibilityRole="button"><Text style={styles.linkText}>Choose another</Text></TouchableOpacity>
              <Text style={styles.dot}>·</Text>
              <TouchableOpacity onPress={removeLogo} accessibilityRole="button"><Text style={styles.linkTextMuted}>Remove</Text></TouchableOpacity>
            </View>
          )}
        </View>
      )}
      {step === 2 && contactFields}
      {step === 3 && (
        <AgencyPreview name={form.name} city={form.city} logoUri={logoUri} contacts={contactsOf(form)} />
      )}
    </Animated.View>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle={statusBar} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingTop: headerHeight + SIZES.spacing_md }]}
        >
          {agency === undefined ? (
            <ActivityIndicator color={COLORS.accent} style={styles.loading} />
          ) : (
            <>
              {registering && (
                <View style={styles.progress} accessibilityLabel={`Step ${step + 1} of ${STEPS}`}>
                  {Array.from({ length: STEPS }, (_, i) => (
                    <Animated.View key={i} style={[styles.progressBar, i <= step && styles.progressBarOn]} />
                  ))}
                </View>
              )}

              <View style={styles.formArea}>
                {registering ? renderStep() : (
                  <Animated.View entering={FadeInDown.duration(320)}>
                    {/* Logo: a card like the fields; tap anywhere to change it */}
                    <Text style={styles.sectionTitle}>Logo</Text>
                    <Pressable
                      onPress={onLogoPress}
                      disabled={logoBusy}
                      style={({ pressed }) => [styles.group, styles.logoRow, pressed && styles.logoRowPressed]}
                      accessibilityRole="button"
                      accessibilityLabel={logoUri ? 'Change your logo' : 'Add your logo'}
                    >
                      <View style={styles.logoTile}>
                        {logoUri
                          ? <Image source={{ uri: logoUri }} style={styles.logoTileImage} contentFit="cover" transition={150} />
                          : <Ionicons name="image-outline" size={22} color={COLORS.accent} />}
                        {logoBusy && <View style={styles.logoTileBusy}><ActivityIndicator color={COLORS.white} /></View>}
                      </View>
                      <View style={styles.logoRowText}>
                        <Text style={styles.logoRowTitle}>{logoUri ? 'Your logo' : 'No logo yet'}</Text>
                        <Text style={styles.logoRowSub}>Shows on every trip you send</Text>
                      </View>
                      <View style={styles.logoRowButton}>
                        <Text style={styles.logoRowButtonText}>{logoUri ? 'Change' : 'Add'}</Text>
                      </View>
                    </Pressable>
                    <Text style={[styles.sectionTitle, styles.sectionGap]}>Your agency</Text>
                    {nameFields}
                    <Text style={[styles.sectionTitle, styles.sectionGap]}>How customers reach you</Text>
                    {contactFields}
                  </Animated.View>
                )}
              </View>

              {!!error && <Text style={styles.error}>{error}</Text>}

              <Animated.View style={shakeStyle}>
                {registering ? (
                  <TouchableOpacity style={styles.save} onPress={next} disabled={saving} activeOpacity={0.9} accessibilityRole="button">
                    <SaveLabel
                      saving={saving}
                      saved={false}
                      label={step < STEPS - 1 ? (step === 1 && !logoUri ? 'Skip for now' : 'Continue') : 'Register my agency'}
                      textStyle={styles.saveText}
                    />
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={[styles.save, !dirty && !saved && styles.saveIdle]}
                    onPress={save}
                    disabled={saving || !dirty}
                    activeOpacity={0.9}
                    accessibilityRole="button"
                  >
                    <SaveLabel saving={saving} saved={saved} label="Save changes" textStyle={styles.saveText} />
                  </TouchableOpacity>
                )}
              </Animated.View>

              {!registering && (
                <TouchableOpacity style={styles.switchBack} onPress={askDelete} disabled={saving} accessibilityRole="button">
                  <Text style={styles.switchBackText}>Delete agency</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <ScreenHeader
        title={registering ? 'Register your agency' : 'Your agency'}
        subtitle={registering ? `Step ${step + 1} of ${STEPS}` : 'On every trip you send'}
        onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
        titleStyle={styles.headerTitle}
        left={(
          <TouchableOpacity
            style={styles.backButton}
            onPress={back}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={registering && step > 0 ? 'Previous step' : 'Go back'}
          >
            <Ionicons name="chevron-back" size={24} color={COLORS.textPrimary} />
          </TouchableOpacity>
        )}
      />
      <RegionPickerSheet
        visible={regionOpen}
        value={form.city}
        onPick={(r) => { set('city')(r); setRegionOpen(false); }}
        onClose={() => setRegionOpen(false)}
      />
      <AgencyWelcome
        visible={welcome}
        agency={agency}
        contacts={contactsOf(form)}
        onClose={() => {
          setWelcome(false);
          navigation.goBack();
          // Registered from Profile: straight to the agency side (Dashboard).
          // From a trip: back to that trip; the switch is on Profile.
          if (!fromTrip && agency) {
            setTimeout(() => switchAccount(true, { name: agency.name, image: agency.logoUrl ? { logo: agency.logoUrl } : null }), 350);
          }
        }}
        closeLabel={fromTrip ? 'Back to my trip' : 'Start sending trips'}
      />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.backgroundWarm },
  flex: { flex: 1 },
  content: { paddingHorizontal: SIZES.spacing_base, paddingBottom: 140 },
  loading: { marginTop: 60 },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: SIZES.lg + 2, lineHeight: 26 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  progress: { flexDirection: 'row', gap: 6, marginBottom: SIZES.spacing_lg },
  progressBar: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    transitionProperty: 'backgroundColor',
    transitionDuration: '240ms',
  },
  progressBarOn: { backgroundColor: COLORS.accent },
  sectionTitle: {
    marginLeft: SIZES.spacing_xs,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.xs,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  sectionGap: { marginTop: SIZES.spacing_lg },
  formArea: {},
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
  },
  logoRowPressed: { opacity: 0.85 },
  logoTile: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PALETTE.orangeTint,
  },
  logoRowText: { flex: 1, minWidth: 0 },
  logoRowTitle: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  logoRowSub: { marginTop: 2, fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  logoRowButton: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 999,
    justifyContent: 'center',
    backgroundColor: COLORS.backgroundWarm,
  },
  logoRowButtonText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  logoTileImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  logoTileBusy: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(28,40,51,0.45)',
  },
  stepTitle: {
    fontSize: 24,
    lineHeight: 30,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  stepText: {
    marginTop: 6,
    marginBottom: SIZES.spacing_lg,
    fontSize: SIZES.sm,
    lineHeight: 20,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  group: { borderRadius: SIZES.radius_lg, backgroundColor: COLORS.surface, overflow: 'hidden' },
  groupGap: { marginTop: SIZES.spacing_md },
  field: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_sm + 2,
  },
  fieldDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.border },
  fieldIcon: {
    width: 36,
    height: 36,
    marginTop: 2,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.backgroundWarm,
  },
  fieldIconOn: { backgroundColor: PALETTE.orangeTint },
  fieldPressed: { backgroundColor: isDark ? '#1F2B36' : '#FBFCFD' },
  pickValue: { paddingVertical: 6, fontSize: SIZES.md, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
  pickPlaceholder: { color: COLORS.textLight },
  pickChevron: { alignSelf: 'center' },
  waIcon: { marginTop: 0, backgroundColor: '#1FA855' },
  fieldBody: { flex: 1, minWidth: 0 },
  label: { fontSize: SIZES.xs, fontFamily: 'Poppins_600SemiBold', color: COLORS.textMuted, includeFontPadding: false },
  labelOn: { color: COLORS.accentText },
  labelHint: { fontFamily: 'Poppins_400Regular', color: COLORS.textLight },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  prefix: { fontSize: SIZES.md, fontFamily: 'Poppins_500Medium', color: COLORS.textSecondary, includeFontPadding: false },
  input: {
    flex: 1,
    minHeight: 34,
    paddingVertical: 4,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  switchRowLast: { borderBottomWidth: 0 },
  switchText: { flex: 1, fontSize: SIZES.md, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
  logoStep: { alignItems: 'center' },
  logoDrop: {
    width: 168,
    height: 168,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  logoDropFilled: { borderWidth: 0 },
  logoDropImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  logoDropIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PALETTE.orangeTint,
  },
  logoDropText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  logoDropHint: { fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textMuted, includeFontPadding: false },
  logoActions: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_sm, marginTop: SIZES.spacing_md },
  linkText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText, includeFontPadding: false },
  linkTextMuted: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textMuted, includeFontPadding: false },
  dot: { color: COLORS.textLight },
  error: {
    marginTop: SIZES.spacing_base,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    textAlign: 'center',
    includeFontPadding: false,
  },
  save: {
    height: 54,
    marginTop: SIZES.spacing_lg,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: COLORS.accent,
  },
  saveIdle: { backgroundColor: COLORS.textLight },
  saveText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  switchBack: { alignSelf: 'center', marginTop: SIZES.spacing_xl, padding: SIZES.spacing_sm },
  switchBackText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.error, includeFontPadding: false },
}));
