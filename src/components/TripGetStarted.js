import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { COLORS, SIZES } from '../constants';
import { SwapIcon } from './Motion';

const hiddenKey = (tripId) => `wayraa_trip_get_started_hidden_${tripId}`;

/**
 * "Get started" on a trip: the next few things that make it a plan (add
 * places, set dates, invite your crew), each ticked off as it's done. Goes
 * away once they're all done, or for good with ✕ (remembered per trip).
 *
 * @param {string|number} tripId
 * @param {{ key: string, icon: string, title: string, done: boolean, onPress: () => void }[]} steps
 */
export default function TripGetStarted({ tripId, steps }) {
  const [hidden, setHidden] = useState(null); // null: not read yet
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(hiddenKey(tripId))
      .then((v) => { if (alive) setHidden(v === '1'); })
      .catch(() => { if (alive) setHidden(false); });
    return () => { alive = false; };
  }, [tripId]);

  const doneCount = steps.filter((s) => s.done).length;
  if (hidden !== false || steps.length === 0 || doneCount === steps.length) return null;

  const hide = () => {
    setHidden(true);
    AsyncStorage.setItem(hiddenKey(tripId), '1').catch(() => {});
  };

  return (
    <Reanimated.View style={styles.card} exiting={FadeOut.duration(200)} layout={LinearTransition.duration(250)}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text style={styles.title} accessibilityRole="header">Get started</Text>
          <Text style={styles.progress}>{doneCount} of {steps.length} done</Text>
        </View>
        <TouchableOpacity onPress={hide} hitSlop={10} accessibilityRole="button" accessibilityLabel="Hide get started">
          <Ionicons name="close" size={18} color={COLORS.textMuted} />
        </TouchableOpacity>
      </View>
      {/* Progress: a thin bar that fills as steps are done. */}
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${(doneCount / steps.length) * 100}%` }]} />
      </View>
      {steps.map((step) => (
        <TouchableOpacity
          key={step.key}
          style={styles.row}
          onPress={step.onPress}
          disabled={step.done}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ checked: step.done, disabled: step.done }}
          accessibilityLabel={`${step.title}${step.done ? ', done' : ''}`}
        >
          <View style={[styles.mark, step.done && styles.markDone]}>
            <SwapIcon
              name={step.done ? 'checkmark' : step.icon}
              size={16}
              color={step.done ? COLORS.white : COLORS.accentDeep}
            />
          </View>
          <Text style={[styles.rowText, step.done && styles.rowTextDone]} numberOfLines={1}>{step.title}</Text>
          {!step.done && <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />}
        </TouchableOpacity>
      ))}
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius_xl,
    padding: SIZES.spacing_base,
    marginBottom: SIZES.spacing_md,
    borderWidth: 1,
    borderColor: '#E9EDF1',
    shadowColor: '#2B3F51',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  title: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  progress: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: '#EEF1F4',
    marginTop: SIZES.spacing_md,
    marginBottom: SIZES.spacing_xs,
    overflow: 'hidden',
  },
  fill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.success,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: 10,
  },
  mark: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FDEFEA',
  },
  markDone: {
    backgroundColor: COLORS.success,
  },
  rowText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  rowTextDone: {
    color: COLORS.textMuted,
    textDecorationLine: 'line-through',
  },
});
