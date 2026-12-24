import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Pressable,
  Dimensions,
  Share,
} from 'react-native';
import SheetModal from './SheetModal';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { COLORS as LIGHT } from '../constants';
import {
  getStoredUser,
  getShareLinks,
  peekShareLinks,
  resetShareLink,
  getPendingInvitations,
  revokeInvitation,
  changeMemberRole,
  removeMember,
  getMyAgency,
  peekMyAgency,
} from '../services';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import { showAlert, AppDialogHost } from './AppDialog';
import PublicLinkCard from './PublicLinkCard';
import { AgencyLogo } from './AccountSwitch';
import { cloudinarySized, IMAGE_WIDTH } from '../utils/cloudinary';
import QRCode from 'react-native-qrcode-svg';

const MAX_SHEET_HEIGHT = Dimensions.get('window').height * 0.9;

/** Role names as shown to people ("member" is called Editor, like the website). */
export const ROLE_INFO = {
  owner: { label: 'Owner', icon: 'star', hint: 'Created the trip', colorKey: 'accentText', color: LIGHT.accentText, bg: '#FDEFEA', bgDark: '#3A2119' },
  member: { label: 'Editor', icon: 'create-outline', hint: 'Can add and edit plans', colorKey: 'primary', color: LIGHT.primary, bg: '#ECF1F5', bgDark: '#1F2B36' },
  viewer: { label: 'Viewer', icon: 'eye-outline', hint: 'Can only view the trip', colorKey: 'textSecondary', color: LIGHT.textSecondary, bg: '#EEF1F3', bgDark: '#1F2B36' },
};
/** A role's colours in the current theme (ROLE_INFO itself holds the light ones). */
export const themedRole = (info, { colors, isDark }) => ({ ...info, color: colors[info.colorKey], bg: isDark ? info.bgDark : info.bg });
const roleInfo = (role) => ROLE_INFO[(role || '').toLowerCase()] || ROLE_INFO.member;
// An agency trip: the agency is the owner, and viewers are its customers.
const AGENCY_ROLE_INFO = {
  owner: { ...ROLE_INFO.owner, label: 'Agency' },
  viewer: { ...ROLE_INFO.viewer, label: 'Customer' },
};

