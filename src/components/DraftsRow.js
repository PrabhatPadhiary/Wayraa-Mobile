import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import Image from './PlaceImage';
import { LinearGradient } from 'expo-linear-gradient';
import { fallbackGradientFor } from './PlaceTile';
import { Feather } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import {
  listStoryDrafts, subscribeStoryDrafts, deleteStoryDraft, restoreStoryDraft, draftSummary,
} from '../services/storyDraft';
import { timeAgo } from './JournalCard';
import { showAppToast } from './AppToast';

/**
 * "Continue a draft": your unshared stories as small cards (cover photo,
 * title or destination, when last changed). Tap one to carry on; ✕ deletes
 * it, with Undo. Shows nothing when there are no drafts. Keeps itself up to
 * date (services/storyDraft).
 *
 * @param {(draft) => void} onOpen
 * @param {string} [excludeId]   the draft being written right now
 * @param {string} [title]
 * @param {object} [style]
 * @param {boolean} [inset]      pad the row to the screen edges (in a padded form)
 */
export default function DraftsRow({ onOpen, excludeId, title = 'Continue a draft', style, inset = true }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [drafts, setDrafts] = useState([]);
  const load = useCallback(() => {
    listStoryDrafts().then(setDrafts).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    return subscribeStoryDrafts(load);
  }, [load]);

  const shown = drafts.filter((d) => d.id !== excludeId);
  if (!shown.length) return null;

  const remove = async (d) => {
    const gone = await deleteStoryDraft(d.id);
    if (gone) {
      showAppToast({
        text: 'Draft deleted',
        icon: 'trash-2',
        actionLabel: 'Undo',
        onAction: () => restoreStoryDraft(gone),
      });
    }
  };

  return (
    <View style={style}>
      <Text style={[styles.title, inset && styles.titleInset]}>{title}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={inset && styles.scrollInset}
        contentContainerStyle={[styles.row, inset && styles.rowInset]}
      >
        {shown.map((d) => {
          const s = draftSummary(d);
          const edited = timeAgo(new Date(s.savedAt).toISOString());
          return (
            <TouchableOpacity
              key={d.id}
              style={styles.card}
              onPress={() => onOpen(d)}
              activeOpacity={0.9}
              accessibilityRole="button"
              accessibilityLabel={`Continue draft: ${s.title}, ${s.done} of ${s.total} done, edited ${edited}`}
            >
              {/* First photo, else a photo of the place, else its colours. */}
              <LinearGradient
                colors={fallbackGradientFor(s.place || s.title)}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.fill}
              />
              {!s.coverUri && (
                <View style={[styles.fill, styles.center]} pointerEvents="none">
                  <Feather name={s.place ? 'map-pin' : 'edit-3'} size={26} color="rgba(255,255,255,0.85)" />
                </View>
              )}
              {!!s.coverUri && (
                <Image source={{ uri: s.coverUri }} style={styles.fill} contentFit="cover" transition={150} />
              )}
              <LinearGradient
                colors={['rgba(0,0,0,0.35)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.78)']}
                locations={[0, 0.3, 0.45, 1]}
                style={styles.fill}
                pointerEvents="none"
              />

              {/* Top: "Draft" and ✕ */}
              <View style={styles.top} pointerEvents="box-none">
                <View style={styles.tag} pointerEvents="none">
                  <Feather name="edit-3" size={10} color={COLORS.textPrimary} />
                  <Text style={styles.tagText}>Draft</Text>
                </View>
                <TouchableOpacity
                  style={styles.remove}
                  onPress={() => remove(d)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete draft ${s.title}`}
                >
                  <Feather name="x" size={12} color={COLORS.white} />
                </TouchableOpacity>
              </View>

              {/* Bottom: title, when, how far along */}
              <View style={styles.bottom} pointerEvents="none">
                <Text style={styles.name} numberOfLines={2}>{s.title}</Text>
                <Text style={styles.when} numberOfLines={1}>Edited {edited}</Text>
                <View style={styles.progress}>
                  {Array.from({ length: s.total }, (_, i) => (
                    <View key={i} style={[styles.progressBit, i < s.done && styles.progressBitOn]} />
                  ))}
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const CARD_W = 132;

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  // Written out (RN 0.88: spreading absoluteFillObject does nothing).
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  center: { justifyContent: 'center', alignItems: 'center' },
  title: {
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  titleInset: {},
  scrollInset: { marginHorizontal: -SIZES.spacing_base },
  row: { gap: SIZES.spacing_md, paddingVertical: 4 },
  rowInset: { paddingHorizontal: SIZES.spacing_base },
  // The card is the picture (4:5, like the feed), text on a dark fade.
  card: {
    width: CARD_W,
    aspectRatio: 4 / 5,
    borderRadius: SIZES.radius_lg,
    overflow: 'hidden',
    backgroundColor: '#1E2A35',
  },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 8,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: SIZES.radius_full,
    backgroundColor: isDark ? 'rgba(23, 33, 42, 0.9)' : 'rgba(255,255,255,0.92)',
  },
  tagText: {
    fontSize: 10,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  remove: {
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 9,
    paddingBottom: 9,
  },
  name: {
    fontSize: SIZES.sm,
    lineHeight: 17,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
    includeFontPadding: false,
  },
  when: {
    marginTop: 1,
    fontSize: 10,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.8)',
    includeFontPadding: false,
  },
  // Where · photos · title · your experience: a bit per part, lit when done.
  progress: {
    flexDirection: 'row',
    gap: 3,
    marginTop: 6,
  },
  progressBit: {
    flex: 1,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(255,255,255,0.3)',
  },
  progressBitOn: {
    backgroundColor: COLORS.surface,
  },
}));
