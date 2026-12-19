import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  TextInput,
  Linking,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import SheetModal from './SheetModal';
import WhyDisabled from './WhyDisabled';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import { showAlert } from './AppDialog';
import {
  ANNOUNCEMENT_MAX_LENGTH,
  getAnnouncements,
  peekAnnouncements,
  rememberAnnouncements,
  postAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
} from '../services/announcementsService';
import { cloudinarySized, IMAGE_WIDTH } from '../utils/cloudinary';
import { timeAgo } from '../utils/timeAgo';
import { ArrivalGlow, useLiveArrivals, SaveLabel, useSaveConfirm } from './Motion';
import { useOnReconnect } from '../hooks/useNetwork';

/**
 * Announcements on the trip's Overview: notes from the owner to everyone
 * ("Flight PNR AB123, meet at Gate 4, 6am").
 *
 *  - The newest is a pinned note: warm paper with an orange edge, the message
 *    first and big, who and when underneath. Links open, phone numbers call,
 *    times stand out, and codes (a PNR, a booking number) get a Copy chip.
 *  - Older ones: a one-line timeline under "Earlier"; tap one to read it.
 *  - The owner posts (everyone else gets a notification), edits and deletes;
 *    nothing posted yet: quick starts (flight, meeting point, what to bring).
 *
 * Hidden for non-owners until there's something to read.
 *
 * @param {string} tripId
 * @param {boolean} isOwner
 * @param {number} liveKey  bumps when someone changes the trip (live updates): reload
 * @param {boolean} [flash]  glows once (opened from a notification)
 * @param {boolean} [highlight]  the last days before the trip: the card stands
 *   out, and an announcement from the last two days is marked New
 */
const NEW_FOR_MS = 48 * 60 * 60 * 1000;
const EARLIER_SHOWN = 3;

// Starters for an empty board: the composer opens with the text to fill in.
const QUICK_STARTS = [
  { key: 'flight', icon: 'airplane', label: 'Flight details', text: 'Flight: … leaves at … from …. PNR: …' },
  { key: 'meet', icon: 'location', label: 'Meeting point', text: 'Meet at … by …' },
  { key: 'bring', icon: 'bag-handle', label: 'What to bring', text: 'Please bring: …' },
];

const parseTime = (iso) => Date.parse(String(iso || '').replace(/(\.\d{3})\d+/, '$1'));

/** "Mon" this week, else "3 Dec". */
function shortWhen(iso) {
  const t = parseTime(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const days = (Date.now() - t) / 86400000;
  if (days < 1) return timeAgo(iso);
  if (days < 6) return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}`;
}

// ── Smart text: links, phone numbers, times, codes ───────────────────────────
const TOKEN = new RegExp([
  '(https?:\\/\\/[^\\s]+|www\\.[^\\s]+)', // 1 link
  '(\\+?\\d[\\d\\s-]{8,}\\d)', // 2 phone (10+ digits, spaces / dashes allowed)
  '(\\b\\d{1,2}(?::\\d{2})?\\s?(?:am|pm|AM|PM)\\b|\\b\\d{1,2}:\\d{2}\\b)', // 3 time
].join('|'), 'g');
// A code worth copying: 5–10 letters and digits, with both, or all capitals
// after PNR / booking / ref / code ("AB12CD", "6E-512", "PNR XKQ7TZ").
const CODE = /\b(?=[A-Z0-9-]{5,12}\b)(?=[A-Z0-9-]*[A-Z])(?=[A-Z0-9-]*\d)[A-Z0-9]+(?:-[A-Z0-9]+)*\b/g;
const LABELLED_CODE = /\b(?:PNR|booking|ref(?:erence)?|code|confirmation)\s*(?:no\.?|number|#)?\s*[:#-]?\s*([A-Z0-9]{4,12})\b/gi;

function codesIn(text) {
  const out = [];
  const add = (c) => { if (c && !out.includes(c)) out.push(c); };
  for (const m of text.matchAll(LABELLED_CODE)) add(m[1].toUpperCase());
  for (const m of text.matchAll(CODE)) add(m[0]);
  return out.slice(0, 3);
}

function SmartText({ text, style, numberOfLines }) {
  const styles = useStyles();
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const [whole, link, phone, time] = m;
    if (link) {
      const url = link.replace(/[).,;!?]+$/, '');
      const rest = link.slice(url.length);
      parts.push(
        <Text key={m.index} style={styles.link} onPress={() => Linking.openURL(/^https?:/i.test(url) ? url : `https://${url}`).catch(() => {})}>
          {url}
        </Text>
      );
      if (rest) parts.push(rest);
    } else if (phone) {
      parts.push(
        <Text key={m.index} style={styles.link} onPress={() => Linking.openURL(`tel:${phone.replace(/[\s-]/g, '')}`).catch(() => {})}>
          {phone}
        </Text>
      );
    } else if (time) {
      parts.push(<Text key={m.index} style={styles.time}>{whole}</Text>);
    }
    last = m.index + whole.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <Text style={style} selectable={!numberOfLines} numberOfLines={numberOfLines}>{parts}</Text>;
}

