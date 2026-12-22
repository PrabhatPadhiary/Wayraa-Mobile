import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { LazyPhoto } from './LazyPhotos';
import MemoryReplay from './MemoryReplay';
import { tripDates, useTripStories, memoryOf, replayOf } from '../utils/memories';

/**
 * Memories on My Trips (under its heading): your most recent finished trip
 * as a big cover card, then "Earlier trips": the next two as tiles and a
 * "+N more trips" tile when there are more. Each opens its replay
 * (MemoryReplay): your story's photos, or for a trip with none yet, its
 * cover and a way to add yours.
 *
 * Photos: your story's photos, else the trip's cover. Never Google stop
 * photos (each is a paid request).
 */

// Design sizes at a 390-wide screen (358 wide inside the page's padding).
const COVER_H = 476;
const TILE_H = 144;

/** A photo with a dark fade at the bottom for the words. */
function Photo({ uri, fade, children }) {
  const styles = useStyles();
  return (
    <>
      {uri ? <LazyPhoto uri={uri} style={[styles.fill, styles.photoBack]} /> : <View style={[styles.fill, styles.photoBack]} />}
      <LinearGradient
        colors={['rgba(10,14,12,0)', 'rgba(10,14,12,0.92)']}
        style={[styles.fadeBottom, { height: fade }]}
        pointerEvents="none"
      />
      {children}
    </>
  );
}

/**
 * The "+N more trips" tile's background: the next trips' photos as a small
 * mosaic (up to four), under a dark tint so the words read.
 */
function MorePreview({ photos }) {
  const styles = useStyles();
  if (!photos.length) return null;
  const cells = photos.length >= 3 ? 4 : photos.length;
  return (
    <>
      <View style={[styles.fill, styles.moreGrid]}>
        {Array.from({ length: cells }, (_, i) => (
          <View key={i} style={[styles.moreCell, cells === 4 ? styles.moreCellQuarter : cells === 2 ? styles.moreCellHalf : styles.fill]}>
            {photos[i]
              ? <LazyPhoto uri={photos[i]} style={[styles.fill, styles.photoBack]} />
              : <View style={[styles.fill, styles.photoBack]} />}
          </View>
        ))}
      </View>
      <LinearGradient colors={['rgba(10,14,12,0.45)', 'rgba(10,14,12,0.78)']} style={styles.fill} pointerEvents="none" />
    </>
  );
}

/**
 * @param {Array<{ trip, isOwner, host }>} entries   finished trips, newest first
 * @param {(trip) => string|null} coverFor   the trip's cover photo
 * @param {(trip) => void} onOpenTrip
 * @param {(entry) => void} onMenu
 * @param {() => void} onSeeAll   open the Memories page
 */
