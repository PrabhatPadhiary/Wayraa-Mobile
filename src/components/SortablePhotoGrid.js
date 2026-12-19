import React, { useState, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated, ActivityIndicator, ScrollView } from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { DragSource } from './ItineraryDrag';

const GAP = 8;
const SPRING = { friction: 9, tension: 140, useNativeDriver: true };

/**
 * The story composer's photos as a grid you can reorder: hold a photo, then
 * drag it to a new spot (the others slide out of its way). The first photo
 * is the cover, marked "Cover"; tapping another makes it the cover (moves it
 * to the front). ✕ removes one; the last cell adds more.
 *
 * Drawn as absolutely placed tiles so each can glide to its new place.
 *
 * @param {Array<{ key: string, uri: string|null }>} items  in order; uri null = still loading
 * @param {(keys: string[]) => void} onReorder   the new order, after a drag
 * @param {(key: string) => void} onRemove
 * @param {(key: string) => void} onMakeCover
 * @param {() => void} [onAdd]          the "+" cell (hidden without it)
 * @param {boolean} [adding]            the picker is handing photos back
 * @param {number} [columns]            tiles per row (4)
 * @param {string} [activeKey]          the photo to ring (e.g. the one on show above)
 * @param {(key: string) => void} [onPressItem]  tap a photo (instead of making it the cover)
 * @param {boolean} [row]               one line that scrolls sideways (dragging near
 *                                      either end scrolls it along)
 * @param {number} [tileSize]           tile size in a row (64)
 */