/** "in 2 days", "in 5 hours", "in 20 min" until an ISO time. */
function timeLeft(iso) {
  const ms = new Date(iso).getTime() - Date.now();
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `in ${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return `in ${Math.round(hours / 24)} days`;
}

/** Share an invite link through the phone's share sheet. */
export async function shareInvite(tripName, invite) {
  const role = roleInfo(invite.role).label.toLowerCase();
  const article = /^[aeiou]/.test(role) ? 'an' : 'a';
  const message = `Join my trip "${tripName}" on Wayraa as ${article} ${role}: ${invite.link}`;
  // iOS shows `url` as a link preview; Android only uses `message`.
  await Share.share({ message, url: invite.link }, { subject: `Join "${tripName}" on Wayraa` });
}

/**
 * Who's on the trip, and inviting more people.
 *
 * - Everyone sees the travellers and their roles.
 * - Owners and editors can invite: pick Editor or Viewer, then share that
 *   role's link through the phone's share sheet. It's one link per role for
 *   the whole group: anyone with it can join, until the owner resets it
 *   (owner only). Older single-use links that haven't
 *   been used yet are listed under "Pending invites" to share again or revoke.
 * - Owners can change a person's role or remove them.
 *
 * @param {boolean} visible
 * @param {object} trip       full trip (members, myRole, travelersCount)
 * @param {() => void} onClose
 * @param {() => void} onChanged  called after members change (reload the trip)
 */
export default function TravellersSheet({ visible, trip, onClose, onChanged, onLeave, onRegisterAgency }) {
  const styles = useStyles();
  const theme = useTheme();
  const { colors: COLORS } = theme;
  const insets = useSafeAreaInsets();
  const myRole = (trip?.myRole || '').toLowerCase();
  const isOwner = myRole === 'owner';
  const canInvite = myRole === 'owner' || myRole === 'member';
  // An agency trip: customers get the web page link (first); the invite
  // below is for colleagues who edit the trip.
  const isAgencyTrip = !!trip?.isAgencyTrip;
  // A personal account's owner: a nudge to register as an agency (for
  // people sending this plan to customers). Only once we know they aren't one.
  const [personal, setPersonal] = useState(() => peekMyAgency() === null);
  const canRegister = !!onRegisterAgency;
  useEffect(() => {
    if (!visible || !isOwner || isAgencyTrip || !canRegister) return undefined;
    let cancelled = false;
    getMyAgency().then((a) => { if (!cancelled) setPersonal(a === null); }).catch(() => {});
    return () => { cancelled = true; };
  }, [visible, isOwner, isAgencyTrip, canRegister]);

  const [myUserId, setMyUserId] = useState(null);
  const [inviteRole, setInviteRole] = useState('member');
  const [creating, setCreating] = useState(false);
  // { member: { id, link }, viewer: { id, link } }; saved from last time, so it's there at once.
  const [links, setLinks] = useState(() => (trip?.id ? peekShareLinks(trip.id) || null : null));
  // Invite by sharing the link, or by showing its QR code right here.
  const [inviteMode, setInviteMode] = useState('link'); // link | qr
  // Both tabs take the height of the taller one, so switching doesn't resize the sheet.
  const [modeHeight, setModeHeight] = useState(0);
  const measureMode = (e) => {
    const h = Math.ceil(e.nativeEvent.layout.height);
    setModeHeight((prev) => (h > prev ? h : prev));
  };
  const [linksBusy, setLinksBusy] = useState(false);
  const [linksLoading, setLinksLoading] = useState(false);
  const [pending, setPending] = useState([]);
  const [busyId, setBusyId] = useState(null); // member / invite being changed
  const [error, setError] = useState('');

  const loadPending = useCallback(async () => {
    if (!trip?.id || !canInvite) return;
    try {
      setPending(await getPendingInvitations(trip.id));
    } catch {
      // Not critical: the invite button still works.
    }
  }, [trip?.id, canInvite]);

  const loadLinks = useCallback(async () => {
    if (!trip?.id || !canInvite) return null;
    setLinksLoading(true);
    try {
      const next = await getShareLinks(trip.id);
      setLinks(next);
      return next;
    } finally {
      setLinksLoading(false);
    }
  }, [trip?.id, canInvite]);

  useEffect(() => {
    if (!visible) return;
    setError('');
    if (trip?.id) { const saved = peekShareLinks(trip.id); if (saved) setLinks(saved); }
    getStoredUser().then((u) => setMyUserId(u?.id || null)).catch(() => {});
    loadPending();
    loadLinks().catch(() => {}); // fetched again when sharing if this fails
  }, [visible, loadPending, loadLinks]);

  // Owner first, then editors, then viewers; alphabetical within each.
  const order = { owner: 0, member: 1, viewer: 2 };
  const members = [...(trip?.members || [])].sort(
    (a, b) => (order[(a.role || '').toLowerCase()] ?? 1) - (order[(b.role || '').toLowerCase()] ?? 1)
      || (a.name || '').localeCompare(b.name || '')
  );
  const notJoined = Math.max(0, (trip?.travelersCount || 0) - members.length);

  // Share the chosen role's link.
  const handleInvite = async (role = inviteRole) => {
    if (creating || !trip) return;
    setCreating(true);
    setError('');
    try {
      const current = links?.[role] ? links : await loadLinks();
      const link = current?.[role];
      if (!link) throw new Error('Could not load the invite link. Please try again.');
      await shareInvite(trip.name, { role, link: link.link });
    } catch (e) {
      setError(e?.message || 'Could not share the invite. Please try again.');
    } finally {
      setCreating(false);
    }
  };

  const runLinkChange = async (action) => {
    setLinksBusy(true);
    setError('');
    try {
      setLinks(await action());
    } catch (e) {
      showAlert('Something went wrong', e?.message || 'Please try again.');
    } finally {
      setLinksBusy(false);
    }
  };

  const handleResetLink = () => {
    const label = roleInfo(inviteRole).label.toLowerCase();
    showAlert(`Reset the ${label} link?`, 'The current link stops working. Anyone who already joined stays on the trip.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset link', onPress: () => runLinkChange(() => resetShareLink(trip.id, inviteRole)) },
    ]);
  };

  const roleLabel = roleInfo(inviteRole).label.toLowerCase();

  const handleRevoke = (invite) => {
    showAlert('Revoke this invite?', 'The link will stop working.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: async () => {
          setBusyId(invite.id);
          try {
            await revokeInvitation(trip.id, invite.id);
            setPending((prev) => prev.filter((i) => i.id !== invite.id));
          } catch (e) {
            showAlert('Could not revoke', e?.message || 'Please try again.');
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const runMemberChange = async (member, action) => {
    setBusyId(member.userId);
    try {
      await action();
      onChanged?.();
    } catch (e) {
      showAlert('Something went wrong', e?.message || 'Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const openMemberMenu = (member) => {
    const role = (member.role || '').toLowerCase();
    const other = role === 'viewer' ? 'member' : 'viewer';
    const name = member.name || 'This person';
    showAlert(name, `${roleInfo(role).label} · ${roleInfo(role).hint}`, [
      {
        text: `Make ${roleInfo(other).label.toLowerCase()}`,
        onPress: () => runMemberChange(member, () => changeMemberRole(trip.id, member.userId, other)),
      },
      {
        text: 'Remove from trip',
        style: 'destructive',
        onPress: () => showAlert(`Remove ${name}?`, 'They will lose access to this trip.', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () => runMemberChange(member, () => removeMember(trip.id, member.userId)),
          },
        ]),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { maxHeight: MAX_SHEET_HEIGHT, paddingBottom: insets.bottom + SIZES.spacing_base }]}>
        <View style={styles.grabber} />
        <View style={styles.header}>
          <Text style={styles.title}>Travellers</Text>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={onClose}
            accessibilityLabel="Close"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="close" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>

        <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
          {/* Agency trip: the customers' link first. */}
          {canInvite && isAgencyTrip && !!trip?.id && <PublicLinkCard trip={trip} isOwner={isOwner} forCustomers />}

          {/* Agency trip: a colleague who helps plan it, in one row (the
              customers' card above is the main thing here). */}
          {canInvite && isAgencyTrip && (
            <>
              <TouchableOpacity
                style={styles.colleagueRow}
                onPress={() => handleInvite('member')}
                disabled={creating}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Add a colleague. Shares a link that lets them edit this trip"
              >
                <View style={styles.colleagueIcon}>
                  <Ionicons name="person-add-outline" size={16} color={COLORS.textPrimary} />
                </View>
                <View style={styles.colleagueText}>
                  <Text style={styles.colleagueTitle}>Add a colleague</Text>
                  <Text style={styles.colleagueSub} numberOfLines={1}>They can edit this trip with you</Text>
                </View>
                {creating
                  ? <ActivityIndicator size="small" color={COLORS.accent} />
                  : <Ionicons name="share-outline" size={18} color={COLORS.textSecondary} />}
              </TouchableOpacity>
              {!!error && <Text style={styles.error}>{error}</Text>}
            </>
          )}

          {/* Invite */}
          {canInvite && !isAgencyTrip && (
            <View style={styles.inviteCard}>
              <Text style={styles.inviteTitle}>Invite friends</Text>
              {/* Two ways in: send a link, or a friend next to you scans the code. */}
              <View style={styles.modeRow} accessibilityRole="tablist">
                {[['link', 'Invite with link', 'link-outline'], ['qr', 'Invite with QR', 'qr-code-outline']].map(([key, label, icon]) => {
                  const on = inviteMode === key;
                  return (
                    <TouchableOpacity
                      key={key}
                      style={[styles.modeTab, on && styles.modeTabOn]}
                      onPress={() => {
                        setInviteMode(key);
                        setError('');
                        if (key === 'qr' && !links?.[inviteRole]) loadLinks().catch(() => {});
                      }}
                      activeOpacity={0.85}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                    >
                      <Ionicons name={icon} size={16} color={on ? COLORS.textPrimary : COLORS.textSecondary} />
                      <Text style={[styles.modeText, on && styles.modeTextOn]} numberOfLines={1}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={styles.inviteHint}>
                {inviteMode === 'qr'
                  ? 'Choose what they can do, then let them scan the code.'
                  : 'Choose what they can do, then share the link.'}
              </Text>

              <View style={styles.roleRow} accessibilityRole="radiogroup">
                {['member', 'viewer'].map((role) => {
                  const info = roleInfo(role);
                  const on = inviteRole === role;
                  return (
                    <TouchableOpacity
                      key={role}
                      style={[styles.roleOption, on && styles.roleOptionOn]}
                      onPress={() => setInviteRole(role)}
                      activeOpacity={0.85}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={`${info.label}, ${info.hint}`}
                    >
                      <View style={styles.roleOptionTop}>
                        <Ionicons name={info.icon} size={16} color={on ? COLORS.accentDeep : COLORS.textSecondary} />
                        <Text style={[styles.roleOptionLabel, on && styles.roleOptionLabelOn]}>{info.label}</Text>
                        <Ionicons
                          name={on ? 'radio-button-on' : 'radio-button-off'}
                          size={16}
                          color={on ? COLORS.accent : COLORS.textMuted}
                          style={styles.roleRadio}
                        />
                      </View>
                      <Text style={styles.roleOptionHint}>{info.hint}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Both are laid out (the other one invisible), so the card is the
                  taller one's height from the start and switching never resizes it. */}
              <View style={[styles.modeBody, { minHeight: modeHeight }]}>
              <View
                style={inviteMode === 'qr' ? null : styles.modeHidden}
                pointerEvents={inviteMode === 'qr' ? 'auto' : 'none'}
                importantForAccessibility={inviteMode === 'qr' ? 'auto' : 'no-hide-descendants'}
                accessibilityElementsHidden={inviteMode !== 'qr'}
                onLayout={measureMode}
              >
                <View style={styles.qrBlock}>
                  <View
                    style={styles.qrFrame}
                    accessible
                    accessibilityLabel={`QR code to join ${trip?.name || 'the trip'} as ${roleInfo(inviteRole).label}`}
                  >
                    {links?.[inviteRole]?.link ? (
                      <QRCode value={links[inviteRole].link} size={132} color={COLORS.textPrimary} backgroundColor={COLORS.white} ecl="M" />
                    ) : linksBusy || linksLoading ? (
                      <ActivityIndicator color={COLORS.accent} />
                    ) : (
                      <Text style={styles.qrMissing}>Invite code not available. Check your connection.</Text>
                    )}
                  </View>
                  <View style={styles.qrSide}>
                    <Text style={styles.qrSideTitle}>Scan to join</Text>
                    <Text style={styles.qrSideText}>
                      {`Point a phone camera at the code. They'll join as ${/^[aeiou]/.test(roleLabel) ? 'an' : 'a'} ${roleLabel}.`}
                    </Text>
                  </View>
                </View>
              </View>
              <View
                style={inviteMode === 'link' ? null : styles.modeHidden}
                pointerEvents={inviteMode === 'link' ? 'auto' : 'none'}
                importantForAccessibility={inviteMode === 'link' ? 'auto' : 'no-hide-descendants'}
                accessibilityElementsHidden={inviteMode !== 'link'}
                onLayout={measureMode}
              >
              {/* The link itself (press and hold to copy). */}
              <View style={styles.linkPreview}>
                <Ionicons name="link-outline" size={16} color={COLORS.textSecondary} />
                <Text style={styles.linkPreviewText} numberOfLines={1} selectable>
                  {links?.[inviteRole]?.link
                    ? links[inviteRole].link.replace(/^https?:\/\//, '')
                    : 'Getting the link…'}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.shareButton, creating && styles.shareButtonBusy]}
                onPress={() => handleInvite()}
                disabled={creating}
                activeOpacity={0.9}
                accessibilityRole="button"
                accessibilityLabel={`Share an invite link as ${roleInfo(inviteRole).label}`}
              >
                {creating ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <>
                    <Ionicons name="share-outline" size={18} color={COLORS.white} />
                    <Text style={styles.shareButtonText}>Share invite link</Text>
                  </>
                )}
              </TouchableOpacity>
              <Text style={styles.inviteFoot}>
                {`One link for the whole group: anyone with it joins as ${/^[aeiou]/.test(roleLabel) ? 'an' : 'a'} ${roleLabel}.`}
              </Text>
              {isOwner && links?.[inviteRole] && (
                <View style={styles.linkActions}>
                  {linksBusy ? (
                    <ActivityIndicator size="small" color={COLORS.accent} />
                  ) : (
                    <TouchableOpacity onPress={handleResetLink} accessibilityRole="button" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Text style={styles.linkAction}>Reset {roleLabel} link</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              </View>
              </View>
              {!!error && <Text style={styles.error}>{error}</Text>}
            </View>
          )}

          {/* The plan as a web page, for people who aren't joining (no sign-in). */}
          {canInvite && !isAgencyTrip && !!trip?.id && <PublicLinkCard trip={trip} isOwner={isOwner} />}
          {isOwner && !isAgencyTrip && personal && !!onRegisterAgency && (
            <TouchableOpacity
              style={styles.agencyNudge}
              onPress={onRegisterAgency}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Sending this to customers? Register as an agency"
            >
              <Ionicons name="briefcase-outline" size={16} color={COLORS.accentText} />
              <Text style={styles.agencyNudgeText}>
                Sending this to customers? <Text style={styles.agencyNudgeLink}>Register as an agency</Text>
              </Text>
              <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}

          {/* Members */}
          <Text style={styles.sectionLabel}>
            On this trip · {members.length}
          </Text>
          {members.map((m) => {
            const role = (m.role || '').toLowerCase();
            const info = themedRole((isAgencyTrip && AGENCY_ROLE_INFO[role]) || roleInfo(role), theme);
            const isMe = myUserId && m.userId === myUserId;
            const manageable = isOwner && role !== 'owner' && !isMe;
            // An agency trip's owner is shown as the agency: its logo and
            // name. Colleagues also see who runs it.
            const asAgency = isAgencyTrip && role === 'owner' && trip?.agency?.name;
            return (
              <View key={m.userId} style={styles.memberRow}>
                {asAgency ? (
                  <AgencyLogo name={trip.agency.name} logoUrl={trip.agency.logoUrl} size={40} />
                ) : (
                  <View style={[styles.avatar, { backgroundColor: avatarColorFor(m.name) }]}>
                    {m.photoUrl
                      ? <Image source={{ uri: cloudinarySized(m.photoUrl, IMAGE_WIDTH.AVATAR) }} style={[StyleSheet.absoluteFill, { borderRadius: 999 }]} contentFit="cover" />
                      : <Text style={styles.avatarText}>{initialsFor(m.name)}</Text>}
                  </View>
                )}
                <View style={styles.memberText}>
                  <Text style={styles.memberName} numberOfLines={1}>
                    {asAgency ? trip.agency.name : (m.name || 'Traveller')}{isMe ? ' (you)' : ''}
                  </Text>
                  {asAgency
                    ? (canInvite && !!m.name && <Text style={styles.memberEmail} numberOfLines={1}>Run by {m.name}</Text>)
                    : (!!m.email && <Text style={styles.memberEmail} numberOfLines={1}>{m.email}</Text>)}
                </View>
                <View style={[styles.roleBadge, { backgroundColor: info.bg }]}>
                  <Text style={[styles.roleBadgeText, { color: info.color }]}>{info.label}</Text>
                </View>
                {busyId === m.userId ? (
                  <ActivityIndicator size="small" color={COLORS.accent} style={styles.memberMore} />
                ) : manageable ? (
                  <TouchableOpacity
                    style={styles.memberMore}
                    onPress={() => openMemberMenu(m)}
                    accessibilityRole="button"
                    accessibilityLabel={`Options for ${m.name || 'this traveller'}`}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="ellipsis-horizontal" size={18} color={COLORS.textSecondary} />
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })}
          {notJoined > 0 && (
            <Text style={styles.notJoined}>
              {notJoined} more {notJoined === 1 ? 'traveller hasn\'t' : 'travellers haven\'t'} joined the trip yet.
            </Text>
          )}

          {/* Pending invites */}
          {canInvite && pending.length > 0 && (
            <>
              <Text style={styles.sectionLabel}>Pending invites · {pending.length}</Text>
              {pending.map((invite) => {
                const info = roleInfo(invite.role);
                return (
                  <View key={invite.id} style={styles.inviteRow}>
                    <View style={styles.inviteIcon}>
                      <Ionicons name="link" size={16} color={COLORS.primaryLight} />
                    </View>
                    <View style={styles.memberText}>
                      <Text style={styles.memberName}>{info.label} invite</Text>
                      <Text style={styles.memberEmail}>Expires {timeLeft(invite.expiresAt)}</Text>
                    </View>
                    {busyId === invite.id ? (
                      <ActivityIndicator size="small" color={COLORS.accent} />
                    ) : (
                      <>
                        <TouchableOpacity
                          style={styles.inviteAction}
                          onPress={() => shareInvite(trip.name, invite).catch(() => {})}
                          accessibilityRole="button"
                          accessibilityLabel={`Share ${info.label} invite again`}
                          hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                        >
                          <Ionicons name="share-outline" size={17} color={COLORS.primary} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.inviteAction}
                          onPress={() => handleRevoke(invite)}
                          accessibilityRole="button"
                          accessibilityLabel={`Revoke ${info.label} invite`}
                          hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                        >
                          <Ionicons name="close" size={18} color={COLORS.error} />
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                );
              })}
            </>
          )}

          {/* Someone who joined can leave (the owner deletes the trip instead). */}
          {!isOwner && !!myRole && onLeave && (
            <TouchableOpacity
              style={styles.leaveButton}
              onPress={onLeave}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <Ionicons name="exit-outline" size={18} color="#D33F2F" />
              <Text style={styles.leaveText}>Leave trip</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </View>
      {/* Alerts from this sheet open inside its modal (see AppDialog). */}
      <AppDialogHost />
    </SheetModal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SIZES.spacing_md,
  },
  title: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: {
    flexGrow: 0,
    flexShrink: 1,
  },

  // Agency trip: "Add a colleague" in one row.
  colleagueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    marginBottom: SIZES.spacing_base,
    borderRadius: SIZES.radius_lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  colleagueIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? COLORS.field : COLORS.backgroundWarm,
  },
  colleagueText: { flex: 1, minWidth: 0 },
  colleagueTitle: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.textPrimary, includeFontPadding: false },
  colleagueSub: { marginTop: 2, fontSize: SIZES.xs, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  inviteCard: {
    padding: SIZES.spacing_base,
    borderRadius: SIZES.radius_lg,
    backgroundColor: isDark ? '#3A2119' : '#FEF9F7',
    borderWidth: 1,
    borderColor: isDark ? '#4A2A1F' : '#FADED6',
    marginBottom: SIZES.spacing_lg,
  },
  inviteTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  inviteHint: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginBottom: SIZES.spacing_md,
    includeFontPadding: false,
  },
  roleRow: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
  },
  roleOption: {
    flex: 1,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  roleOptionOn: {
    borderColor: COLORS.accent,
  },
  roleOptionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  roleOptionLabel: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  roleOptionLabelOn: {
    color: COLORS.accentText,
  },
  roleRadio: {
    marginLeft: 'auto',
  },
  roleOptionHint: {
    marginTop: 2,
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  // "Invite with link" / "Invite with QR".
  modeRow: {
    flexDirection: 'row',
    marginTop: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_sm,
    padding: 3,
    borderRadius: SIZES.radius_full,
    backgroundColor: isDark ? '#3A2119' : '#F6E9E4',
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 36,
    borderRadius: SIZES.radius_full,
  },
  modeTabOn: {
    backgroundColor: COLORS.surface,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  modeText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  modeTextOn: {
    color: COLORS.textPrimary,
  },
  // Link or QR content; the shorter one sits centred in the shared height.
  modeBody: {
    justifyContent: 'center',
  },
  modeHidden: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    opacity: 0,
  },
  // Code on the left, what to do on the right.
  qrBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_base,
    marginTop: SIZES.spacing_md,
  },
  qrSide: {
    flex: 1,
  },
  qrSideTitle: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  qrSideText: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  linkPreview: {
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
  linkPreviewText: {
    flex: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  qrFrame: {
    width: 152,
    height: 152,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrMissing: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    textAlign: 'center',
    paddingHorizontal: SIZES.spacing_sm,
    includeFontPadding: false,
  },
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    height: 48,
    marginTop: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accent,
  },
  shareButtonBusy: {
    opacity: 0.8,
  },
  shareButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  linkActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_sm,
  },
  linkAction: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  inviteFoot: {
    marginTop: SIZES.spacing_sm,
    textAlign: 'center',
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  leaveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    height: 48,
    marginTop: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    borderWidth: 1.5,
    borderColor: isDark ? '#4A2A1F' : '#F3C9C2',
  },
  leaveText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: isDark ? COLORS.error : '#D33F2F',
    includeFontPadding: false,
  },
  error: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: isDark ? COLORS.error : '#D33F2F',
    textAlign: 'center',
    includeFontPadding: false,
  },

  sectionLabel: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: SIZES.spacing_md,
    marginBottom: SIZES.spacing_xs,
    includeFontPadding: false,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  memberText: {
    flex: 1,
    minWidth: 0,
  },
  memberName: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  memberEmail: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  roleBadge: {
    paddingHorizontal: SIZES.spacing_sm,
    paddingVertical: 3,
    borderRadius: SIZES.radius_full,
  },
  roleBadgeText: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  memberMore: {
    width: 28,
    alignItems: 'center',
  },
  notJoined: {
    marginTop: SIZES.spacing_xs,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
  },
  inviteIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#1F2B36' : '#ECF1F5',
  },
  inviteAction: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.cardBackground,
  },
  agencyNudge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.surface,
  },
  agencyNudgeText: {
    flex: 1,
    fontSize: SIZES.sm,
    lineHeight: 19,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  agencyNudgeLink: { fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText },
}));
