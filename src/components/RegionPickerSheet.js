import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TextInput, FlatList, Pressable, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import SheetModal from './SheetModal';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { ALL_INDIA, INDIA_STATES, INDIA_UTS } from '../utils/indiaRegions';

/**
 * Where the agency is based: All of India, a state or a union territory,
 * with a search box. Picks and closes.
 */
export default function RegionPickerSheet({ visible, value, onPick, onClose }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (r) => !q || r.toLowerCase().includes(q);
    const out = [];
    if (match(ALL_INDIA)) out.push({ key: ALL_INDIA, label: ALL_INDIA, all: true });
    const states = INDIA_STATES.filter(match);
    if (states.length) out.push({ key: 'h-states', header: 'States' }, ...states.map((r) => ({ key: r, label: r })));
    const uts = INDIA_UTS.filter(match);
    if (uts.length) out.push({ key: 'h-uts', header: 'Union territories' }, ...uts.map((r) => ({ key: r, label: r })));
    return out;
  }, [query]);

  const close = () => { setQuery(''); onClose(); };
  const pick = (r) => { setQuery(''); onPick(r); };

  return (
    <SheetModal visible={visible} onRequestClose={close} style={styles.backdrop}>
      <Pressable style={styles.dismiss} onPress={close} accessibilityLabel="Close" />
      <View style={[styles.sheet, { marginBottom: keyboardHeight, paddingBottom: keyboardHeight ? 0 : insets.bottom }]}>
        <View style={styles.grabber} />
        <Text style={styles.title}>Where are you based?</Text>
        <View style={styles.search}>
          <Ionicons name="search" size={17} color={COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search states"
            placeholderTextColor={COLORS.textLight}
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search states"
          />
        </View>
        <FlatList
          data={rows}
          keyExtractor={(r) => r.key}
          keyboardShouldPersistTaps="handled"
          style={styles.list}
          renderItem={({ item }) => (item.header ? (
            <Text style={styles.header}>{item.header}</Text>
          ) : (
            <TouchableOpacity
              style={styles.row}
              onPress={() => pick(item.label)}
              accessibilityRole="button"
              accessibilityState={{ selected: value === item.label }}
            >
              {item.all && <Ionicons name="flag-outline" size={17} color={COLORS.accentText} />}
              <Text style={[styles.rowText, item.all && styles.rowTextAll]}>{item.label}</Text>
              {value === item.label && <Ionicons name="checkmark" size={20} color={COLORS.accent} />}
            </TouchableOpacity>
          ))}
          ListEmptyComponent={<Text style={styles.empty}>No state matches "{query.trim()}"</Text>}
        />
      </View>
    </SheetModal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  dismiss: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {
    maxHeight: '80%',
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
    paddingTop: SIZES.spacing_sm,
  },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: COLORS.border, marginBottom: SIZES.spacing_md },
  title: {
    paddingHorizontal: SIZES.spacing_lg,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginHorizontal: SIZES.spacing_lg,
    marginTop: SIZES.spacing_md,
    marginBottom: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
    height: 44,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.backgroundWarm,
  },
  searchInput: { flex: 1, fontSize: SIZES.md, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
  list: { paddingHorizontal: SIZES.spacing_lg },
  header: {
    marginTop: SIZES.spacing_md,
    marginBottom: 2,
    fontSize: SIZES.xs,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderLight,
  },
  rowText: { flex: 1, fontSize: SIZES.md, fontFamily: 'Poppins_500Medium', color: COLORS.textPrimary, includeFontPadding: false },
  rowTextAll: { fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText },
  empty: { paddingVertical: SIZES.spacing_lg, textAlign: 'center', fontSize: SIZES.sm, fontFamily: 'Poppins_400Regular', color: COLORS.textMuted },
}));
