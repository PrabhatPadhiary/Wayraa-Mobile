import React, { useEffect, useState } from 'react';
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
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants';
import { ScreenHeader } from '../components';
import { showAlert } from '../components/AppDialog';
import { getMyAgency, saveMyAgency, deleteMyAgency, uploadAgencyLogo, removeAgencyLogo } from '../services';

const EMPTY = { name: '', city: '', phone: '', whatsApp: '', email: '', website: '' };

const FIELDS = [
  { key: 'name', label: 'Agency name', placeholder: 'e.g. Himalayan Trails', max: 80, required: true },
  { key: 'city', label: 'Based in', placeholder: 'e.g. Manali, Himachal Pradesh', max: 80 },
  { key: 'phone', label: 'Phone', placeholder: '+91 98765 43210', max: 30, keyboard: 'phone-pad' },
  { key: 'whatsApp', label: 'WhatsApp', placeholder: '+91 98765 43210', max: 20, keyboard: 'phone-pad' },
  { key: 'email', label: 'Email', placeholder: 'hello@agency.com', max: 120, keyboard: 'email-address' },
  { key: 'website', label: 'Website', placeholder: 'agency.com', max: 200, keyboard: 'url' },
];

function initialsOf(name) {
  return String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
}

/**
 * Travel agency (from Settings): the business profile that makes this an
 * agency account. Its trips then show the agency (logo, WhatsApp, call) on
 * their link and to customers on the trip, and new trips are agency trips.
 */
