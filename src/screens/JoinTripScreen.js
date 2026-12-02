import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  ScrollView,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants';
import { SignInPrompt } from '../components';
import { fallbackGradientFor } from '../components/PlaceTile';
import { ROLE_INFO } from '../components/TravellersSheet';
import QrScanCard from '../components/QrScanCard';
import { showPassPrint } from '../components/PassPrintOverlay';
import { getInvitationPreview, joinTrip, parseInviteId, AuthRequiredError } from '../services';
import { normalizePhotoUrl } from '../utils/placePhotos';
import { formatDateRange, dayCount } from '../utils/tripDates';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import { LoaderOverlay } from '../components/WayraaLoader';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';

/**
 * Join a trip from an invite.
 *
 * Opened two ways:
 *  - from an invite link that opens the app (wayraa://join/<id>), which passes
 *    `inviteId`; the preview loads straight away;
 *  - from My Trips → "Join a trip", where you scan a friend's trip QR (in a
 *    card on the page, or from a screenshot), or paste the link they sent
 *    (https://wayraa.com/join/<id>), with a Paste button when something's
 *    copied.
 *
 * Shows the trip (when, where, who's going) and the role you'll get. Joining
 * prints your boarding pass (PassPrintOverlay), which lands on the trip page.
 */

/** A scanned or pasted text that's a Wayraa invite: its id, or null. */
function inviteIdFrom(text) {
  const t = (text || '').trim();
  const id = parseInviteId(t);
  if (!id) return null;
  // A link to an invite, or just the id itself (not any QR with a GUID in it).
  return /wayraa(\.com)?:?\/+join\//i.test(t) || t.toLowerCase() === id ? id : null;
}

/** "Goa → Gokarna", "Goa → Hampi +2", or "Goa". */
function routeLabel(names) {
  const list = (names || []).filter(Boolean);
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];
  const more = list.length - 2;
  return `${list[0]} → ${list[list.length - 1]}${more > 0 ? ` +${more}` : ''}`;
}

/** "Riya is going", "Riya and Sam are going", "Riya, Sam and 3 others are going". */
function goingLabel(going, count) {
  const names = going.map((g) => g.name).filter(Boolean).slice(0, 2);
  const total = Math.max(count || 0, going.length);
  if (names.length === 0) return `${total} ${total === 1 ? 'traveller' : 'travellers'} going`;
  const others = total - names.length;
  if (others <= 0) return names.length === 1 ? `${names[0]} is going` : `${names[0]} and ${names[1]} are going`;
  return `${names.join(', ')} and ${others} ${others === 1 ? 'other' : 'others'} are going`;
}

function Avatar({ name, photoUrl, size = 30, style }) {
  const [failed, setFailed] = useState(false);
  const uri = !failed ? normalizePhotoUrl(photoUrl, size * 3) : null;
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: avatarColorFor(name) }, styles.avatar, style]}>
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size }} contentFit="cover" onError={() => setFailed(true)} />
      ) : (
        <Text style={[styles.avatarText, { fontSize: size * 0.38 }]}>{initialsFor(name)}</Text>
      )}
    </View>
  );
}

