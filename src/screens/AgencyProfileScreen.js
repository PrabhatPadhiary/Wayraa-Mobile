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
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { COLORS, SIZES, PALETTE } from '../constants';
import { ScreenHeader } from '../components';
import { showAlert } from '../components/AppDialog';
import AgencyPreview from '../components/AgencyPreview';
import AgencyWelcome from '../components/AgencyWelcome';
import { SaveLabel, useSaveConfirm, useShake } from '../components/Motion';
import {
  getMyAgency,
  peekMyAgency,
  saveMyAgency,
  deleteMyAgency,
  uploadAgencyLogo,
  removeAgencyLogo,
} from '../services';

const EMPTY = { name: '', city: '', phone: '', whatsApp: '', email: '', website: '' };

const GROUPS = [
  {
    title: 'Your agency',
    fields: [
      { key: 'name', label: 'Agency name', icon: 'briefcase-outline', placeholder: 'e.g. Himalayan Trails', max: 80, required: true, capitalize: 'words' },
      { key: 'city', label: 'Based in', icon: 'location-outline', placeholder: 'e.g. Manali, Himachal Pradesh', max: 80, capitalize: 'words' },
    ],
  },
  {
    title: 'How customers reach you',
    note: 'Each one becomes a button on your trips.',
    fields: [
      { key: 'whatsApp', label: 'WhatsApp', icon: 'logo-whatsapp', placeholder: '+91 98765 43210', max: 20, keyboard: 'phone-pad' },
      { key: 'phone', label: 'Phone', icon: 'call-outline', placeholder: '+91 98765 43210', max: 30, keyboard: 'phone-pad' },
      { key: 'email', label: 'Email', icon: 'mail-outline', placeholder: 'hello@agency.com', max: 120, keyboard: 'email-address' },
      { key: 'website', label: 'Website', icon: 'globe-outline', placeholder: 'agency.com', max: 200, keyboard: 'url' },
    ],
  },
];

const formFrom = (a) => (a ? {
  name: a.name || '',
  city: a.city || '',
  phone: a.phone || '',
  whatsApp: a.whatsApp ? `+${a.whatsApp}` : '',
  email: a.email || '',
  website: a.website || '',
} : EMPTY);

const contactsOf = (f) => ({
  whatsApp: !!f.whatsApp?.trim(),
  phone: !!f.phone?.trim(),
  email: !!f.email?.trim(),
  website: !!f.website?.trim(),
});

/**
 * Register as a travel agency, or edit it (from Profile, a trip's share
 * sheet, or a wayraa.com/agency link). A live card on top shows how
 * customers will see the agency as it's filled in; the logo is tapped on
 * that card. Registering ends on "You're an agency now".
 */
