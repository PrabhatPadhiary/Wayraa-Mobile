import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, FlatList, ActivityIndicator, useWindowDimensions,
} from 'react-native';
import SheetModal from './SheetModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { getJournalLikes } from '../services';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import { cloudinarySized, IMAGE_WIDTH } from '../utils/cloudinary';
import { loadFailureKind } from '../hooks/useNetwork';

/**
 * Everyone who liked a story ("Liked by …" on the story page), newest first.
 * Tap someone to open their profile (the sheet closes first).
 *
 * @param {string|null} journalId  the story; null hides the sheet
 * @param {boolean} likedByMe      put "You" at the top (your like may be newer than the list)
 * @param {object|null} me         { id, name, photoUrl } for that row
 * @param {(person) => void} onOpenPerson
 * @param {() => void} onClose
 */
export default function LikesSheet({ journalId, likedByMe, me, onOpenPerson, onClose }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [people, setPeople] = useState(null); // null while loading
  const [error, setError] = useState('');

  useEffect(() => {
    if (!journalId) return undefined;
    let cancelled = false;
    setPeople(null);
    setError('');
    getJournalLikes(journalId)
      .then((list) => { if (!cancelled) setPeople(list); })
      .catch((e) => {
        if (cancelled) return;
        const kind = loadFailureKind(e);
        setError(kind === 'offline' ? 'You\'re offline. Connect and try again.' : (e?.message || 'Couldn\'t load the likes.'));
      });
    return () => { cancelled = true; };
  }, [journalId]);

  // You first (when you liked it), then everyone else.
  const rows = people
    ? [
      ...(likedByMe && me ? [{ ...me, isMe: true }] : []),
      ...people.filter((p) => !me || p.id !== me.id),
    ]
    : [];

  const open = (p) => {
    onClose();
    if (!p.isMe) setTimeout(() => onOpenPerson(p), 250); // after the sheet slides away
  };

  return (
    <SheetModal visible={!!journalId} onRequestClose={onClose} style={styles.backdrop}>
      <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { maxHeight: height * 0.7, paddingBottom: insets.bottom + SIZES.spacing_base }]}>
        <View style={styles.grabber} />
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">Likes</Text>
          <TouchableOpacity style={styles.close} onPress={onClose} accessibilityLabel="Close" hitSlop={8}>
            <Feather name="x" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>

        {error ? (
          <Text style={styles.state}>{error}</Text>
        ) : !people ? (
          <ActivityIndicator style={styles.loader} color={COLORS.accent} />
        ) : rows.length === 0 ? (
          <Text style={styles.state}>No likes yet.</Text>
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(p) => String(p.id)}
            renderItem={({ item: p }) => (
              <TouchableOpacity
                style={styles.row}
                onPress={() => open(p)}
                disabled={p.isMe}
                activeOpacity={0.7}
                accessibilityRole={p.isMe ? 'text' : 'link'}
                accessibilityLabel={p.isMe ? 'You' : `${p.name || 'Traveller'}'s profile`}
              >
                <View style={[styles.avatar, { backgroundColor: avatarColorFor(p.name) }]}>
                  {p.photoUrl
                    ? <Image source={{ uri: cloudinarySized(p.photoUrl, IMAGE_WIDTH.AVATAR) }} style={styles.avatarImage} contentFit="cover" />
                    : <Text style={styles.avatarText}>{initialsFor(p.name)}</Text>}
                </View>
                <Text style={styles.name} numberOfLines={1}>{p.isMe ? 'You' : (p.name || 'Traveller')}</Text>
                {!p.isMe && <Feather name="chevron-right" size={18} color={COLORS.textMuted} />}
              </TouchableOpacity>
            )}
            showsVerticalScrollIndicator={false}
          />
        )}
      </View>
    </SheetModal>
  );
}

const AVATAR = 40;

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(16, 24, 32, 0.45)',
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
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
    marginBottom: SIZES.spacing_sm,
  },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.backgroundWarm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loader: {
    paddingVertical: SIZES.spacing_xl,
  },
  state: {
    paddingVertical: SIZES.spacing_xl,
    textAlign: 'center',
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: AVATAR,
    height: AVATAR,
  },
  avatarText: {
    fontSize: 15,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  name: {
    flex: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
}));