export default function MemoryShelf({ entries, coverFor, onOpenTrip, onMenu, onSeeAll, onAddPhotos, onReadStory }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { width } = useWindowDimensions();
  const stories = useTripStories();
  const [replay, setReplay] = useState(null);
  const memories = useMemo(() => entries.map((entry) => memoryOf(entry, stories, coverFor)), [entries, stories, coverFor]);

  if (!memories.length) return null;
  const inner = width - SIZES.spacing_base * 2;
  const k = inner / 358;
  const coverH = Math.round(Math.min(COVER_H * k, 540));

  const open = (m) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setReplay(replayOf(m));
  };
  const menu = (m) => {
    Haptics.selectionAsync().catch(() => {});
    onMenu(m.entry);
  };

  const [latest, ...earlier] = memories;
  const more = memories.length > 3 ? memories.length - 3 : 0;
  const tiles = earlier.slice(0, 2);

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => open(latest)}
        onLongPress={() => menu(latest)}
        delayLongPress={350}
        style={({ pressed }) => [styles.cover, { height: coverH }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${latest.entry.trip.name}, ${tripDates(latest.entry.trip)}. Replay the trip`}
        accessibilityHint="Hold for more"
      >
        <Photo uri={latest.photo} fade={Math.round(260 * k)}>
          <View style={styles.coverFoot}>
            <View style={styles.coverWords}>
              <Text style={styles.coverName} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>
                {latest.entry.trip.name}
              </Text>
              {!!tripDates(latest.entry.trip) && <Text style={styles.coverDates}>{tripDates(latest.entry.trip)}</Text>}
            </View>
            <View style={[styles.play, { backgroundColor: COLORS.accent }]}>
              <Ionicons name="play" size={26} color="#FFFFFF" style={styles.playIcon} />
            </View>
          </View>
        </Photo>
      </Pressable>

      {tiles.length > 0 && (
        <View style={styles.earlier}>
          <View style={styles.earlierHead}>
            <Text style={styles.earlierTitle}>Earlier trips</Text>
            <Pressable onPress={onSeeAll} hitSlop={10} accessibilityRole="link" accessibilityLabel="See all finished trips">
              <Text style={styles.seeAll}>See all</Text>
            </Pressable>
          </View>
          <View style={styles.tiles}>
            {tiles.map((m) => (
              <Pressable
                key={String(m.entry.trip.id)}
                onPress={() => open(m)}
                onLongPress={() => menu(m)}
                delayLongPress={350}
                style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`${m.entry.trip.name}. Replay the trip`}
                accessibilityHint="Hold for more"
              >
                <Photo uri={m.photo} fade={80}>
                  <Text style={styles.tileName} numberOfLines={2}>{m.entry.trip.name}</Text>
                </Photo>
              </Pressable>
            ))}
            {more > 0 ? (
              <Pressable
                onPress={onSeeAll}
                style={({ pressed }) => [styles.tile, styles.moreTile, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`${more} more ${more === 1 ? 'trip' : 'trips'}. See all`}
              >
                <MorePreview photos={memories.slice(3, 7).map((m) => m.photo).filter(Boolean)} />
                <View style={styles.moreWords}>
                  <Text style={styles.moreCount}>+{more}</Text>
                  <Text style={styles.moreLabel}>{more === 1 ? 'more trip' : 'more trips'}</Text>
                  <View style={styles.moreArrow}>
                    <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
                  </View>
                </View>
              </Pressable>
            ) : (
              // Empty columns keep the tiles a third wide.
              Array.from({ length: 3 - tiles.length }, (_, i) => <View key={`gap${i}`} style={styles.tileGap} />)
            )}
          </View>
        </View>
      )}

      <MemoryReplay
        memory={replay}
        onClose={() => setReplay(null)}
        onOpenTrip={onOpenTrip}
        onAddPhotos={onAddPhotos}
        onReadStory={onReadStory}
      />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  wrap: {
    gap: 20,
    marginBottom: 20,
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  photoBack: {
    backgroundColor: isDark ? '#1B222D' : COLORS.sand,
  },
  fadeBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  pressed: {
    opacity: 0.9,
  },
  cover: {
    borderRadius: 32,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  coverFoot: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 16,
    padding: 24,
  },
  coverWords: {
    flex: 1,
  },
  coverName: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.5,
    color: '#F2EFEA',
  },
  coverDates: {
    fontFamily: 'Poppins_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: '#E4E0D8',
    marginTop: 4,
  },
  play: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The play triangle looks centred a little right of the middle.
  playIcon: {
    marginLeft: 3,
  },
  earlier: {
    gap: 12,
  },
  earlierHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  earlierTitle: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 17,
    lineHeight: 24,
    color: COLORS.textPrimary,
  },
  seeAll: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 14,
    color: COLORS.accentText,
  },
  tiles: {
    flexDirection: 'row',
    gap: 10,
  },
  tile: {
    flex: 1,
    height: TILE_H,
    borderRadius: 22,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  tileGap: {
    flex: 1,
  },
  tileName: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 13,
    lineHeight: 17,
    color: '#F2EFEA',
    padding: 12,
  },
  moreTile: {
    backgroundColor: '#202936',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 2,
  },
  moreCell: {
    overflow: 'hidden',
  },
  moreCellQuarter: {
    width: '49%',
    height: '49%',
    flexGrow: 1,
  },
  moreCellHalf: {
    width: '49%',
    height: '100%',
    flexGrow: 1,
  },
  moreWords: {
    alignItems: 'center',
  },
  moreCount: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 28,
    lineHeight: 36,
    color: '#FFFFFF',
  },
  moreLabel: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 12,
    lineHeight: 16,
    color: 'rgba(255,255,255,0.88)',
  },
  moreArrow: {
    width: 28,
    height: 28,
    borderRadius: 14,
    marginTop: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
}));