/** "Copy AB12CD" → "Copied" for a moment. */
function CopyChip({ code }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <TouchableOpacity
      style={[styles.copyChip, copied && styles.copyChipDone]}
      onPress={() => {
        Clipboard.setStringAsync(code).catch(() => {});
        Haptics.selectionAsync().catch(() => {});
        setCopied(true);
      }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={copied ? `${code} copied` : `Copy ${code}`}
    >
      <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={13} color={copied ? COLORS.success : COLORS.accentDeep} />
      <Text style={[styles.copyText, copied && styles.copyTextDone]}>{copied ? 'Copied' : code}</Text>
    </TouchableOpacity>
  );
}

function Byline({ item, isNew, onMenu }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const name = item.author?.name || 'Former traveller';
  return (
    <View style={styles.byline}>
      <View style={[styles.avatar, { backgroundColor: avatarColorFor(name) }]}>
        {item.author?.photoUrl
          ? <Image source={{ uri: cloudinarySized(item.author.photoUrl, IMAGE_WIDTH.AVATAR) }} style={[StyleSheet.absoluteFill, styles.avatarImage]} contentFit="cover" />
          : <Text style={styles.avatarText}>{initialsFor(name)}</Text>}
      </View>
      <Text style={styles.author} numberOfLines={1}>{name.split(' ')[0]}</Text>
      <Text style={styles.when}>· {timeAgo(item.createdAt)}{item.editedAt ? ' · edited' : ''}</Text>
      {isNew && (
        <View style={styles.newBadge}>
          <Text style={styles.newBadgeText}>NEW</Text>
        </View>
      )}
      {onMenu && (
        <TouchableOpacity
          style={styles.menu}
          onPress={onMenu}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Edit or delete announcement"
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={COLORS.textMuted} />
        </TouchableOpacity>
      )}
    </View>
  );
}

/** One announcement in full: the pinned note. */
function Note({ item, isNew, arrived, onMenu }) {
  const styles = useStyles();
  const codes = codesIn(item.text);
  const copyAll = () => {
    Clipboard.setStringAsync(item.text).catch(() => {});
    Haptics.selectionAsync().catch(() => {});
  };
  return (
    <Pressable style={styles.note} onLongPress={copyAll} delayLongPress={350} accessibilityHint="Long press to copy">
      <ArrivalGlow active={arrived} radius={14} />
      <SmartText text={item.text} style={styles.noteText} />
      {codes.length > 0 && (
        <View style={styles.codes}>
          {codes.map((c) => <CopyChip key={c} code={c} />)}
        </View>
      )}
      <Byline item={item} isNew={isNew} onMenu={onMenu} />
    </Pressable>
  );
}

