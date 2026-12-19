import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import Avatar from './PersonAvatar';
import ChecklistWhoPanel from './ChecklistWhoPanel';
import ChecklistDuePanel from './ChecklistDuePanel';
import KeyboardSheet from './KeyboardSheet';
import { dayToIso } from './DateRangeCalendar';
import { getChecklistFromOtherTrips } from '../services';
import {
  guessChecklistCategory,
  findSimilarItem,
  completionsFor,
  tripSuggestions,
  dueLabel,
  eveningBefore,
  whoFields,
} from '../utils/checklistSmart';

const firstName = (name) => (name || '').trim().split(/\s+/)[0] || 'Traveller';

/**
 * The checklist's +: a "New item" sheet that sits on the keyboard.
 *
 *  - Type and send (or return). It stays open for the next one; the header
 *    says what was just added.
 *  - The category is picked from what you type (tap the chip to change it);
 *    as you type it offers what you've had on other trips ("from your Kyoto
 *    trip") and warns when something like it is already on the list.
 *  - Chips under the box: category, who's sorting it (its own panel: anyone,
 *    everyone, or picked people), and when it's due (its own panel, in the
 *    trip's terms, with an evening-before reminder). Who and when stay set
 *    for the next item, so a run of "Satish's packing" goes in quickly.
 *  - Empty: suggestions for the trip's place and month, one tap each.
 *
 * @param {boolean} visible
 * @param {string} tripId
 * @param {object[]} items       the checklist (duplicates, suggestions, counts)
 * @param {object[]} people      who can be given things: { userId, name, photoUrl }
 * @param {string|null} myUserId
 * @param {string} place         the trip's main place ("Delhi")
 * @param {string|null} tripStartDate, tripEndDate
 * @param {object[]} categories  CHECKLIST_CATEGORIES
 * @param {string} initialCategory  when nothing typed says otherwise
 * @param {(fields) => Promise} onAdd
 * @param {(item) => void} onViewItem  "View" on the already-there warning
 * @param {() => void} onClose
 */