export default function JoinTripScreen({ navigation, route }) {
  // The bottom bar slides away while scrolling down, back on scroll up.
  const onBarScroll = useHideTabBarOnScroll();
  const initialId = parseInviteId(route?.params?.inviteId);
  const [input, setInput] = useState('');
  const [inviteId, setInviteId] = useState(initialId);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(!!initialId);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);
  const [alreadyOnTrip, setAlreadyOnTrip] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  // Something's copied: offer Paste (checking doesn't read it, so no prompt).
  const [hasClip, setHasClip] = useState(false);

  useFocusEffect(useCallback(() => {
    let live = true;
    Clipboard.hasStringAsync().then((has) => { if (live) setHasClip(has); }).catch(() => {});
    return () => { live = false; };
  }, []));

  const loadPreview = useCallback(async (id) => {
    setLoading(true);
    setError('');
    setPreview(null);
    setAlreadyOnTrip(false);
    setPhotoFailed(false);
    try {
      const next = await getInvitationPreview(id);
      setPreview(next);
      setAlreadyOnTrip(!!next?.alreadyMember);
    } catch (e) {
      if (e instanceof AuthRequiredError) setNeedsAuth(true);
      else setError(e?.message || 'This invite link isn\'t valid.');
    } finally {
      setLoading(false);
    }
  }, []);

  // A new link can arrive while this screen is open (tapping another invite).
  useEffect(() => {
    const id = parseInviteId(route?.params?.inviteId);
    if (id) setInviteId(id);
  }, [route?.params?.inviteId]);

  useEffect(() => {
    if (inviteId) loadPreview(inviteId);
  }, [inviteId, loadPreview]);

  const lookUp = (id) => {
    if (id === inviteId) loadPreview(id);
    else setInviteId(id);
  };

  const submitLink = () => {
    const id = parseInviteId(input);
    if (!id) {
      setError('That doesn\'t look like an invite link. Paste the whole link you were sent.');
      return;
    }
    lookUp(id);
  };

  // The scan card: true when the QR was an invite (it then stops scanning).
  const onScan = (text) => {
    const id = inviteIdFrom(text);
    if (!id) return false;
    setError('');
    lookUp(id);
    return true;
  };

  const paste = async () => {
    const text = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (!text) {
      setHasClip(false);
      return;
    }
    setInput(text);
    const id = parseInviteId(text);
    if (id) {
      setError('');
      lookUp(id);
    } else {
      setError('What you copied isn\'t an invite link. Copy the whole link you were sent.');
    }
  };

  // Back to scanning / pasting another invite.
  const startOver = () => {
    setPreview(null);
    setInviteId(null);
    setInput('');
    setError('');
    setAlreadyOnTrip(false);
  };

  const openTrip = (tripId, tripName) => {
    navigation.replace('TripDetail', { tripId, tripName });
  };

  const handleJoin = async () => {
    if (!inviteId || joining || !preview?.trip) return;
    const t = preview.trip;
    const stopNames = t.stopNames?.length ? t.stopNames : [t.primaryDestination || t.name];
    setJoining(true);
    setError('');
    const joined = joinTrip(inviteId);
    joined.catch(() => {}); // handled below and by the print
    // Your boarding pass prints while you join (in place of a loader), then
    // flies onto the trip's ticket. If joining fails, it closes straight away.
    const printed = showPassPrint({
      trip: { id: `join-${inviteId}`, name: t.name },
      ticket: {
        trip: { startDate: t.startDate, endDate: t.endDate },
        places: stopNames,
        stops: stopNames.length,
        spots: t.spotCount || 0,
        members: (t.going || []).map((g, i) => ({ userId: `going-${i}`, name: g.name, photoUrl: g.photoUrl })),
        memberCount: (t.travellerCount || 1) + 1,
      },
      ready: joined,
    });
    try {
      const trip = await joined;
      navigation.replace('TripDetail', { tripId: trip.id, tripName: trip.name, printLanding: true });
      await printed;
    } catch (e) {
      await printed;
      if (e instanceof AuthRequiredError) setNeedsAuth(true);
      else if (e?.alreadyMember) setAlreadyOnTrip(true);
      else setError(e?.message || 'Could not join the trip. Please try again.');
      setJoining(false);
    }
  };

  if (needsAuth) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor={COLORS.white} />
        <SignInPrompt
          icon="people-outline"
          title="Sign in to join the trip"
          subtitle="You've been invited to plan a trip together. Sign in or create an account to join."
          onSignIn={() => navigation.navigate('Welcome')}
        />
      </SafeAreaView>
    );
  }

  const trip = preview?.trip;
  const role = ROLE_INFO[(preview?.role || '').toLowerCase()] || ROLE_INFO.member;
  const cover = !photoFailed ? normalizePhotoUrl(trip?.coverPhotoUrl, 800) : null;
  const place = trip?.primaryDestination || trip?.name || '';
  const found = !!trip && !loading;
  // Scan / paste: until a trip is found (not when opened from a link).
  const showFinders = !initialId && !found;

  const dates = trip && formatDateRange(trip.startDate, trip.endDate);
  const days = trip && dayCount(trip.startDate, trip.endDate);
  const stopNames = trip?.stopNames?.length ? trip.stopNames : (trip?.primaryDestination ? [trip.primaryDestination] : []);
  const routeText = routeLabel(stopNames);
  const stopCount = stopNames.length;
  const spotCount = trip?.spotCount || 0;
  const going = trip?.going || [];

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.white} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        {/* Back: above the content, so it stays put while you scroll. */}
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityLabel="Go back"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="arrow-back" size={24} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          onScroll={onBarScroll}
          scrollEventThrottle={16}
        >

          <Text style={styles.title}>Join a trip</Text>
          <Text style={styles.subtitle}>
            {initialId || found
              ? 'You\'ve been invited to plan a trip together.'
              : 'Scan a friend\'s trip QR, or paste the invite link they sent.'}
          </Text>

          {showFinders && (
            <>
              <QrScanCard onScan={onScan} />

              <View style={styles.orRow}>
                <View style={styles.orLine} />
                <Text style={styles.orText}>or paste a link</Text>
                <View style={styles.orLine} />
              </View>

              <View style={styles.inputRow}>
                <Ionicons name="link-outline" size={18} color={COLORS.textMuted} />
                <TextInput
                  style={styles.input}
                  placeholder="https://wayraa.com/join/…"
                  placeholderTextColor={COLORS.textMuted}
                  value={input}
                  onChangeText={(t) => { setInput(t); setError(''); }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  returnKeyType="go"
                  onSubmitEditing={submitLink}
                  accessibilityLabel="Invite link"
                />
                {!input && hasClip && (
                  <TouchableOpacity
                    style={styles.pasteChip}
                    onPress={paste}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Paste the invite link"
                  >
                    <Ionicons name="clipboard-outline" size={14} color={COLORS.accentDeep} />
                    <Text style={styles.pasteText}>Paste</Text>
                  </TouchableOpacity>
                )}
                {!!input && (
                  <TouchableOpacity
                    onPress={() => { setInput(''); setError(''); }}
                    accessibilityLabel="Clear"
                    hitSlop={8}
                  >
                    <Ionicons name="close-circle" size={18} color={COLORS.textLight} />
                  </TouchableOpacity>
                )}
              </View>
              {!!input.trim() && (
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={submitLink}
                  disabled={loading}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  <Text style={styles.secondaryButtonText}>Find trip</Text>
                </TouchableOpacity>
              )}
            </>
          )}

          {!!error && (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={18} color="#D33F2F" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          {found && (
            <View style={styles.tripCard}>
              <View style={styles.cover}>
                {cover ? (
                  <Image
                    source={{ uri: cover }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    transition={200}
                    onError={() => setPhotoFailed(true)}
                  />
                ) : (
                  <LinearGradient
                    colors={fallbackGradientFor(place)}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFill}
                  />
                )}
                <LinearGradient
                  colors={['rgba(0,0,0,0.25)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.6)']}
                  locations={[0, 0.35, 1]}
                  style={StyleSheet.absoluteFill}
                />
                {!!trip.ownerFirstName && (
                  <View style={styles.ownerChip}>
                    <Avatar name={trip.ownerFirstName} photoUrl={trip.ownerPhotoUrl} size={22} />
                    <Text style={styles.ownerText} numberOfLines={1}>{trip.ownerFirstName}'s trip</Text>
                  </View>
                )}
                <View style={styles.coverText}>
                  <Text style={styles.tripName} numberOfLines={2}>{trip.name}</Text>
                  {!!trip.primaryDestination && (
                    <View style={styles.placeRow}>
                      <Ionicons name="location" size={13} color={COLORS.white} />
                      <Text style={styles.placeText} numberOfLines={1}>{trip.primaryDestination}</Text>
                    </View>
                  )}
                </View>
              </View>

              <View style={styles.cardBody}>
                {/* When, where, who's going. */}
                <View style={styles.facts}>
                  <View style={styles.fact}>
                    <Ionicons name="calendar-outline" size={17} color={COLORS.primaryLight} />
                    <Text style={styles.factText} numberOfLines={1}>
                      {dates ? `${dates}${days ? ` · ${days} ${days === 1 ? 'day' : 'days'}` : ''}` : 'Dates not set yet'}
                    </Text>
                  </View>
                  {!!routeText && (
                    <View style={styles.fact}>
                      <Ionicons name="navigate-outline" size={17} color={COLORS.primaryLight} />
                      <Text style={styles.factText} numberOfLines={1}>
                        {routeText}
                        <Text style={styles.factMuted}>
                          {`  ·  ${stopCount} ${stopCount === 1 ? 'stop' : 'stops'}${spotCount ? `, ${spotCount} ${spotCount === 1 ? 'spot' : 'spots'}` : ''}`}
                        </Text>
                      </Text>
                    </View>
                  )}
                  <View style={styles.fact}>
                    {going.length > 0 ? (
                      <View style={styles.avatarStack}>
                        {going.slice(0, 4).map((g, i) => (
                          <Avatar key={i} name={g.name} photoUrl={g.photoUrl} size={26} style={i > 0 && styles.avatarOverlap} />
                        ))}
                      </View>
                    ) : (
                      <Ionicons name="people-outline" size={17} color={COLORS.primaryLight} />
                    )}
                    <Text style={styles.factText} numberOfLines={1}>{goingLabel(going, trip.travellerCount)}</Text>
                  </View>
                </View>

                {!!trip.description && <Text style={styles.description}>{trip.description}</Text>}

                {!alreadyOnTrip && (
                  <View style={[styles.roleBox, { backgroundColor: role.bg }]}>
                    <Ionicons name={role.icon} size={18} color={role.color} />
                    <View style={styles.flex}>
                      <Text style={[styles.roleTitle, { color: role.color }]}>You'll join as {role.label.toLowerCase()}</Text>
                      <Text style={styles.roleHint}>{role.hint}</Text>
                    </View>
                  </View>
                )}

                {alreadyOnTrip ? (
                  <>
                    <Text style={styles.already}>You're already on this trip.</Text>
                    <TouchableOpacity
                      style={styles.primaryButton}
                      onPress={() => openTrip(trip.id, trip.name)}
                      activeOpacity={0.9}
                      accessibilityRole="button"
                    >
                      <Text style={styles.primaryButtonText}>Open trip</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity
                    style={[styles.primaryButton, joining && styles.disabled]}
                    onPress={handleJoin}
                    disabled={joining}
                    activeOpacity={0.9}
                    accessibilityRole="button"
                  >
                    <Text style={styles.primaryButtonText}>Join trip</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {found && !initialId && !joining && (
            <TouchableOpacity style={styles.startOver} onPress={startOver} accessibilityRole="button" hitSlop={8}>
              <Ionicons name="qr-code-outline" size={15} color={COLORS.primaryLight} />
              <Text style={styles.startOverText}>Scan or paste a different invite</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      {/* Finding the trip: the animated logo over the page. Joining has the print. */}
      <LoaderOverlay visible={loading} message="Finding the trip…" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_xl,
    paddingBottom: 140,
  },
  backButton: {
    marginTop: SIZES.spacing_lg,
    marginLeft: SIZES.spacing_lg,
    alignSelf: 'flex-start',
  },
  title: {
    fontSize: SIZES.xxl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  subtitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginBottom: SIZES.spacing_lg,
    includeFontPadding: false,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_base,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
  },
  input: {
    flex: 1,
    paddingVertical: SIZES.spacing_base,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  secondaryButton: {
    marginTop: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    alignItems: 'center',
    backgroundColor: COLORS.primary,
  },
  secondaryButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
  orRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_md,
  },
  orLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
  },
  orText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  pasteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 6,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accent + '1A',
  },
  pasteText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentDeep,
    includeFontPadding: false,
  },
  ownerChip: {
    position: 'absolute',
    top: SIZES.spacing_md,
    left: SIZES.spacing_md,
    maxWidth: '70%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 3,
    paddingRight: SIZES.spacing_md,
    paddingVertical: 3,
    borderRadius: SIZES.radius_full,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  ownerText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  facts: {
    gap: SIZES.spacing_md,
    marginBottom: SIZES.spacing_base,
  },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 26,
  },
  factText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  factMuted: {
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  avatarStack: {
    flexDirection: 'row',
  },
  avatar: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  avatarOverlap: {
    marginLeft: -9,
  },
  avatarText: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  startOver: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'center',
    marginTop: SIZES.spacing_lg,
  },
  startOverText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.primaryLight,
    includeFontPadding: false,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_lg,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: '#FBEEEC',
  },
  errorText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: '#AE3325',
    includeFontPadding: false,
  },
  tripCard: {
    marginTop: SIZES.spacing_lg,
    borderRadius: SIZES.radius_xl,
    overflow: 'hidden',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: '#E9EDF1',
  },
  cover: {
    height: 180,
    justifyContent: 'flex-end',
  },
  coverText: {
    padding: SIZES.spacing_base,
  },
  tripName: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  placeText: {
    flexShrink: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.white,
    includeFontPadding: false,
  },
  cardBody: {
    padding: SIZES.spacing_base,
  },
  description: {
    fontSize: SIZES.md,
    lineHeight: 21,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginBottom: SIZES.spacing_md,
    includeFontPadding: false,
  },
  roleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
  },
  roleTitle: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
  },
  roleHint: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  already: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  primaryButton: {
    marginTop: SIZES.spacing_base,
    height: 50,
    borderRadius: SIZES.radius_full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
  },
  primaryButtonText: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
});
