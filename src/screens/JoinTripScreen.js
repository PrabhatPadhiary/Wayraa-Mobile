import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  ScrollView,
  StatusBar,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import Image from '../components/PlaceImage';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { SignInPrompt } from '../components';
import { ROLE_INFO, themedRole } from '../components/TravellersSheet';
import QrScanCard from '../components/QrScanCard';
import Reanimated from 'react-native-reanimated';
import { useShake } from '../components/Motion';
import { showPassFlip } from '../components/PassFlipOverlay';
import CreateTripTicket from '../components/CreateTripTicket';
import { getInvitationPreview, joinTrip, parseInviteId, AuthRequiredError } from '../services';
import { normalizePhotoUrl } from '../utils/placePhotos';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import Skeleton from '../components/Skeleton';
import useHideTabBarOnScroll from '../hooks/useHideTabBarOnScroll';
import { useBottomBar } from '../context/BottomBarContext';
import { showSignIn } from '../components/SignInHost';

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
 * Shows the trip as a ticket (the same one as Create trip: its photo, name,
 * place, when and who's going) and the role you'll get. Joining stamps it
 * and flips it over into your boarding pass (PassFlipOverlay), which lands
 * on the trip page.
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
  const styles = useStyles();
  const [failed, setFailed] = useState(false);
  const uri = !failed ? normalizePhotoUrl(photoUrl) : null;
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
  const { statusBar } = useTheme();
  const styles = useStyles();
  const theme = useTheme();
  const { colors: COLORS } = theme;
  // The bottom bar slides away while scrolling down, back on scroll up.
  const onBarScroll = useHideTabBarOnScroll();
  const initialId = parseInviteId(route?.params?.inviteId);
  const [input, setInput] = useState('');
  const [inviteId, setInviteId] = useState(initialId);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(!!initialId);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  const [linkShake, shakeLink] = useShake(); // not an invite, or a dead one
  const [needsAuth, setNeedsAuth] = useState(false);
  const [alreadyOnTrip, setAlreadyOnTrip] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  // Something's copied: offer Paste (checking doesn't read it, so no prompt).
  const [hasClip, setHasClip] = useState(false);

  // Joining is one task with its own back arrow: no tab bar under it (it
  // comes back on leaving). From a scanned QR or a link, the bar's tabs would
  // only lead away before the trip's been joined.
  const { claimBar, releaseBar } = useBottomBar();
  const barOwner = route?.key || 'JoinTrip';
  useFocusEffect(useCallback(() => {
    claimBar(barOwner, { away: true });
    return () => releaseBar(barOwner);
  }, [claimBar, releaseBar, barOwner]));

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
      else {
        setError(e?.message || 'This invite link isn\'t valid.');
        shakeLink();
      }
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
      shakeLink();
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
      shakeLink();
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

  // The invite's ticket: measured for the flip (a copy flips; this one hides).
  const ticketRef = useRef(null);
  const [flipping, setFlipping] = useState(false);

  const handleJoin = async () => {
    if (!inviteId || joining || !preview?.trip) return;
    const t = preview.trip;
    setJoining(true);
    setError('');
    const joined = joinTrip(inviteId);
    joined.catch(() => {}); // handled below and by the flip
    // In place of a loader: the invite's ticket is stamped and flips over
    // into your boarding pass, which flies onto the trip's page. If joining
    // fails, it closes straight away.
    const frontRect = await new Promise((resolve) => {
      if (!ticketRef.current?.measure) { resolve(null); return; }
      ticketRef.current.measure(resolve);
    });
    if (frontRect) setFlipping(true);
    const flipped = showPassFlip({
      front: frontRect ? <CreateTripTicket {...ticketProps} bare /> : null,
      frontRect,
      // The back: the trip as My Trips will show it (theirs, joined by you).
      pass: {
        id: `join-${inviteId}`,
        name: t.name,
        primaryDestination: t.primaryDestination,
        startDate: t.startDate,
        endDate: t.endDate,
        travelersCount: (t.travellerCount || 1) + 1,
        members: (t.going || []).map((g, i) => ({ userId: `going-${i}`, name: g.name, photoUrl: g.photoUrl })),
        memberCount: (t.travellerCount || 1) + 1,
      },
      isOwner: false,
      hostName: t.ownerFirstName,
      trip: { id: `join-${inviteId}`, name: t.name },
      ready: joined,
    });
    try {
      const trip = await joined;
      navigation.replace('TripDetail', { tripId: trip.id, tripName: trip.name, printLanding: true });
      await flipped;
    } catch (e) {
      await flipped;
      setFlipping(false); // the page's own ticket again
      if (e instanceof AuthRequiredError) setNeedsAuth(true);
      else if (e?.alreadyMember) setAlreadyOnTrip(true);
      else setError(e?.message || 'Could not join the trip. Please try again.');
      setJoining(false);
    }
  };

  if (needsAuth) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle={statusBar} />
        <SignInPrompt
          icon="people-outline"
          title="Sign in to join the trip"
          subtitle="You've been invited to plan a trip together. Sign in or create an account to join."
          onSignIn={() => showSignIn({
            title: 'Sign in to join the trip',
            // Signed in: back to the invite.
            onSignedIn: () => { setNeedsAuth(false); if (inviteId) loadPreview(inviteId); },
          })}
        />
      </SafeAreaView>
    );
  }

  const trip = preview?.trip;
  const role = themedRole(ROLE_INFO[(preview?.role || '').toLowerCase()] || ROLE_INFO.member, theme);
  const cover = !photoFailed ? normalizePhotoUrl(trip?.coverPhotoUrl) : null;
  const place = trip?.primaryDestination || trip?.name || '';
  const found = !!trip && !loading;
  // Scan / paste: until a trip is found (not when opened from a link).
  const showFinders = !initialId && !found;

  const stopNames = trip?.stopNames?.length ? trip.stopNames : (trip?.primaryDestination ? [trip.primaryDestination] : []);
  const routeText = routeLabel(stopNames);
  const stopCount = stopNames.length;
  const spotCount = trip?.spotCount || 0;
  const going = trip?.going || [];
  const goingCount = Math.max(trip?.travellerCount || 0, going.length);
  // "Goa, India" → place "Goa", line under it "India".
  const [placeMain, ...placeRest] = String(trip?.primaryDestination || trip?.name || '').split(',').map((x) => x.trim());
  // The invite as a ticket (also the copy that flips on Join).
  const ticketProps = {
    readOnly: true,
    badge: 'INVITE',
    name: placeMain,
    secondary: placeRest.join(', '),
    tripName: trip?.name,
    startDate: trip?.startDate,
    endDate: trip?.endDate,
    photoUrl: cover || undefined,
    who: (
      <>
        <View style={styles.ticketAvatars}>
          {going.length > 0
            ? going.slice(0, 3).map((g, i) => (
              <Avatar key={i} name={g.name} photoUrl={g.photoUrl} size={28} style={i > 0 && styles.avatarOverlap} />
            ))
            : <Ionicons name="people-outline" size={22} color={COLORS.textPrimary} />}
          {goingCount > 3 && <Text style={styles.ticketMore}>+{goingCount - 3}</Text>}
        </View>
        <Text style={styles.ticketSub}>{goingCount} going</Text>
      </>
    ),
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={statusBar} />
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
          {...onBarScroll.drag}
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

              <Reanimated.View style={[styles.inputRow, linkShake]}>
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
                    <Ionicons name="clipboard-outline" size={14} color={COLORS.accentText} />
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
              </Reanimated.View>
              {!!input.trim() && (
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={submitLink}
                  disabled={loading}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  {loading
                    ? <ActivityIndicator color={COLORS.primary} />
                    : <Text style={styles.secondaryButtonText}>Find trip</Text>}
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

          {/* Finding the trip: a ticket-shaped placeholder where it'll appear. */}
          {loading && (
            <View style={styles.finding} accessible accessibilityLabel="Finding the trip">
              <Skeleton width="100%" height={196} radius={24} />
              <Skeleton width="62%" height={14} style={styles.findingGap} />
              <Skeleton width="40%" height={12} style={styles.findingGapSm} />
            </View>
          )}

          {found && (
            <View>
              <View style={flipping && styles.hidden}>
                <CreateTripTicket ref={ticketRef} {...ticketProps} />
              </View>

              <View style={styles.cardBody}>
                {/* Who invited you, and the route (the ticket has when and who). */}
                <Text style={styles.inviteLine} numberOfLines={2}>
                  {trip.ownerFirstName ? `${trip.ownerFirstName} invited you` : 'You\'re invited'}
                  {routeText && stopCount > 1 ? ` · ${routeText}` : ''}
                  <Text style={styles.factMuted}>
                    {`  ·  ${stopCount || 1} ${stopCount === 1 ? 'stop' : 'stops'}${spotCount ? `, ${spotCount} ${spotCount === 1 ? 'spot' : 'spots'}` : ''}`}
                  </Text>
                </Text>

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
      {/* Finding the trip: the animated logo over the page. Joining has the flip. */}
    </SafeAreaView>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  finding: {
    marginTop: SIZES.spacing_lg,
  },
  findingGap: {
    marginTop: SIZES.spacing_lg,
  },
  findingGapSm: {
    marginTop: SIZES.spacing_sm,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.surface,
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
    backgroundColor: COLORS.primaryFill,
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
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  factMuted: {
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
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
    backgroundColor: isDark ? '#3A1E1C' : '#FBEEEC',
  },
  errorText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: '#AE3325',
    includeFontPadding: false,
  },
  cardBody: {
    paddingTop: SIZES.spacing_xs,
  },
  hidden: {
    opacity: 0,
  },
  // Who's going, on the ticket: overlapping faces and "+2".
  ticketAvatars: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 30,
  },
  ticketMore: {
    marginLeft: 6,
    fontSize: SIZES.sm,
    fontFamily: 'DMMono_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  ticketSub: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'DMMono_400Regular',
    color: 'rgba(20,23,26,0.6)',
    includeFontPadding: false,
  },
  inviteLine: {
    marginBottom: SIZES.spacing_md,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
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
}));