export default function AgencyProfileScreen({ navigation }) {
  const [headerHeight, setHeaderHeight] = useState(0);
  const [agency, setAgency] = useState(undefined); // undefined = loading
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [error, setError] = useState('');

  const fill = (a) => setForm(a ? {
    name: a.name || '',
    city: a.city || '',
    phone: a.phone || '',
    whatsApp: a.whatsApp ? `+${a.whatsApp}` : '',
    email: a.email || '',
    website: a.website || '',
  } : EMPTY);

  useEffect(() => {
    getMyAgency()
      .then((a) => { setAgency(a); fill(a); })
      .catch(() => { setAgency(null); });
  }, []);

  const save = async () => {
    if (saving || !form.name.trim()) return;
    setSaving(true);
    setError('');
    const first = !agency;
    try {
      const a = await saveMyAgency(form);
      setAgency(a);
      fill(a);
      showAlert(
        first ? 'You\'re set up as an agency' : 'Saved',
        first ? 'Add your logo, then new trips you create will carry your name and contact.' : 'Your trips show the new details.',
      );
    } catch (e) {
      setError(e?.message || 'Couldn\'t save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const pickLogo = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (result.canceled || !result.assets?.length) return;
    setLogoBusy(true);
    setError('');
    try {
      setAgency(await uploadAgencyLogo(result.assets[0]));
    } catch (e) {
      setError(e?.message || 'Couldn\'t upload the logo.');
    } finally {
      setLogoBusy(false);
    }
  };

  const askRemoveLogo = () => showAlert('Remove the logo?', 'Your initials show instead.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Remove',
      style: 'destructive',
      onPress: async () => {
        setLogoBusy(true);
        try { setAgency(await removeAgencyLogo()); } catch (e) { setError(e?.message || 'Couldn\'t remove the logo.'); } finally { setLogoBusy(false); }
      },
    },
  ]);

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
              <Text style={styles.intro}>
                Send customers a link instead of a PDF: your logo and contact on the plan, live updates, and no app needed for them.
              </Text>

              {/* Logo: after the first save */}
              {agency ? (
                <View style={styles.logoRow}>
                  <View style={styles.logo}>
                    {agency.logoUrl
                      ? <Image source={{ uri: agency.logoUrl }} style={styles.logoImage} contentFit="contain" />
                      : <Text style={styles.logoInitials}>{initialsOf(agency.name)}</Text>}
                  </View>
                  {logoBusy ? (
                    <ActivityIndicator color={COLORS.accent} />
                  ) : (
                    <View style={styles.logoActions}>
                      <TouchableOpacity style={styles.pill} onPress={pickLogo} accessibilityRole="button">
                        <Text style={styles.pillText}>{agency.logoUrl ? 'Change logo' : 'Add logo'}</Text>
                      </TouchableOpacity>
                      {!!agency.logoUrl && (
                        <TouchableOpacity onPress={askRemoveLogo} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                          <Text style={styles.linkText}>Remove</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              ) : (
                <Text style={styles.hint}>You can add your logo after saving.</Text>
              )}

              <View style={styles.group}>
                {FIELDS.map((f, i) => (
                  <View key={f.key} style={[styles.field, i < FIELDS.length - 1 && styles.fieldDivider]}>
                    <Text style={styles.label}>{f.label}{f.required ? ' *' : ''}</Text>
                    <TextInput
                      style={styles.input}
                      value={form[f.key]}
                      onChangeText={(v) => setForm((prev) => ({ ...prev, [f.key]: v }))}
                      placeholder={f.placeholder}
                      placeholderTextColor={COLORS.textMuted}
                      maxLength={f.max}
                      keyboardType={f.keyboard || 'default'}
                      autoCapitalize={f.keyboard ? 'none' : 'words'}
                      autoCorrect={false}
                      accessibilityLabel={f.label}
                    />
                  </View>
                ))}
              </View>

              {!!error && <Text style={styles.error}>{error}</Text>}

              <TouchableOpacity
                style={[styles.save, (!form.name.trim() || saving) && styles.saveOff]}
                onPress={save}
                disabled={!form.name.trim() || saving}
                activeOpacity={0.9}
                accessibilityRole="button"
              >
                {saving ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.saveText}>{agency ? 'Save' : 'Set up agency profile'}</Text>}
              </TouchableOpacity>

              {!!agency && (
                <>
                  <Text style={styles.hint}>
                    New trips you create are agency trips: no budget or polls, the checklist becomes "Things to carry", and customers can join from the trip's link for live updates.
                  </Text>
                  <TouchableOpacity style={styles.switchBack} onPress={askSwitchBack} disabled={saving} accessibilityRole="button">
                    <Text style={styles.switchBackText}>Switch back to a personal account</Text>
                  </TouchableOpacity>
                </>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <ScreenHeader
        title="Travel agency"
        subtitle="Your business on the trips you send"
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.backgroundWarm },
  flex: { flex: 1 },
  content: { paddingHorizontal: SIZES.spacing_base, paddingBottom: 140 },
  loading: { marginTop: 60 },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  intro: {
    marginBottom: SIZES.spacing_base,
    fontSize: SIZES.sm,
    lineHeight: 20,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md, marginBottom: SIZES.spacing_base },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
  },
  logoImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: COLORS.white },
  logoInitials: { fontSize: 20, fontFamily: 'Poppins_700Bold', color: COLORS.white, includeFontPadding: false },
  logoActions: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md },
  pill: {
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: 9,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  pillText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  linkText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.primary, includeFontPadding: false },
  hint: {
    marginVertical: SIZES.spacing_sm,
    fontSize: SIZES.xs,
    lineHeight: 17,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  group: {
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E9EDF1',
    overflow: 'hidden',
  },
  field: { paddingHorizontal: SIZES.spacing_base, paddingTop: SIZES.spacing_md, paddingBottom: SIZES.spacing_sm },
  fieldDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.border },
  label: { fontSize: SIZES.xs, fontFamily: 'Poppins_600SemiBold', color: COLORS.textSecondary, includeFontPadding: false },
  input: {
    minHeight: 40,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    paddingVertical: 6,
    includeFontPadding: false,
  },
  error: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    textAlign: 'center',
    includeFontPadding: false,
  },
  save: {
    height: 50,
    marginTop: SIZES.spacing_lg,
    borderRadius: SIZES.radius_full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.textPrimary,
  },
  saveOff: { opacity: 0.45 },
  saveText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  switchBack: { alignSelf: 'center', marginTop: SIZES.spacing_lg, padding: SIZES.spacing_sm },
  switchBackText: { fontSize: SIZES.sm, fontFamily: 'Poppins_600SemiBold', color: COLORS.error, includeFontPadding: false },
});