export default function AgencyProfileScreen({ navigation, route }) {
  const fromTrip = route?.params?.from === 'trip';
  const [headerHeight, setHeaderHeight] = useState(0);
  const [agency, setAgency] = useState(() => peekMyAgency()); // undefined = loading
  const [form, setForm] = useState(() => formFrom(peekMyAgency()));
  const [focused, setFocused] = useState(null);
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  // A logo picked before registering: shown at once, uploaded on register.
  const [pendingLogo, setPendingLogo] = useState(null);
  const [error, setError] = useState('');
  const [welcome, setWelcome] = useState(false);
  const [saved, confirmSaved] = useSaveConfirm();
  const [shakeStyle, shake] = useShake();
  const inputs = useRef({});

  const registering = !agency;
  const dirty = !!agency && JSON.stringify(formFrom(agency)) !== JSON.stringify(form);

  useEffect(() => {
    getMyAgency()
      .then((a) => { setAgency(a); setForm(formFrom(a)); })
      .catch(() => setAgency((prev) => (prev === undefined ? null : prev)));
  }, []);

  const set = (key) => (v) => setForm((prev) => ({ ...prev, [key]: v }));

  const save = async () => {
    if (saving) return;
    if (!form.name.trim()) {
      setError('Add your agency\'s name.');
      shake();
      inputs.current.name?.focus();
      return;
    }
    setSaving(true);
    setError('');
    try {
      let a = await saveMyAgency(form);
      if (registering && pendingLogo) {
        try { a = await uploadAgencyLogo(pendingLogo); } catch { /* the logo can be added again later */ }
      }
      setAgency(a);
      setForm(formFrom(a));
      setPendingLogo(null);
      if (registering) setWelcome(true);
      else confirmSaved();
    } catch (e) {
      setError(e?.message || 'Couldn\'t save. Please try again.');
      shake();
    } finally {
      setSaving(false);
    }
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

  const onLogoPress = () => {
    const has = registering ? !!pendingLogo : !!agency?.logoUrl;
    if (!has) { pickLogo(); return; }
    showAlert('Your logo', undefined, [
      { text: 'Choose another', icon: 'image-outline', onPress: pickLogo },
      {
        text: 'Remove',
        icon: 'trash-outline',
        style: 'destructive',
        onPress: async () => {
          if (registering) { setPendingLogo(null); return; }
          setLogoBusy(true);
          try { setAgency(await removeAgencyLogo()); } catch (e) { setError(e?.message || 'Couldn\'t remove the logo.'); } finally { setLogoBusy(false); }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ], { sheet: true });
  };

  const askSwitchBack = () => showAlert(
    'Switch back to a personal account?',
    'Your agency details and logo are removed, and your trips stop showing them. The trips themselves stay.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Switch back',
        style: 'destructive',
        onPress: async () => {
          setSaving(true);
          try {
            await deleteMyAgency();
            navigation.goBack();
          } catch (e) {
            setError(e?.message || 'Couldn\'t switch back.');
            setSaving(false);
          }
        },
      },
    ],
  );

  const closeWelcome = () => {
    setWelcome(false);
    navigation.goBack();
  };

  const allFields = GROUPS.flatMap((g) => g.fields);
  const logoUri = registering ? pendingLogo?.uri : agency?.logoUrl;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingTop: headerHeight + SIZES.spacing_md }]}
        >
          {agency === undefined ? (
            <ActivityIndicator color={COLORS.accent} style={styles.loading} />
          ) : (
            <>
              {registering && (
                <Animated.View entering={FadeInDown.duration(320)}>
                  <Text style={styles.lead}>Send trips, not PDFs.</Text>
                  <Text style={styles.intro}>
                    Customers get one link with the plan, your logo and your WhatsApp. No app needed, and they can follow changes live.
                  </Text>
                </Animated.View>
              )}

              {/* How customers see you, live */}
              <Animated.View entering={FadeInDown.duration(360).delay(60)}>
                <Text style={styles.sectionTitle}>How customers see you</Text>
                <AgencyPreview
                  name={form.name}
                  city={form.city}
                  logoUri={logoUri}
                  contacts={contactsOf(form)}
                  onPickLogo={onLogoPress}
                  logoBusy={logoBusy}
                />
                {!logoUri && <Text style={styles.logoHint}>Tap the square to add your logo.</Text>}
              </Animated.View>

              {GROUPS.map((g, gi) => (
                <Animated.View key={g.title} entering={FadeInDown.duration(360).delay(120 + gi * 60)} style={styles.groupWrap}>
                  <Text style={styles.sectionTitle}>{g.title}</Text>
                  <View style={styles.group}>
                    {g.fields.map((f, i) => {
                      const on = focused === f.key;
                      const next = allFields[allFields.indexOf(f) + 1];
                      return (
                        <TouchableOpacity
                          key={f.key}
                          activeOpacity={1}
                          onPress={() => inputs.current[f.key]?.focus()}
                          style={[styles.field, i < g.fields.length - 1 && styles.fieldDivider]}
                        >
                          <View style={[styles.fieldIcon, on && styles.fieldIconOn]}>
                            <Ionicons name={f.icon} size={17} color={on ? COLORS.accent : COLORS.textSecondary} />
                          </View>
                          <View style={styles.fieldBody}>
                            <Text style={[styles.label, on && styles.labelOn]}>
                              {f.label}{f.required ? <Text style={styles.required}>  Required</Text> : null}
                            </Text>
                            <TextInput
                              ref={(r) => { inputs.current[f.key] = r; }}
                              style={styles.input}
                              value={form[f.key]}
                              onChangeText={set(f.key)}
                              onFocus={() => setFocused(f.key)}
                              onBlur={() => setFocused((k) => (k === f.key ? null : k))}
                              placeholder={f.placeholder}
                              placeholderTextColor={COLORS.textLight}
                              maxLength={f.max}
                              keyboardType={f.keyboard || 'default'}
                              autoCapitalize={f.capitalize || 'none'}
                              autoCorrect={false}
                              returnKeyType={next ? 'next' : 'done'}
                              onSubmitEditing={() => (next ? inputs.current[next.key]?.focus() : save())}
                              submitBehavior={next ? 'submit' : 'blurAndSubmit'}
                              accessibilityLabel={f.label}
                            />
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {!!g.note && <Text style={styles.note}>{g.note}</Text>}
                </Animated.View>
              ))}

              {!!error && <Text style={styles.error}>{error}</Text>}

              <Animated.View style={shakeStyle}>
                <TouchableOpacity
                  style={[styles.save, !registering && !dirty && !saved && styles.saveIdle]}
                  onPress={save}
                  disabled={saving || (!registering && !dirty)}
                  activeOpacity={0.9}
                  accessibilityRole="button"
                >
                  <SaveLabel
                    saving={saving}
                    saved={saved}
                    label={registering ? 'Register my agency' : 'Save changes'}
                    textStyle={styles.saveText}
                  />
                </TouchableOpacity>
              </Animated.View>

              {!registering && (
                <TouchableOpacity style={styles.switchBack} onPress={askSwitchBack} disabled={saving} accessibilityRole="button">
                  <Text style={styles.switchBackText}>Switch back to a personal account</Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <ScreenHeader
        title={registering ? 'Register your agency' : 'Your agency'}
        subtitle={registering ? 'Takes a minute' : 'On every trip you send'}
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
      <AgencyWelcome
        visible={welcome}
        agency={agency}
        contacts={contactsOf(form)}
        onClose={closeWelcome}
        closeLabel={fromTrip ? 'Back to my trip' : 'Start sending trips'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.backgroundWarm },
  flex: { flex: 1 },
  content: { paddingHorizontal: SIZES.spacing_base, paddingBottom: 140 },
  loading: { marginTop: 60 },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  lead: {
    fontSize: 24,
    lineHeight: 30,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  intro: {
    marginTop: 6,
    marginBottom: SIZES.spacing_lg,
    fontSize: SIZES.sm,
    lineHeight: 21,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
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
  logoHint: {
    marginTop: SIZES.spacing_sm,
    marginLeft: SIZES.spacing_xs,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  groupWrap: { marginTop: SIZES.spacing_lg },
  group: {
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.white,
    overflow: 'hidden',
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_sm + 2,
  },
  fieldDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.border },
  fieldIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.backgroundWarm,
  },
  fieldIconOn: { backgroundColor: PALETTE.orangeTint },
  fieldBody: { flex: 1, minWidth: 0 },
  label: { fontSize: SIZES.xs, fontFamily: 'Poppins_600SemiBold', color: COLORS.textMuted, includeFontPadding: false },
  labelOn: { color: COLORS.accentDeep },
  required: { fontFamily: 'Poppins_400Regular', color: COLORS.textLight },
  input: {
    minHeight: 34,
    paddingVertical: 4,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  note: {
    marginTop: SIZES.spacing_sm,
    marginLeft: SIZES.spacing_xs,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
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
});
