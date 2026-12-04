import React, { useState, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Image from './PlaceImage';
import PhotoCredit from './PhotoCredit';
import { Feather } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants';

/**
 * Full-screen photo viewer: black background, swipe left/right through the
 * photos, "3 / 12" counter and a close button. Photos are shown whole
 * (contain), and on iOS each can be pinch-zoomed.
 *
 * @param {boolean} visible
 * @param {string[]} photos       image URLs
 * @param {number} [initialIndex] photo to open on
 * @param {boolean} [lazy]        load each photo only when you swipe to it, not
 *   the next one ahead (Google's photos: each is a paid request)
 * @param {() => void} onClose
 */
export default function PhotoViewer({ visible, photos = [], initialIndex = 0, lazy = false, onClose }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(initialIndex);

  useEffect(() => {
    if (visible) setIndex(initialIndex);
  }, [visible, initialIndex]);

  // `lazy`: the photos swiped to since it opened.
  const [seen, setSeen] = useState(() => new Set());
  const swiped = useRef(false);
  useEffect(() => {
    swiped.current = false;
    setSeen(new Set());
  }, [visible]);
  const onScroll = (e) => {
    const page = e.nativeEvent.contentOffset.x / width;
    setIndex(Math.round(page));
    if (!lazy || !swiped.current) return;
    const now = [Math.floor(page + 0.02), Math.ceil(page - 0.02)];
    if (now.some((i) => !seen.has(i))) setSeen((prev) => new Set([...prev, ...now]));
  };

  const renderPhoto = ({ item, index: i }) => (
    // iOS ScrollView zooms natively; on Android it's a plain container.
    <ScrollView
      style={{ width, height }}
      contentContainerStyle={styles.center}
      maximumZoomScale={3}
      minimumZoomScale={1}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      centerContent
      bouncesZoom
    >
      {!lazy || i === initialIndex || seen.has(i) ? (
        <Image source={{ uri: item }} style={{ width, height }} contentFit="contain" transition={150} />
      ) : null}
    </ScrollView>
  );

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      supportedOrientations={['portrait']}
    >
      <View style={styles.backdrop}>
        <StatusBar barStyle="light-content" />
        <FlatList
          data={photos}
          keyExtractor={(uri, i) => `${i}-${uri}`}
          renderItem={renderPhoto}
          extraData={seen}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={Math.min(initialIndex, Math.max(0, photos.length - 1))}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          // Load the photo on screen and its neighbours only (each photo is a
          // paid Google request); the rest load as you swipe.
          initialNumToRender={1}
          maxToRenderPerBatch={1}
          windowSize={3}
          // The dot follows each photo as it passes, even mid-swipe.
          scrollEventThrottle={16}
          onScrollBeginDrag={() => { swiped.current = true; }}
          onScroll={onScroll}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        />

        <View style={[styles.topBar, { top: insets.top + (Platform.OS === 'android' ? SIZES.spacing_md : SIZES.spacing_sm) }]}>
          {photos.length > 1 ? (
            <View style={styles.counter}>
              <Text style={styles.counterText}>{index + 1} / {photos.length}</Text>
            </View>
          ) : <View />}
          <TouchableOpacity
            style={styles.close}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            hitSlop={10}
          >
            <Feather name="x" size={22} color={COLORS.white} />
          </TouchableOpacity>
        </View>
        <View style={[styles.credit, { bottom: insets.bottom + SIZES.spacing_base }]} pointerEvents="box-none">
          <PhotoCredit uri={photos[index]} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#000',
  },
  center: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  credit: {
    position: 'absolute',
    left: SIZES.spacing_lg,
    right: SIZES.spacing_lg,
    alignItems: 'center',
  },
  topBar: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  counter: {
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 4,
    borderRadius: SIZES.radius_full,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  counterText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
});
