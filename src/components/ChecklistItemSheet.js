import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Pressable,
  Keyboard,
  useWindowDimensions,
} from 'react-native';
import SheetModal from './SheetModal';
import { SaveLabel, useSaveConfirm } from './Motion';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { isoToDay, dayToIso } from './DateRangeCalendar';
import { AppDialogHost } from './AppDialog';
import Avatar from './PersonAvatar';
import ChecklistWhoPanel from './ChecklistWhoPanel';
import ChecklistDuePanel from './ChecklistDuePanel';
import SheetPager from './SheetPager';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import { dueLabel, eveningBefore, whoOf, whoFields } from '../utils/checklistSmart';

const firstName = (name) => (name || '').trim().split(/\s+/)[0] || 'Traveller';

/**
 * Edit one checklist item: its name, category, who's sorting it and when it's
 * due (the same panels as adding: anyone / everyone / picked people; due in
 * the trip's terms with an evening-before reminder). Delete is here too.
 *
 * @param {object|null} item        the item being edited; null hides the sheet
 * @param {object[]} categories     CHECKLIST_CATEGORIES
 * @param {object[]} people         who can be given things: { userId, name, photoUrl }
 * @param {string|null} myUserId
 * @param {object[]} items          the checklist ("2 items assigned")
 * @param {string|null} tripStartDate, tripEndDate
 * @param {(changes) => Promise} onSave  only the fields that changed
 * @param {() => void} onDelete
 * @param {() => void} onClose
 */