export default function AnnouncementsCard({ tripId, isOwner, liveKey, highlight = false, flash = false }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  // As last loaded, at once; the fresh copy loads behind it.
  const [items, setItems] = useState(() => peekAnnouncements(tripId) || []);
  const [loaded, setLoaded] = useState(() => !!peekAnnouncements(tripId));
  useEffect(() => {
    if (loaded) rememberAnnouncements(tripId, items);
  }, [loaded, items, tripId]);
  // Earlier: which one is open in full, and whether all of them are listed.
  const [openId, setOpenId] = useState(null);
  const [allEarlier, setAllEarlier] = useState(false);
  // An announcement that just came in (live): it glows once.
  const freshIds = useLiveArrivals(items, liveKey);
  const [composer, setComposer] = useState(null); // null | { id?, text }

  const load = useCallback(() => {
    if (!tripId) return;
    getAnnouncements(tripId)
      .then((list) => { setItems(list); setLoaded(true); })
      .catch(() => setLoaded(true));
  }, [tripId]);
  // Back online: reload what may have failed.
  useOnReconnect(load);

  useEffect(() => { load(); }, [load, liveKey]);

  const openMenu = (item) => {
    showAlert('Announcement', null, [
      { text: 'Edit', onPress: () => setComposer({ id: item.id, text: item.text }) },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => showAlert('Delete this announcement?', 'It goes for everyone on the trip.', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              const before = items;
              setItems((prev) => prev.filter((a) => a.id !== item.id));
              try {
                await deleteAnnouncement(tripId, item.id);
              } catch (e) {
                setItems(before);
                showAlert('Couldn\'t delete it', e?.message || 'Please try again.');
              }
            },
          },
        ]),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const onSaved = (saved, isNew) => {
    setItems((prev) => (isNew
      ? [saved, ...prev]
      : prev.map((a) => (a.id === saved.id ? saved : a))));
    setComposer(null);
  };

  if (!loaded || (!isOwner && items.length === 0)) {
    return <Composer tripId={tripId} draft={composer} onClose={() => setComposer(null)} onSaved={onSaved} />;
  }

  const [latest, ...earlier] = items;
  const earlierShown = allEarlier ? earlier : earlier.slice(0, EARLIER_SHOWN);
  const latestIsNew = !!latest && highlight && Date.now() - parseTime(latest.createdAt) < NEW_FOR_MS;

  return (
    <View style={[styles.card, highlight && styles.cardHighlight]}>
      {/* A notification opened it: a short glow. */}
      <ArrivalGlow active={flash} radius={SIZES.radius_xl} />
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <View style={styles.titleIcon}>
            <Ionicons name="megaphone" size={15} color={COLORS.accent} />
          </View>
          <Text style={styles.title}>Announcements</Text>
        </View>
        {isOwner && items.length > 0 && (
          <TouchableOpacity
            style={styles.postButton}
            onPress={() => setComposer({ text: '' })}
            activeOpacity={0.7}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Post an announcement"
          >
            <Ionicons name="add" size={18} color={COLORS.accentText} />
            <Text style={styles.postButtonText}>Post</Text>
          </TouchableOpacity>
        )}
      </View>

      {items.length === 0 ? (
        // Owner, nothing posted yet: one line and quick starts.
        <View>
          <Text style={styles.emptyText}>
            {highlight ? 'The trip is close. Tell everyone what they need to know.' : 'Tell everyone on the trip. They get a notification.'}
          </Text>
          <View style={styles.starts}>
            {QUICK_STARTS.map((q) => (
              <TouchableOpacity
                key={q.key}
                style={styles.start}
                onPress={() => setComposer({ text: q.text })}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`Post ${q.label.toLowerCase()}`}
              >
                <Ionicons name={q.icon} size={14} color={COLORS.accentText} />
                <Text style={styles.startText}>{q.label}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={styles.start}
              onPress={() => setComposer({ text: '' })}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Write an announcement"
            >
              <Ionicons name="create-outline" size={14} color={COLORS.accentText} />
              <Text style={styles.startText}>Write your own</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <>
          <Note
            item={latest}
            isNew={latestIsNew}
            arrived={freshIds.has(latest.id)}
            onMenu={isOwner ? () => openMenu(latest) : null}
          />

          {earlier.length > 0 && (
            <View style={styles.earlier}>
              <Text style={styles.earlierTitle}>EARLIER</Text>
              {earlierShown.map((item, i) => {
                const open = openId === item.id;
                const lastRow = i === earlierShown.length - 1;
                return (
                  <View key={item.id} style={styles.earlierRow}>
                    {/* The timeline: a dot per announcement, a line between. */}
                    <View style={styles.rail}>
                      <View style={styles.railDot} />
                      {!lastRow && <View style={styles.railLine} />}
                    </View>
                    {/* Up to three lines; tap for all of it, its codes and who posted it. */}
                    <Pressable
                      style={styles.earlierBody}
                      onPress={() => setOpenId(open ? null : item.id)}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      accessibilityHint={open ? 'Tap to fold' : 'Tap to read all of it'}
                    >
                      <View style={styles.earlierHead}>
                        <Text style={styles.earlierWhen}>{shortWhen(item.createdAt)}</Text>
                        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={COLORS.textMuted} />
                      </View>
                      <SmartText text={item.text} style={styles.earlierText} numberOfLines={open ? undefined : 3} />
                      {open && codesIn(item.text).length > 0 && (
                        <View style={[styles.codes, styles.earlierCodes]}>
                          {codesIn(item.text).map((c) => <CopyChip key={c} code={c} />)}
                        </View>
                      )}
                      {open && (
                        <View style={styles.earlierByline}>
                          <Byline item={item} onMenu={isOwner ? () => openMenu(item) : null} />
                        </View>
                      )}
                    </Pressable>
                  </View>
                );
              })}
              {earlier.length > EARLIER_SHOWN && (
                <TouchableOpacity
                  style={styles.more}
                  onPress={() => setAllEarlier((v) => !v)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Text style={styles.moreText}>
                    {allEarlier ? 'Show less' : `Show all ${earlier.length}`}
                  </Text>
                  <Ionicons name={allEarlier ? 'chevron-up' : 'chevron-down'} size={14} color={COLORS.primaryLight} />
                </TouchableOpacity>
              )}
            </View>
          )}
        </>
      )}

      <Composer tripId={tripId} draft={composer} onClose={() => setComposer(null)} onSaved={onSaved} />
    </View>
  );
}

/** Bottom sheet to write or edit an announcement. `draft`: null (closed) or { id?, text }. */
function Composer({ tripId, draft, onClose, onSaved }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, confirmSaved] = useSaveConfirm();
  const [error, setError] = useState('');
  const isEdit = !!draft?.id;

  useEffect(() => {
    if (draft) {
      setText(draft.text || '');
      setError('');
      setSaving(false);
    }
  }, [draft]);

  const trimmed = text.trim();
  const tooLong = text.length > ANNOUNCEMENT_MAX_LENGTH;
  const canSave = !!trimmed && !tooLong && !saving && (!isEdit || trimmed !== draft?.text);
  // Why the button is grey, for a tap on it.
  let whyNotSave = null;
  if (!saving && !saved) {
    if (!trimmed) whyNotSave = 'Write something first';
    else if (tooLong) whyNotSave = `Too long: cut it to ${ANNOUNCEMENT_MAX_LENGTH} characters`;
    else if (isEdit && trimmed === draft?.text) whyNotSave = 'Nothing has changed yet';
  }

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      const result = isEdit
        ? await updateAnnouncement(tripId, draft.id, trimmed)
        : await postAnnouncement(tripId, trimmed);
      confirmSaved(() => onSaved(result, !isEdit));
    } catch (e) {
      setError(e?.message || 'Couldn\'t save it. Please try again.');
      setSaving(false);
    }
  };

  return (
    <SheetModal visible={!!draft} onRequestClose={() => !saving && onClose()} style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => !saving && onClose()} accessibilityLabel="Close" />
      <View style={[styles.sheet, { marginBottom: keyboardHeight, paddingBottom: (keyboardHeight ? 0 : insets.bottom) + SIZES.spacing_lg }]}>
        <View style={styles.grabber} />
        <Text style={styles.sheetTitle}>{isEdit ? 'Edit announcement' : 'New announcement'}</Text>
        <Text style={styles.sheetHint}>
          {isEdit
            ? 'Everyone sees the change. No new notification is sent.'
            : 'Everyone on the trip gets a notification.'}
        </Text>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={(t) => { setText(t); setError(''); }}
          placeholder="e.g. Flight PNR AB123. Meet at Gate 4 by 6am."
          placeholderTextColor={COLORS.textMuted}
          multiline
          autoFocus
          textAlignVertical="top"
          editable={!saving}
          accessibilityLabel="Announcement"
        />
        <View style={styles.counterRow}>
          {!!error && <Text style={styles.error} numberOfLines={2}>{error}</Text>}
          <Text style={[styles.counter, tooLong && styles.counterOver]}>
            {text.length}/{ANNOUNCEMENT_MAX_LENGTH}
          </Text>
        </View>
        <WhyDisabled reason={whyNotSave} label={isEdit ? 'Save' : 'Post to everyone'}>
          <TouchableOpacity
            // Posted: the button itself turns green too, so no orange edge
            // shows around the green wash.
            style={[styles.saveButton, !canSave && !saved && styles.saveButtonDisabled, saved && styles.saveButtonDone]}
            onPress={save}
            disabled={!canSave}
            activeOpacity={0.9}
            accessibilityRole="button"
          >
            <SaveLabel saving={saving} saved={saved} label={isEdit ? 'Save' : 'Post to everyone'} savedLabel={isEdit ? 'Saved' : 'Posted'} textStyle={styles.saveText} />
          </TouchableOpacity>
        </WhyDisabled>
      </View>
    </SheetModal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_xl,
    padding: SIZES.spacing_base,
    marginBottom: SIZES.spacing_md,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  // Close to the trip: the card stands out from the rest of the page.
  cardHighlight: {
    borderWidth: 1.5,
    borderColor: isDark ? 'rgba(232, 88, 43, 0.55)' : COLORS.accent,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SIZES.spacing_md,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  titleIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  // A plain text button, like "+ Add" elsewhere on the page.
  postButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
  },
  postButtonText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },

  // The newest: a pinned note (warm paper, an orange edge).
  note: {
    borderRadius: 14,
    // Dark: a quiet warm charcoal (a saturated brown looked muddy).
    backgroundColor: isDark ? '#2A2522' : '#FFF7F2',
    borderLeftWidth: 4,
    borderLeftColor: COLORS.accent,
    paddingVertical: SIZES.spacing_md,
    paddingLeft: SIZES.spacing_md,
    paddingRight: SIZES.spacing_md,
    gap: SIZES.spacing_sm,
  },
  noteText: {
    fontSize: SIZES.base,
    lineHeight: 24,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  link: {
    color: COLORS.accentText,
    fontFamily: 'Poppins_600SemiBold',
    textDecorationLine: 'underline',
  },
  time: {
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
  },
  codes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: isDark ? '#6A3424' : '#F3C9B6',
    backgroundColor: COLORS.surface,
  },
  copyChipDone: {
    borderColor: isDark ? '#2C5A43' : '#BFE3CE',
  },
  copyText: {
    fontSize: SIZES.sm,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 0.5,
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  copyTextDone: {
    fontFamily: 'Poppins_600SemiBold',
    letterSpacing: 0,
    color: COLORS.success,
  },
  byline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  avatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    borderRadius: 11,
  },
  avatarText: {
    fontSize: 9,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  author: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  when: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  newBadge: {
    marginLeft: 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
    backgroundColor: COLORS.accentDeep,
  },
  newBadgeText: {
    fontSize: 9,
    lineHeight: 14,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 0.8,
    color: COLORS.white,
    includeFontPadding: false,
  },
  menu: {
    marginLeft: 'auto',
    paddingHorizontal: 4,
  },

  // Earlier: a one-line timeline.
  earlier: {
    marginTop: SIZES.spacing_md,
  },
  earlierTitle: {
    fontSize: 10,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1.2,
    color: COLORS.textMuted,
    marginBottom: 4,
  },
  earlierRow: {
    flexDirection: 'row',
    gap: SIZES.spacing_md,
  },
  rail: {
    width: 10,
    alignItems: 'center',
    paddingTop: 12,
  },
  railDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: COLORS.primaryLight,
    backgroundColor: COLORS.surface,
  },
  railLine: {
    flex: 1,
    width: 1.5,
    marginTop: 2,
    backgroundColor: COLORS.border,
  },
  earlierBody: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 8,
  },
  earlierHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  earlierText: {
    fontSize: SIZES.md,
    lineHeight: 21,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  earlierCodes: {
    marginTop: SIZES.spacing_sm,
  },
  earlierByline: {
    marginTop: SIZES.spacing_sm,
  },
  earlierWhen: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  more: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginLeft: 10 + SIZES.spacing_md,
    paddingTop: 4,
  },
  moreText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primaryLight,
    includeFontPadding: false,
  },

  // Nothing posted yet (owner): a line and quick starts.
  emptyText: {
    fontSize: SIZES.sm,
    lineHeight: 19,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  starts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_md,
  },
  start: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: isDark ? '#3A2119' : '#FFF7F2',
    borderWidth: 1,
    borderColor: isDark ? '#6A3424' : '#F6DCCF',
  },
  startText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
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
    minHeight: 120,
    maxHeight: 220,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: SIZES.spacing_md,
    paddingBottom: SIZES.spacing_md,
    fontSize: SIZES.base,
    lineHeight: 22,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  counterRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SIZES.spacing_sm,
    marginTop: 6,
  },
  error: {
    flex: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: '#D33F2F',
    includeFontPadding: false,
  },
  counter: {
    marginLeft: 'auto',
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  counterOver: {
    color: '#D33F2F',
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
  },
  saveButton: {
    marginTop: SIZES.spacing_base,
    height: 50,
    borderRadius: SIZES.radius_full,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.accent,
  },
  saveButtonDone: {
    backgroundColor: COLORS.success,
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
}));
