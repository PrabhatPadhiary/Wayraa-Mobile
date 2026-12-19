import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, ScrollView, useWindowDimensions } from 'react-native';
import SheetModal from './SheetModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Feather, Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import { cloudinarySized, IMAGE_WIDTH } from '../utils/cloudinary';

/**
 * Who voted for what on a poll: each option, most votes first, with everyone
 * who picked it. Your own vote reads "You". The poll already carries every
 * voter, so nothing is fetched; it follows the poll live while open.
 *
 * @param {object} poll      as from pollsService
 * @param {boolean} visible
 * @param {string|null} myId your user id, to mark your row
 * @param {string|null} winnerId  the winning option on a closed poll
 * @param {() => void} onClose
 */
export default function PollVotesSheet({ poll, visible, myId, winnerId, onClose }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  // Most votes first; ties keep the poll's own order.
  const options = poll.options
    .map((o, i) => ({ o, i }))
    .sort((a, b) => b.o.votes - a.o.votes || a.i - b.i)
    .map(({ o }) => o);

  return (
    <SheetModal visible={visible} onRequestClose={onClose} style={styles.backdrop}>
      <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { maxHeight: height * 0.75, paddingBottom: insets.bottom + SIZES.spacing_base }]}>
        <View style={styles.grabber} />
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} accessibilityRole="header">Votes</Text>
            <Text style={styles.subtitle} numberOfLines={2}>{poll.question}</Text>
          </View>
          <TouchableOpacity style={styles.close} onPress={onClose} accessibilityLabel="Close" hitSlop={8}>
            <Feather name="x" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>

        {poll.totalVotes ? (
          <ScrollView showsVerticalScrollIndicator={false}>
            {options.map((o) => {
              const voters = o.voters || [];
              // You first within your option.
              const sorted = myId
                ? [...voters.filter((v) => v.id === myId), ...voters.filter((v) => v.id !== myId)]
                : voters;
              return (
                <View key={o.id} style={styles.section}>
                  <View style={styles.sectionHead}>
                    {o.id === winnerId && <Ionicons name="trophy" size={14} color={COLORS.accentText} />}
                    <Text style={styles.optionText} numberOfLines={2}>{o.text}</Text>
                    <Text style={styles.count}>{o.votes} {o.votes === 1 ? 'vote' : 'votes'}</Text>
                  </View>
                  {sorted.length === 0 ? (
                    <Text style={styles.none}>No votes</Text>
                  ) : sorted.map((v) => {
                    const isMe = !!myId && v.id === myId;
                    const name = v.name || 'Traveller';
                    return (
                      <View key={v.id} style={styles.row} accessible accessibilityLabel={isMe ? 'You' : name}>
                        <View style={[styles.avatar, { backgroundColor: avatarColorFor(name) }]}>
                          {v.photoUrl
                            ? <Image source={{ uri: cloudinarySized(v.photoUrl, IMAGE_WIDTH.AVATAR) }} style={styles.avatarImage} contentFit="cover" />
                            : <Text style={styles.avatarText}>{initialsFor(name)}</Text>}
                        </View>
                        <Text style={[styles.name, isMe && styles.nameMe]} numberOfLines={1}>{isMe ? 'You' : name}</Text>
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </ScrollView>
        ) : (
          <Text style={styles.state}>No votes yet.</Text>
        )}
      </View>
    </SheetModal>
  );
}

const AVATAR = 36;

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
    alignItems: 'flex-start',
    gap: SIZES.spacing_md,
    marginBottom: SIZES.spacing_sm,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  subtitle: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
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
  state: {
    paddingVertical: SIZES.spacing_xl,
    textAlign: 'center',
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  section: {
    paddingTop: SIZES.spacing_md,
    paddingBottom: SIZES.spacing_sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: SIZES.spacing_xs,
  },
  optionText: {
    flex: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  count: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  none: {
    paddingVertical: SIZES.spacing_xs,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: 6,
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
    fontSize: 13,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  name: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  nameMe: {
    color: COLORS.primary,
  },
}));
