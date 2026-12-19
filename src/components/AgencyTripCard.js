import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { agencyContactLinks, reportAgency, AGENCY_REPORT_REASONS } from '../services';
import { AuthRequiredError } from '../services/errors';
import { showAlert } from './AppDialog';
import { showSignIn } from './SignInHost';
import AgencyPreview from './AgencyPreview';

/**
 * On an agency trip's Overview: the agency that made it (the same card as
 * its registration preview). Customers get its WhatsApp / Call / Email /
 * Website actions and "Report this agency"; the agency (and its editors)
 * get "Send to customers".
 *
 * @param {{ tripId?, shareId? }} [reportFrom]  the trip, to report its agency
 */
export default function AgencyTripCard({ agency, tripName, isOwner, onSend, reportFrom, style }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  if (!agency) return null;
  const links = agencyContactLinks(agency, tripName);
  const urls = { whatsApp: links.whatsApp, phone: links.call, email: links.email, website: links.website || agency.website };
  const open = (key) => urls[key] && Linking.openURL(urls[key]).catch(() => {});
  const staff = isOwner || !!onSend;

  const report = () => showAlert(
    `Report ${agency.name}?`,
    'Tell us what\'s wrong. Wayraa checks every report, and your name isn\'t shared with the agency.',
    [
      ...AGENCY_REPORT_REASONS.map((r) => ({
        text: r.label,
        icon: 'flag-outline',
        onPress: async () => {
          try {
            await reportAgency(reportFrom, r.key);
            showAlert('Thanks for letting us know', 'We\'ll look into this agency within 24 hours.');
          } catch (e) {
            if (e instanceof AuthRequiredError) showSignIn();
            else showAlert('Couldn\'t send the report', e?.message || 'Please try again.');
          }
        },
      })),
      { text: 'Cancel', style: 'cancel' },
    ],
    { sheet: true },
  );

  return (
    <View style={[styles.wrap, style]}>
      <AgencyPreview
        name={agency.name}
        city={agency.city}
        logoUri={agency.logoUrl}
        verified={!!agency.verified}
        contacts={{ whatsApp: !!urls.whatsApp, phone: !!urls.phone, email: !!urls.email, website: !!urls.website }}
        onAction={open}
        footer={staff && onSend ? (
          <TouchableOpacity style={styles.send} onPress={onSend} activeOpacity={0.85} accessibilityRole="button">
            <Ionicons name="paper-plane-outline" size={16} color={COLORS.white} />
            <Text style={styles.sendText}>Send to customers</Text>
          </TouchableOpacity>
        ) : undefined}
      />
      {!staff && !!reportFrom && (
        <TouchableOpacity style={styles.report} onPress={report} hitSlop={8} accessibilityRole="button">
          <Ionicons name="flag-outline" size={12} color={COLORS.textMuted} />
          <Text style={styles.reportText}>Report this agency</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  wrap: { marginBottom: SIZES.spacing_md },
  send: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    backgroundColor: isDark ? COLORS.accent : COLORS.inkFill,
  },
  sendText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  report: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: SIZES.spacing_md,
    paddingVertical: 4,
  },
  reportText: { fontSize: SIZES.xs, fontFamily: 'Poppins_500Medium', color: COLORS.textMuted, includeFontPadding: false },
}));
