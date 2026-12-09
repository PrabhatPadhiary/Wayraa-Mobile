import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, Animated, Easing } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants';

/**
 * A dropdown of a trip's stops, opened under a "… in Bengaluru ▾" switch:
 * numbered like the Destinations card, each with its saved count, the
 * current one ticked. Tap outside to close. Used by Saved spots on the trip
 * page and by Explore while adding to a trip, so the two work the same.
 *
 * Render it last in the screen's root view (it covers the screen).
 *
 * @param {number|null} top   where the menu starts (window y); null = closed
 * @param {string} title      small heading, e.g. "SAVED SPOTS IN"
 * @param {Array<{ id, name, count }>} stops   in route order
 * @param {string} currentId
 * @param {(stop) => void} onPick
 * @param {() => void} onClose
 */
export default function StopMenu({ top, title, stops, currentId, onPick, onClose }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (top == null) return;
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [top, anim]);

  if (top == null) return null;
  return (
    <View style={styles.layer}>
      {/* Tap outside to close. Under the menu: no zIndex/elevation of its own
          (on Android, elevation drew it over the menu and ate the taps). */}
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View
        style={[
          styles.menu,
          {
            top,
            opacity: anim,
            transform: [
              { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
              { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
            ],
          },
        ]}
      >
        {!!title && <Text style={styles.title}>{title}</Text>}
        {stops.map((st, i) => {
          const current = st.id === currentId;
          return (
            <TouchableOpacity
              key={st.id}
              style={[styles.row, current && styles.rowOn]}
              onPress={() => onPick(st)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: current }}
              accessibilityLabel={`Stop ${i + 1}, ${st.name}, ${st.count} saved`}
            >
              <View style={[styles.dot, current && styles.dotOn]}>
                <Text style={styles.dotText}>{i + 1}</Text>
              </View>
              <View style={styles.text}>
                <Text style={[styles.name, current && styles.nameOn]} numberOfLines={1}>
                  {(st.name || '').split(',')[0]}
                </Text>
                <Text style={styles.meta}>{st.count ? `${st.count} saved` : 'Nothing saved yet'}</Text>
              </View>
              {current && <Ionicons name="checkmark" size={20} color={COLORS.accentDeep} />}
            </TouchableOpacity>
          );
        })}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    elevation: 50,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  menu: {
    position: 'absolute',
    left: SIZES.spacing_xl,
    right: SIZES.spacing_xl,
    backgroundColor: COLORS.white,
    borderRadius: 18,
    padding: SIZES.spacing_sm,
    shadowColor: '#1C2833',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 12,
  },
  title: {
    fontSize: 10,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1.2,
    color: COLORS.textMuted,
    paddingHorizontal: SIZES.spacing_sm,
    paddingTop: 4,
    paddingBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: 10,
    paddingHorizontal: SIZES.spacing_sm,
    borderRadius: 12,
  },
  rowOn: {
    backgroundColor: '#FEF6F4',
  },
  dot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primaryLight,
  },
  dotOn: {
    backgroundColor: COLORS.accent,
  },
  dotText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  nameOn: {
    fontFamily: 'Poppins_600SemiBold',
  },
  meta: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
});