export default function SortablePhotoGrid({
  items, onReorder, onRemove, onMakeCover, onAdd, adding, columns = 4, activeKey, onPressItem,
  row = false, tileSize = 64,
}) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const COLS = row ? Math.max(1, items.length + (onAdd ? 1 : 0)) : columns;
  const [width, setWidth] = useState(0);
  const size = row ? tileSize : (width ? (width - GAP * (COLS - 1)) / COLS : 0);
  const cell = size + GAP;
  const slot = (i) => ({ x: (i % COLS) * cell, y: Math.floor(i / COLS) * cell });

  // Order on screen: follows `items`, except mid-drag, when it's the live one.
  const [order, setOrder] = useState(() => items.map((it) => it.key));
  const orderRef = useRef(order);
  orderRef.current = order;
  const [dragKey, setDragKey] = useState(null);
  const drag = useRef(null); // { key, startX, startY, from: { x, y } }
  const itemKeys = items.map((it) => it.key).join('|');
  useEffect(() => {
    if (!drag.current) setOrder(items.map((it) => it.key));
  }, [itemKeys]); // eslint-disable-line

  // Each tile's position, kept per photo so it can glide between spots.
  const anims = useRef(new Map());
  const animFor = (key, i) => {
    if (!anims.current.has(key)) anims.current.set(key, new Animated.ValueXY(slot(i)));
    return anims.current.get(key);
  };
  const lastSize = useRef(0);
  useEffect(() => {
    if (!size) return;
    const jump = lastSize.current !== size; // first layout / rotation: no glide
    lastSize.current = size;
    order.forEach((key, i) => {
      if (drag.current?.key === key) return;
      const a = animFor(key, i);
      if (jump) a.setValue(slot(i));
      else Animated.spring(a, { toValue: slot(i), ...SPRING }).start();
    });
  }, [order, size]); // eslint-disable-line

  const count = order.length;
  const cells = count + (onAdd ? 1 : 0);
  const rows = Math.max(1, Math.ceil(cells / COLS));
  const byKey = new Map(items.map((it) => [it.key, it]));

  // Row: its scroll position, and where it sits on screen (for scrolling
  // along while you drag a photo near either end).
  const scrollRef = useRef(null);
  const viewportRef = useRef(null);
  const scrollX = useRef(0);
  const viewport = useRef(null); // { x, w } in window coordinates
  const auto = useRef({ dir: 0, timer: null, x: 0, y: 0 });
  const stopAuto = () => {
    clearInterval(auto.current.timer);
    auto.current.timer = null;
    auto.current.dir = 0;
  };
  useEffect(() => stopAuto, []);
  const contentW = COLS * cell - GAP;
  const autoScroll = (x) => {
    const v = viewport.current;
    if (!row || !v) return;
    const EDGE = 44;
    const dir = x > v.x + v.w - EDGE ? 1 : x < v.x + EDGE ? -1 : 0;
    auto.current.dir = dir;
    if (!dir) { stopAuto(); return; }
    if (auto.current.timer) return;
    auto.current.timer = setInterval(() => {
      const max = Math.max(0, contentW - v.w);
      const next = Math.min(max, Math.max(0, scrollX.current + auto.current.dir * 8));
      if (next === scrollX.current) return;
      scrollX.current = next;
      scrollRef.current?.scrollTo({ x: next, animated: false });
      onMove(auto.current.x, auto.current.y, true); // the tile keeps up with the scroll
    }, 16);
  };

  const onStart = (key, x, y) => {
    const i = orderRef.current.indexOf(key);
    if (i < 0) return;
    drag.current = { key, startX: x, startY: y, startScroll: scrollX.current, from: slot(i) };
    viewportRef.current?.measureInWindow?.((vx, vy, vw) => { viewport.current = { x: vx, w: vw }; });
    setDragKey(key);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };
  const onMove = (x, y, fromAuto = false) => {
    const d = drag.current;
    if (!d) return;
    auto.current.x = x;
    auto.current.y = y;
    if (!fromAuto) autoScroll(x);
    const px = d.from.x + (x - d.startX) + (scrollX.current - d.startScroll);
    const py = row ? 0 : d.from.y + (y - d.startY);
    anims.current.get(d.key)?.setValue({ x: px, y: py });
    // The spot under the tile's centre.
    const col = Math.min(COLS - 1, Math.max(0, Math.round(px / cell)));
    const row = Math.min(rows - 1, Math.max(0, Math.round(py / cell)));
    const to = Math.min(orderRef.current.length - 1, row * COLS + col);
    const from = orderRef.current.indexOf(d.key);
    if (to !== from) {
      const next = orderRef.current.filter((k) => k !== d.key);
      next.splice(to, 0, d.key);
      orderRef.current = next;
      setOrder(next);
      Haptics.selectionAsync().catch(() => {});
    }
  };
  const onEnd = () => {
    stopAuto();
    const d = drag.current;
    drag.current = null;
    setDragKey(null);
    if (!d) return;
    const final = orderRef.current;
    const i = final.indexOf(d.key);
    if (i >= 0) Animated.spring(anims.current.get(d.key), { toValue: slot(i), ...SPRING }).start();
    if (final.join('|') !== itemKeys) onReorder?.(final);
  };

  const addSpot = slot(count);

  const grid = (
    <View
      style={row ? { width: contentW, height: size } : { height: size ? rows * cell - GAP : 0 }}
      onLayout={row ? undefined : (e) => setWidth(e.nativeEvent.layout.width)}
    >
      {!!size && order.map((key, i) => {
        const it = byKey.get(key);
        if (!it) return null;
        const a = animFor(key, i);
        const lifted = dragKey === key;
        return (
          <Animated.View
            key={key}
            style={[
              styles.tile,
              { width: size, height: size, zIndex: lifted ? 10 : 1 },
              lifted && styles.tileLifted,
              { transform: [{ translateX: a.x }, { translateY: a.y }, { scale: lifted ? 1.08 : 1 }] },
            ]}
          >
            <DragSource
              payload={key}
              onStart={onStart}
              onMove={onMove}
              onEnd={onEnd}
              style={styles.fill}
            >
              <TouchableOpacity
                style={styles.fill}
                activeOpacity={0.85}
                onPress={() => (onPressItem ? onPressItem(key) : i > 0 && onMakeCover?.(key))}
                accessibilityRole="button"
                accessibilityState={{ selected: activeKey === key }}
                accessibilityLabel={i === 0
                  ? 'Photo 1, the cover'
                  : `Photo ${i + 1}${onPressItem ? '' : '. Tap to make it the cover'}`}
                accessibilityHint="Hold and drag to reorder"
              >
                {it.uri ? (
                  <Image source={{ uri: it.uri }} style={styles.fill} contentFit="cover" transition={150} />
                ) : (
                  <View style={[styles.fill, styles.center]}>
                    <ActivityIndicator size="small" color={COLORS.textMuted} />
                  </View>
                )}
                {i === 0 && (
                  <View style={styles.coverBadge} pointerEvents="none">
                    <Feather name="star" size={9} color={COLORS.white} />
                    {size >= 64 && <Text style={styles.coverText}>Cover</Text>}
                  </View>
                )}
                {activeKey === key && <View style={styles.ring} pointerEvents="none" />}
              </TouchableOpacity>
              {!lifted && (
                <TouchableOpacity
                  style={styles.remove}
                  onPress={() => onRemove?.(key)}
                  hitSlop={6}
                  accessibilityLabel={`Remove photo ${i + 1}`}
                >
                  <Feather name="x" size={12} color={COLORS.white} />
                </TouchableOpacity>
              )}
            </DragSource>
          </Animated.View>
        );
      })}

      {!!size && !!onAdd && (
        <TouchableOpacity
          style={[styles.tile, styles.add, { width: size, height: size, transform: [{ translateX: addSpot.x }, { translateY: addSpot.y }] }]}
          onPress={onAdd}
          disabled={adding}
          accessibilityRole="button"
          accessibilityLabel={adding ? 'Adding photos' : 'Add more photos'}
        >
          {adding
            ? <ActivityIndicator color={COLORS.accentText} />
            : <Feather name="plus" size={24} color={COLORS.accentText} />}
        </TouchableOpacity>
      )}
    </View>
  );

  if (!row) return grid;
  return (
    <View ref={viewportRef} collapsable={false}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEnabled={!dragKey}
        onScroll={(e) => { scrollX.current = e.nativeEvent.contentOffset.x; }}
        scrollEventThrottle={16}
      >
        {grid}
      </ScrollView>
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  // Written out (RN 0.88: spreading absoluteFillObject does nothing).
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  center: { justifyContent: 'center', alignItems: 'center' },
  tile: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderRadius: SIZES.radius_md,
    overflow: 'hidden',
    backgroundColor: COLORS.cardBackground,
  },
  // Lifted: bigger (scale) and raised. Rounded corners stay, so no iOS shadow.
  tileLifted: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  add: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#3A2119' : '#FEF6F4',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: isDark ? '#6A3424' : '#F6C1B1',
  },
  coverBadge: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 2,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  // The photo on show above: an accent ring.
  ring: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: SIZES.radius_md,
    borderWidth: 2.5,
    borderColor: COLORS.accent,
  },
  coverText: {
    textAlign: 'center',
    fontSize: 10,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  remove: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 20,
    height: 20,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
}));
