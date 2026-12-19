import React from 'react';
import { Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants';
import { agencyContactLinks } from '../services';
import AgencyPreview from './AgencyPreview';

/**
 * On an agency trip's Overview: the agency that made it (the same card as
 * its registration preview). Customers get its WhatsApp / Call / Email /
 * Website actions; the agency (and its editors) get "Send to customers".
 */
export default function AgencyTripCard({ agency, tripName, isOwner, onSend, style }) {
  if (!agency) return null;
  const links = agencyContactLinks(agency, tripName);
  const urls = { whatsApp: links.whatsApp, phone: links.call, email: links.email, website: links.website || agency.website };
  const open = (key) => urls[key] && Linking.openURL(urls[key]).catch(() => {});
  const staff = isOwner || !!onSend;

  return (
    <AgencyPreview
      style={[styles.card, style]}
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
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: SIZES.spacing_md },
  send: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 999,
    backgroundColor: COLORS.textPrimary,
  },
  sendText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
});
