import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import Avatar from './PersonAvatar';

const firstName = (name) => (name || '').trim().split(/\s+/)[0] || 'Traveller';

/**
 * "Who's sorting it?": Anyone (one tick for the group), Everyone (each person
 * ticks their own), or pick people (each of them ticks their own; one person
 * is just theirs). Shows how much each person already has on them.
 *
 * @param {{mode, ids}} value
 * @param {Array<{userId, name, photoUrl}>} people  who can be given things (editors)
 * @param {string|null} myUserId
 * @param {object[]} items      the checklist, for "2 items assigned"
 * @param {string} itemTitle
 * @param {(value) => void} onDone
 * @param {() => void} onBack
 * @param {boolean} [fill]  fill the height it's given (the list takes the rest)
 */
export default function ChecklistWhoPanel({ value, people, myUserId, items, itemTitle, onDone, onBack, fill = false }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [mode, setMode] = useState(value.mode);
  const [ids, setIds] = useState(value.mode === 'people' ? value.ids : []);

  // You first.
  const sorted = [...people].sort((a, b) => Number(b.userId === myUserId) - Number(a.userId === myUserId));
  const countFor = (id) => items.filter((i) => !i.isCompleted && (
    i.assignedToUserId === id || i.assignMode === 'everyone' || i.assignees?.some((a) => a.userId === id)
  )).length;

  const pickMode = (m) => {
    Haptics.selectionAsync().catch(() => {});
    setMode(m);
    if (m !== 'people') setIds([]);
  };
  const togglePerson = (id) => {
    Haptics.selectionAsync().catch(() => {});
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    setIds(next);
    setMode(next.length ? 'people' : 'anyone');
  };

  const finalMode = mode === 'people' && ids.length === 0 ? 'anyone' : mode;
  let button = 'Done';
  if (finalMode === 'everyone') button = 'Assign to everyone';
  else if (finalMode === 'people' && ids.length === 1) {
    button = ids[0] === myUserId ? 'Assign to me' : `Assign to ${firstName(people.find((p) => p.userId === ids[0])?.name)}`;
  } else if (finalMode === 'people') button = `Assign to ${ids.length} people`;

  return (
    <View style={fill && styles.fill}>
      <View style={styles.head}>
        <TouchableOpacity style={styles.back} onPress={onBack} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={20} color={COLORS.primary} />
        </TouchableOpacity>
        <View style={styles.headText}>
          <Text style={styles.title}>Who's sorting it?</Text>
          {!!itemTitle && <Text style={styles.sub} numberOfLines={1}>“{itemTitle}”</Text>}
        </View>
      </View>

      <View style={styles.modes}>
        {[
          { key: 'anyone', icon: 'person-outline', label: 'Anyone', text: 'One person ticks it off for the group' },
          { key: 'everyone', icon: 'people-outline', label: 'Everyone', text: `Each person ticks their own · shows 0/${people.length} done` },
        ].map((m) => {
          const active = finalMode === m.key;
          return (
            <TouchableOpacity
              key={m.key}
              style={[styles.modeCard, active && styles.modeCardActive]}
              onPress={() => pickMode(m.key)}
              activeOpacity={0.85}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
            >
              <View style={styles.modeTop}>
                <Ionicons name={m.icon} size={18} color={active ? COLORS.accentDeep : COLORS.textSecondary} />
                <View style={[styles.radio, active && styles.radioOn]}>
                  {active && <Ionicons name="checkmark" size={12} color={COLORS.white} />}
                </View>
              </View>
              <Text style={styles.modeLabel}>{m.label}</Text>
              <Text style={styles.modeText}>{m.text}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={styles.or}>OR PICK PEOPLE</Text>
      <ScrollView style={fill ? styles.fill : styles.list} keyboardShouldPersistTaps="handled">
        {sorted.map((p) => {
          const on = mode === 'people' && ids.includes(p.userId);
          const n = countFor(p.userId);
          return (
            <TouchableOpacity
              key={p.userId}
              style={styles.person}
              onPress={() => togglePerson(p.userId)}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
            >
              <Avatar name={p.name} photoUrl={p.photoUrl} size={36} />
              <View style={styles.personText}>
                <Text style={styles.personName} numberOfLines={1}>{p.userId === myUserId ? 'You' : p.name}</Text>
                <Text style={styles.personSub}>{n ? `${n} ${n === 1 ? 'item' : 'items'} assigned` : 'No items yet'}</Text>
              </View>
              <View style={[styles.box, on && styles.boxOn]}>
                {on && <Ionicons name="checkmark" size={14} color={COLORS.white} />}
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <TouchableOpacity
        style={styles.button}
        onPress={() => onDone({ mode: finalMode, ids: finalMode === 'people' ? ids : [] })}
        activeOpacity={0.9}
        accessibilityRole="button"
      >
        <Text style={styles.buttonText}>{button}</Text>
      </TouchableOpacity>
    </View>
  );
}

const panelStyleDefs = (COLORS) => ({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginBottom: SIZES.spacing_base,
  },
  back: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headText: {
    flex: 1,
  },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  sub: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  button: {
    marginTop: SIZES.spacing_base,
    minHeight: 50,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accentDeep,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
});
export const usePanelStyles = themedStyles((COLORS) => StyleSheet.create(panelStyleDefs(COLORS)));

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  ...panelStyleDefs(COLORS),
  modes: {
    flexDirection: 'row',
    gap: SIZES.spacing_md,
  },
  modeCard: {
    flex: 1,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  modeCardActive: {
    borderColor: COLORS.accentDeep,
    backgroundColor: COLORS.accentTint || isDark ? '#3A2119' : '#FDEFEA',
  },
  modeTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SIZES.spacing_sm,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioOn: {
    borderColor: COLORS.accentDeep,
    backgroundColor: COLORS.accentDeep,
  },
  modeLabel: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  modeText: {
    fontSize: SIZES.sm,
    lineHeight: 17,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  or: {
    marginTop: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_xs,
    textAlign: 'center',
    fontSize: SIZES.xs,
    letterSpacing: 0.8,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  list: {
    maxHeight: 280,
  },
  fill: {
    flex: 1,
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 56,
  },
  personText: {
    flex: 1,
  },
  personName: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  personSub: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  boxOn: {
    borderColor: COLORS.accentDeep,
    backgroundColor: COLORS.accentDeep,
  },
}));