export default function ChecklistItemSheet({
  item, categories, people, myUserId, items = [], tripStartDate, tripEndDate, onSave, onDelete, onClose,
}) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { height: windowH } = useWindowDimensions();
  // One height for every page (edit, who, when), so moving between them
  // doesn't resize the sheet; less while the keyboard is up.
  const pageH = Math.max(
    320,
    Math.min(Math.round(windowH * 0.72), 640, windowH - keyboardHeight - insets.top - 120),
  );
  const [view, setView] = useState('main'); // main | who | due
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('other');
  const [who, setWho] = useState({ mode: 'anyone', ids: [] });
  const [due, setDue] = useState({ day: null, remind: false });
  const [saving, setSaving] = useState(false);
  const [saved, confirmSaved] = useSaveConfirm(); // "✓ Saved", then close
  const [error, setError] = useState('');

  useEffect(() => {
    if (!item) return;
    setView('main');
    setTitle(item.title || '');
    setCategory(item.category || 'other');
    setWho(whoOf(item));
    setDue({ day: isoToDay(item.dueDate), remind: !!item.reminderAt });
    setSaving(false);
    setError('');
  }, [item]);

  // Someone who has left the trip stays listed while they're still on it.
  const everyone = [...(people || [])];
  (item?.assignees || []).forEach((a) => {
    if (!everyone.some((p) => p.userId === a.userId)) everyone.push(a);
  });
  if (item?.assignedToUserId && !everyone.some((p) => p.userId === item.assignedToUserId)) {
    everyone.push({ userId: item.assignedToUserId, name: item.assignedToName || 'Former traveller' });
  }

  const save = async () => {
    const text = title.trim();
    if (!text) {
      setError('Give the item a name.');
      return;
    }
    const changes = {};
    if (text !== item.title) changes.title = text;
    if (category !== item.category) changes.category = category;
    const before = whoOf(item);
    const sameWho = before.mode === who.mode
      && before.ids.length === who.ids.length && before.ids.every((id) => who.ids.includes(id));
    if (!sameWho) Object.assign(changes, whoFields(who));
    const dayChanged = due.day !== isoToDay(item.dueDate);
    if (dayChanged) changes.dueDate = dayToIso(due.day);
    // The reminder follows the due day (the evening before, on this phone).
    if (dayChanged || due.remind !== !!item.reminderAt) {
      const at = due.remind ? eveningBefore(due.day) : null;
      if (at !== (item.reminderAt || null)) changes.reminderAt = at;
    }
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(changes);
      confirmSaved(() => { setSaving(false); onClose(); });
    } catch (e) {
      setError(e?.message || 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  const openPanel = (next) => {
    Keyboard.dismiss();
    setView(next);
  };

  const whoPeople = who.ids.map((id) => everyone.find((p) => p.userId === id)).filter(Boolean);
  let whoText = 'Anyone · one tick for the group';
  if (who.mode === 'everyone') whoText = 'Everyone · each ticks their own';
  else if (whoPeople.length === 1) whoText = whoPeople[0].userId === myUserId ? 'You' : whoPeople[0].name;
  else if (whoPeople.length > 1) whoText = whoPeople.map((p) => (p.userId === myUserId ? 'You' : firstName(p.name))).join(', ');
  const dueText = dueLabel(due.day, tripStartDate, tripEndDate);

  const main = (
    <View style={styles.fill}>
      <View style={styles.sheetHead}>
        <Text style={styles.sheetTitle}>Edit item</Text>
      </View>
      <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={(t) => { setTitle(t); if (error) setError(''); }}
          placeholder="What needs doing?"
          placeholderTextColor={COLORS.textMuted}
          maxLength={200}
          returnKeyType="done"
          accessibilityLabel="Item name"
        />

        <Text style={styles.label}>Category</Text>
        <View style={styles.wrapRow}>
          {categories.map((c) => {
            const active = c.key === category;
            return (
              <TouchableOpacity
                key={c.key}
                style={[styles.chip, active && { backgroundColor: c.color, borderColor: c.color }]}
                onPress={() => setCategory(c.key)}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
              >
                <Ionicons name={c.icon} size={13} color={active ? COLORS.white : c.color} />
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity style={styles.row} onPress={() => openPanel('who')} activeOpacity={0.7} accessibilityRole="button">
          <View style={styles.rowIcon}>
            {whoPeople.length > 0 ? (
              <View style={styles.faces}>
                {whoPeople.slice(0, 2).map((p, i) => (
                  <Avatar key={p.userId} name={p.name} photoUrl={p.photoUrl} size={22} style={i > 0 && styles.faceOverlap} />
                ))}
              </View>
            ) : (
              <Ionicons name={who.mode === 'everyone' ? 'people' : 'person-outline'} size={18} color={COLORS.textSecondary} />
            )}
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>Who's sorting it</Text>
            <Text style={styles.rowValue} numberOfLines={1}>{whoText}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity style={styles.row} onPress={() => openPanel('due')} activeOpacity={0.7} accessibilityRole="button">
          <View style={styles.rowIcon}>
            <Ionicons name="calendar-outline" size={18} color={COLORS.textSecondary} />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>Due</Text>
            <Text style={styles.rowValue} numberOfLines={1}>
              {dueText}{due.remind ? ' · reminder the evening before' : ''}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
        </TouchableOpacity>

        {!!error && <Text style={styles.error}>{error}</Text>}
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.deleteButton}
          onPress={onDelete}
          disabled={saving}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Delete item"
        >
          <Ionicons name="trash-outline" size={20} color={COLORS.error} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.primaryButton, (saving || !title.trim()) && !saved && { opacity: 0.6 }, saved && { backgroundColor: COLORS.success }]}
          onPress={save}
          disabled={saving || saved}
          activeOpacity={0.9}
          accessibilityRole="button"
        >
          <SaveLabel saving={saving} saved={saved} label="Save" textStyle={styles.primaryButtonText} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <SheetModal visible={!!item} onRequestClose={view === 'main' ? onClose : () => setView('main')} style={styles.backdrop}>
      <Pressable style={styles.backdropTap} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { marginBottom: keyboardHeight, paddingBottom: (keyboardHeight ? 0 : insets.bottom) + SIZES.spacing_base }]}>
        <View style={styles.grabber} />
        <SheetPager viewKey={view} frameStyle={{ height: pageH }}>
        {view === 'main' && <View style={{ height: pageH }}>{main}</View>}
        {view === 'who' && (
          <View style={{ height: pageH }}>
          <ChecklistWhoPanel
            fill
            value={who}
            people={everyone}
            myUserId={myUserId}
            items={items.filter((i) => i.id !== item?.id)}
            itemTitle={title.trim()}
            onBack={() => setView('main')}
            onDone={(v) => { setWho(v); setView('main'); }}
          />
          </View>
        )}
        {view === 'due' && (
          <View style={{ height: pageH }}>
          <ChecklistDuePanel
            fill
            value={due}
            tripStartDate={tripStartDate}
            tripEndDate={tripEndDate}
            onBack={() => setView('main')}
            onDone={(v) => { setDue(v); setView('main'); }}
          />
          </View>
        )}
        </SheetPager>
      </View>
      <AppDialogHost />
    </SheetModal>
  );
}

// Kept here too for older imports.
export { Avatar };

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  backdropTap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  sheet: {
    maxHeight: '90%',
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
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
  sheetHead: {
    marginBottom: SIZES.spacing_md,
  },
  sheetTitle: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  body: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  input: {
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.cardBackground,
    borderWidth: 1,
    borderColor: COLORS.border,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  label: {
    marginTop: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  chipText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  chipTextActive: {
    color: COLORS.white,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 60,
    marginTop: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.cardBackground,
  },
  rowIcon: {
    width: 36,
    alignItems: 'center',
  },
  rowText: {
    flex: 1,
  },
  rowLabel: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  rowValue: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  faces: {
    flexDirection: 'row',
  },
  faceOverlap: {
    marginLeft: -8,
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  error: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    includeFontPadding: false,
  },
  footer: {
    flexDirection: 'row',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_lg,
  },
  deleteButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: isDark ? '#3A1E1C' : '#FBEFEE',
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accentDeep,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
}));