export default function ChecklistAddSheet({
  visible, tripId, items, people, myUserId, place, tripStartDate, tripEndDate,
  categories, initialCategory = 'packing', onAdd, onViewItem, onClose,
}) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [view, setView] = useState('main'); // main | who | due
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(initialCategory);
  const [categoryAuto, setCategoryAuto] = useState(true);
  const [catOpen, setCatOpen] = useState(false);
  const [who, setWho] = useState({ mode: 'anyone', ids: [] });
  const [due, setDue] = useState({ day: null, remind: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [lastAdded, setLastAdded] = useState(null);
  const [history, setHistory] = useState([]);
  const inputRef = useRef(null);
  const addedTimer = useRef(null);

  useEffect(() => {
    if (visible) {
      setView('main');
      setTitle('');
      setCategory(initialCategory);
      setCategoryAuto(true);
      setCatOpen(false);
      setWho({ mode: 'anyone', ids: [] });
      setDue({ day: null, remind: false });
      setSaving(false);
      setError('');
      setLastAdded(null);
      getChecklistFromOtherTrips(tripId).then(setHistory);
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(addedTimer.current), []);

  const suggestions = useMemo(() => tripSuggestions({ place, startDate: tripStartDate, items }), [place, tripStartDate, items]);
  const completions = completionsFor(title, { history, suggestions: suggestions.items, items, max: 2 });
  const similar = findSimilarItem(title, items);
  const cat = categories.find((c) => c.key === category) || categories[categories.length - 1];
  const canAdd = !!title.trim() && !saving;

  const onType = (text) => {
    setTitle(text);
    if (error) setError('');
    if (categoryAuto) {
      const guess = guessChecklistCategory(text);
      setCategory(guess || initialCategory);
    }
  };

  const add = async (itemTitle = title, itemCategory = category) => {
    const text = (itemTitle || '').trim();
    if (!text || saving) return;
    setSaving(true);
    setError('');
    try {
      await onAdd({
        title: text,
        category: itemCategory,
        dueDate: due.day != null ? dayToIso(due.day) : null,
        reminderAt: due.remind ? eveningBefore(due.day) : null,
        ...whoFields(who),
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setLastAdded(text);
      clearTimeout(addedTimer.current);
      addedTimer.current = setTimeout(() => setLastAdded(null), 2600);
      if (itemTitle === title) setTitle('');
      setCategory(initialCategory);
      setCategoryAuto(true);
      setCatOpen(false);
    } catch (e) {
      setError(e?.message || 'Could not add it. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // The panels (the sheet moves the keyboard out of the way and back).
  const openPanel = (next) => {
    setCatOpen(false);
    setView(next);
  };
  const backToMain = () => setView('main');

  // ── The chips' labels ──
  const whoPeople = who.ids.map((id) => people.find((p) => p.userId === id)).filter(Boolean);
  let whoLabel = 'Anyone';
  if (who.mode === 'everyone') whoLabel = 'Everyone';
  else if (whoPeople.length === 1) whoLabel = whoPeople[0].userId === myUserId ? 'You' : firstName(whoPeople[0].name);
  else if (whoPeople.length > 1) whoLabel = `${whoPeople.length} people`;
  const dueText = dueLabel(due.day, tripStartDate, tripEndDate);

  const main = (
    <View>
      <View style={styles.header}>
        <Text style={styles.title}>New item</Text>
        {lastAdded ? (
          <Animated.View key={lastAdded} entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={styles.added}>
            <Ionicons name="checkmark" size={14} color={COLORS.success} />
            <Text style={styles.addedText} numberOfLines={1}>Added “{lastAdded}”</Text>
          </Animated.View>
        ) : (
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button">
            <Text style={styles.done}>Done</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={[styles.inputBox, !!title && styles.inputBoxActive]}>
        <TextInput
          ref={inputRef}
          style={styles.input}
          value={title}
          onChangeText={onType}
          placeholder="What needs doing?"
          placeholderTextColor={COLORS.textMuted}
          autoFocus
          maxLength={200}
          returnKeyType="done"
          blurOnSubmit={false}
          onSubmitEditing={() => add()}
          accessibilityLabel="New checklist item"
        />
        <TouchableOpacity
          style={[styles.send, canAdd && styles.sendOn]}
          onPress={() => add()}
          disabled={!canAdd}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Add to checklist"
        >
          {saving
            ? <ActivityIndicator size="small" color={COLORS.white} />
            : <Ionicons name="arrow-up" size={18} color={canAdd ? COLORS.white : COLORS.textMuted} />}
        </TouchableOpacity>
      </View>

      {/* What you might mean: your other trips, the suggestions. */}
      {completions.length > 0 && (
        <View style={styles.completions}>
          {completions.map((c) => (
            <TouchableOpacity
              key={c.title}
              style={styles.completion}
              onPress={() => {
                setTitle(c.title);
                if (c.category) { setCategory(c.category); setCategoryAuto(false); }
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Use ${c.title}`}
            >
              <Text style={styles.completionTitle} numberOfLines={1}>{c.title}</Text>
              <Text style={styles.completionFrom} numberOfLines={1}>
                {c.from ? `From your ${c.from} trip` : 'Suggested'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Already on the list. */}
      {!!similar && (
        <View style={styles.warning}>
          <Ionicons name="alert-circle-outline" size={16} color={COLORS.accentText} />
          <Text style={styles.warningText} numberOfLines={2}>
            {similar.createdByUserId === myUserId
              ? 'You already added'
              : `${firstName(people.find((p) => p.userId === similar.createdByUserId)?.name) || 'Someone'} already added`}
            {' '}“{similar.title}”
          </Text>
          <TouchableOpacity onPress={() => onViewItem(similar)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button">
            <Text style={styles.warningView}>View</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Category · who · when */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.chips}>
        <TouchableOpacity
          style={[styles.chip, { backgroundColor: cat.tint, borderColor: catOpen ? cat.color : cat.tint }]}
          onPress={() => setCatOpen((o) => !o)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`Category: ${cat.label}${categoryAuto && title ? ', picked from what you typed' : ''}`}
        >
          <Ionicons name={cat.icon} size={13} color={cat.color} />
          <Text style={[styles.chipText, { color: cat.color }]}>{cat.label}</Text>
          {categoryAuto && !!title && <Ionicons name="sparkles" size={11} color={cat.color} />}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.chip, who.mode !== 'anyone' && styles.chipSet]}
          onPress={() => openPanel('who')}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`Who's sorting it: ${whoLabel}`}
        >
          {whoPeople.length > 0 ? (
            <View style={styles.faces}>
              {whoPeople.slice(0, 3).map((p, i) => (
                <Avatar key={p.userId} name={p.name} photoUrl={p.photoUrl} size={18} style={i > 0 && styles.faceOverlap} />
              ))}
            </View>
          ) : (
            <Ionicons name={who.mode === 'everyone' ? 'people' : 'person-outline'} size={13} color={who.mode !== 'anyone' ? COLORS.white : COLORS.textSecondary} />
          )}
          <Text style={[styles.chipText, who.mode !== 'anyone' && styles.chipTextSet]}>{whoLabel}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.chip, due.day != null && styles.chipSet]}
          onPress={() => openPanel('due')}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`Due: ${dueText}${due.remind ? ', with a reminder' : ''}`}
        >
          <Ionicons name="calendar-outline" size={13} color={due.day != null ? COLORS.white : COLORS.textSecondary} />
          <Text style={[styles.chipText, due.day != null && styles.chipTextSet]}>{dueText}</Text>
          {due.remind && <Ionicons name="notifications" size={12} color={COLORS.white} />}
        </TouchableOpacity>
      </ScrollView>

      {catOpen ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.catRow}>
          {categories.map((c) => {
            const on = c.key === category;
            return (
              <TouchableOpacity
                key={c.key}
                style={[styles.catChip, on && { backgroundColor: c.color, borderColor: c.color }]}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setCategory(c.key);
                  setCategoryAuto(false);
                  setCatOpen(false);
                }}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <Ionicons name={c.icon} size={13} color={on ? COLORS.white : c.color} />
                <Text style={[styles.catChipText, on && { color: COLORS.white }]}>{c.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : (
        categoryAuto && !!title && (
          <Text style={styles.hint}>Category picked from what you typed · tap to change</Text>
        )
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}

      {/* Nothing typed: one-tap starters for this trip. */}
      {!title && suggestions.items.length > 0 && (
        <View style={styles.suggest}>
          <Text style={styles.suggestTitle}>{suggestions.title.toUpperCase()}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.suggestRow}
          >
            {suggestions.items.map((s) => (
              <TouchableOpacity
                key={s.title}
                style={styles.suggestion}
                onPress={() => add(s.title, s.category)}
                disabled={saving}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`Add ${s.title}`}
              >
                <Ionicons name="add" size={14} color={COLORS.accentText} />
                <Text style={styles.suggestionText}>{s.title}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );

  return (
    <KeyboardSheet
      visible={visible}
      view={view}
      main={main}
      panel={view === 'who' ? (
        <ChecklistWhoPanel
          fill
          value={who}
          people={people}
          myUserId={myUserId}
          items={items}
          itemTitle={title.trim()}
          onBack={backToMain}
          onDone={(v) => { setWho(v); backToMain(); }}
        />
      ) : view === 'due' ? (
        <ChecklistDuePanel
          fill
          value={due}
          tripStartDate={tripStartDate}
          tripEndDate={tripEndDate}
          onBack={backToMain}
          onDone={(v) => { setDue(v); backToMain(); }}
        />
      ) : null}
      onClose={onClose}
      onBack={backToMain}
      focusMain={() => inputRef.current?.focus()}
    />
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_md,
    marginBottom: SIZES.spacing_md,
  },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  done: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  added: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  addedText: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.success,
    includeFontPadding: false,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingLeft: SIZES.spacing_base,
    paddingRight: 6,
    minHeight: 52,
    borderRadius: SIZES.radius_lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  inputBoxActive: {
    borderColor: COLORS.accentDeep,
  },
  input: {
    flex: 1,
    paddingVertical: SIZES.spacing_sm,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  send: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendOn: {
    backgroundColor: COLORS.accentDeep,
  },
  completions: {
    marginTop: SIZES.spacing_sm,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.cardBackground,
    overflow: 'hidden',
  },
  completion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_md,
    minHeight: 44,
    paddingHorizontal: SIZES.spacing_md,
  },
  completionTitle: {
    flexShrink: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  completionFrom: {
    flexShrink: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
    borderRadius: SIZES.radius_lg,
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  warningText: {
    flex: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  warningView: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  chips: {
    gap: SIZES.spacing_sm,
    paddingTop: SIZES.spacing_md,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  chipSet: {
    backgroundColor: COLORS.primaryFill,
    borderColor: COLORS.primary,
  },
  chipText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  chipTextSet: {
    color: COLORS.white,
  },
  faces: {
    flexDirection: 'row',
  },
  faceOverlap: {
    marginLeft: -6,
    borderWidth: 1.5,
    borderColor: COLORS.white,
  },
  hint: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  catRow: {
    gap: SIZES.spacing_sm,
    paddingTop: SIZES.spacing_sm,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 32,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catChipText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  error: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    includeFontPadding: false,
  },
  suggest: {
    marginTop: SIZES.spacing_base,
  },
  suggestTitle: {
    fontSize: SIZES.xs,
    letterSpacing: 0.8,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  // One line you can swipe, so the sheet stays short.
  suggestRow: {
    gap: SIZES.spacing_sm,
    paddingTop: SIZES.spacing_sm,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minHeight: 32,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  suggestionText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
}));
