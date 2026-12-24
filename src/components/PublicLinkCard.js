import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Share, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { getPublicLink, createPublicLink, deletePublicLink } from '../services';
import { showAlert } from './AppDialog';

/**
 * "Share as a web page": the trip's public link (wayraa.com/t/<id>). Anyone
 * with it sees the plan in a browser (days, stays, map, weather) without
 * signing in or joining, like sending a PDF but always up to date. People,
 * money, the checklist and polls stay private.
 *
 * Off until the owner turns it on. The owner can also make a new link (the
 * old one stops working) or turn it off. Editors can share it once it's on.
 */
export default function PublicLinkCard({ trip, isOwner, forCustomers }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  // undefined = loading, null = off, { id, link } = on
  const [link, setLink] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!trip?.id) return undefined;
    let alive = true;
    setFailed(false);
    getPublicLink(trip.id)
      .then((l) => { if (alive) setLink(l); })
      .catch(() => { if (alive) { setLink(null); setFailed(true); } });
    return () => { alive = false; };
  }, [trip?.id]);

  const run = async (action) => {
    setBusy(true);
    try {
      setLink(await action());
      setFailed(false);
    } catch (e) {
      showAlert('Something went wrong', e?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const shareText = (l) => (forCustomers
    ? `${trip.name}: your day-by-day trip plan. Tap "Get updates" on it for live changes. ${l.link}`
    : `${trip.name}: the day-by-day plan, stays and map. ${l.link}`);

  // Agencies send trips on WhatsApp, so it gets its own button.
  const sendOnWhatsApp = () => {
    if (!link?.link) return;
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(shareText(link))}`).catch(() => share());
  };

  const share = async (l = link) => {
    if (!l?.link) return;
    const message = shareText(l);
    try {
      await Share.share({ message, url: l.link }, { subject: trip.name });
    } catch {
      // Closed the share sheet.
    }
  };

  // Turning it on goes straight to sharing: that's why you turned it on.
  const turnOn = () => run(async () => {
    const l = await createPublicLink(trip.id);
    setTimeout(() => share(l), 250);
    return l;
  });

  const askNewLink = () => showAlert(
    'Make a new link?',
    'The current link stops working. Anyone you sent it to will need the new one.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'New link', onPress: () => run(() => createPublicLink(trip.id)) },
    ],
  );

  const askTurnOff = () => showAlert(
    'Turn off the public link?',
    'The link stops working and the plan is no longer visible to anyone who has it. People on the trip keep their access.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Turn off', style: 'destructive', onPress: () => run(() => deletePublicLink(trip.id)) },
    ],
  );

  const on = !!link;

  // Owner's link options, behind ••• on the compact customers' card.
  const openOptions = () => showAlert('Customer link', 'Anyone with the link can view the plan.', [
    { text: 'Make a new link', icon: 'refresh-outline', onPress: askNewLink },
    { text: 'Turn off the link', icon: 'close-circle-outline', style: 'destructive', onPress: askTurnOff },
    { text: 'Cancel', style: 'cancel' },
  ], { sheet: true });

  // Agency trip: compact. One line of what it is, WhatsApp beside a share
  // button, and the owner's options behind •••.
  if (forCustomers) {
    return (
      <View style={[styles.card, styles.cardCompact]}>
        <View style={styles.head}>
          <View style={[styles.icon, styles.iconSmall]}>
            <Ionicons name="globe-outline" size={16} color={COLORS.primary} />
          </View>
          <View style={styles.headText}>
            <Text style={styles.title}>Send to customers</Text>
            <Text style={styles.status} numberOfLines={1}>
              {link === undefined
                ? 'Checking…'
                : on
                  ? 'Opens in any browser, with your logo'
                  : failed ? 'Couldn\'t check the link' : 'Your trip as a web page, no app needed'}
            </Text>
          </View>
          {on && isOwner && (
            busy
              ? <ActivityIndicator size="small" color={COLORS.accent} />
              : (
                <TouchableOpacity onPress={openOptions} hitSlop={10} accessibilityRole="button" accessibilityLabel="Link options">
                  <Ionicons name="ellipsis-horizontal" size={18} color={COLORS.textSecondary} />
                </TouchableOpacity>
              )
          )}
        </View>

        {link === undefined ? (
          <ActivityIndicator color={COLORS.accent} style={styles.loading} />
        ) : on ? (
          <View style={styles.compactRow}>
            <TouchableOpacity
              style={[styles.button, styles.buttonWa, styles.compactMain, busy && styles.buttonBusy]}
              onPress={sendOnWhatsApp}
              disabled={busy}
              activeOpacity={0.9}
              accessibilityRole="button"
              accessibilityLabel="Send the link on WhatsApp"
            >
              <Ionicons name="logo-whatsapp" size={17} color={COLORS.white} />
              <Text style={[styles.buttonText, styles.compactText]}>Send on WhatsApp</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, styles.buttonQuiet, styles.compactSide, busy && styles.buttonBusy]}
              onPress={() => share()}
              disabled={busy}
              activeOpacity={0.9}
              accessibilityRole="button"
              accessibilityLabel="Share the link another way"
            >
              <Ionicons name="share-outline" size={18} color={COLORS.primary} />
            </TouchableOpacity>
          </View>
        ) : isOwner ? (
          <TouchableOpacity
            style={[styles.button, styles.buttonQuiet, styles.compactSolo, busy && styles.buttonBusy]}
            onPress={turnOn}
            disabled={busy}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel="Turn on the customer link and share it"
          >
            {busy ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : (
              <>
                <Ionicons name="globe-outline" size={17} color={COLORS.primary} />
                <Text style={[styles.buttonText, styles.buttonTextQuiet, styles.compactText]}>Turn on and share</Text>
              </>
            )}
          </TouchableOpacity>
        ) : (
          <Text style={styles.ownerOnly}>Only the trip owner can turn this on.</Text>
        )}
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.icon}>
          <Ionicons name="globe-outline" size={18} color={COLORS.primary} />
        </View>
        <View style={styles.headText}>
          <Text style={styles.title}>{forCustomers ? 'Send to customers' : 'Share as a web page'}</Text>
          <Text style={styles.status}>
            {link === undefined ? 'Checking…' : on ? 'On · anyone with the link can view' : 'Off'}
          </Text>
        </View>
      </View>

      <Text style={styles.hint}>
        {forCustomers
          ? 'One link for all your customers. It opens in any browser with your logo and contact, and they can tap "Get updates" to join for live changes and the trip essentials.'
          : 'Opens in any browser, no app or sign-in needed. Shows the days, stays and map. People, money and the checklist stay private.'}
      </Text>

      {link === undefined ? (
        <ActivityIndicator color={COLORS.accent} style={styles.loading} />
      ) : on ? (
        <>
          <View style={styles.linkRow}>
            <Ionicons name="link-outline" size={16} color={COLORS.textSecondary} />
            <Text style={styles.linkText} numberOfLines={1} selectable>
              {link.link.replace(/^https?:\/\//, '')}
            </Text>
          </View>
          {forCustomers && (
            <TouchableOpacity
              style={[styles.button, styles.buttonWa, busy && styles.buttonBusy]}
              onPress={sendOnWhatsApp}
              disabled={busy}
              activeOpacity={0.9}
              accessibilityRole="button"
              accessibilityLabel="Send the link on WhatsApp"
            >
              <Ionicons name="logo-whatsapp" size={18} color={COLORS.white} />
              <Text style={styles.buttonText}>Send on WhatsApp</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.button, forCustomers && styles.buttonQuiet, busy && styles.buttonBusy]}
            onPress={() => share()}
            disabled={busy}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel="Share the public link"
          >
            <Ionicons name="share-outline" size={18} color={forCustomers ? COLORS.primary : COLORS.white} />
            <Text style={[styles.buttonText, forCustomers && styles.buttonTextQuiet]}>{forCustomers ? 'Share another way' : 'Share link'}</Text>
          </TouchableOpacity>
          {isOwner && (
            <View style={styles.actions}>
              {busy ? (
                <ActivityIndicator size="small" color={COLORS.accent} />
              ) : (
                <>
                  <TouchableOpacity onPress={askNewLink} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={styles.action}>New link</Text>
                  </TouchableOpacity>
                  <Text style={styles.actionDot}>·</Text>
                  <TouchableOpacity onPress={askTurnOff} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={[styles.action, styles.actionDanger]}>Turn off</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}
        </>
      ) : isOwner ? (
        <TouchableOpacity
          style={[styles.button, styles.buttonQuiet, busy && styles.buttonBusy]}
          onPress={turnOn}
          disabled={busy}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel="Turn on the public link and share it"
        >
          {busy ? (
            <ActivityIndicator color={COLORS.primary} />
          ) : (
            <>
              <Ionicons name="globe-outline" size={18} color={COLORS.primary} />
              <Text style={[styles.buttonText, styles.buttonTextQuiet]}>Turn on and share</Text>
            </>
          )}
        </TouchableOpacity>
      ) : (
        <Text style={styles.ownerOnly}>
          {failed ? 'Couldn\'t check the link. Check your connection.' : 'Only the trip owner can turn this on.'}
        </Text>
      )}
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  card: {
    padding: SIZES.spacing_base,
    borderRadius: SIZES.radius_lg,
    backgroundColor: isDark ? '#1F2B36' : '#F5F8FA',
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    marginBottom: SIZES.spacing_lg,
  },
  cardCompact: {
    paddingVertical: SIZES.spacing_md,
    marginBottom: SIZES.spacing_md,
  },
  iconSmall: { width: 32, height: 32, borderRadius: 16 },
  compactRow: { flexDirection: 'row', gap: SIZES.spacing_sm, marginTop: SIZES.spacing_md },
  compactMain: { flex: 1, height: 42, marginTop: 0 },
  compactSolo: { height: 42 },
  compactSide: { width: 42, height: 42, marginTop: 0 },
  compactText: { fontSize: SIZES.md },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? '#1F2B36' : '#E6EDF2',
  },
  headText: { flex: 1 },
  title: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  status: {
    marginTop: 2,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hint: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    lineHeight: 19,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  loading: { marginTop: SIZES.spacing_md },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    height: 44,
    marginTop: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  linkText: {
    flex: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    height: 48,
    marginTop: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.primaryFill,
  },
  buttonQuiet: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  buttonWa: { backgroundColor: '#1FA855' },
  buttonBusy: { opacity: 0.8 },
  buttonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  buttonTextQuiet: { color: COLORS.primary },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_md,
  },
  action: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  actionDanger: { color: '#C8352B' },
  actionDot: { color: COLORS.textMuted },
  ownerOnly: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
}));
