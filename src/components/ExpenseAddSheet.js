import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { COLORS, SIZES } from '../constants';
import KeyboardSheet from './KeyboardSheet';
import AmountField from './AmountField';
import Avatar from './PersonAvatar';
import SplitEditor, { splitNumber, splitRemainder } from './SplitEditor';
import DateRangeCalendar, { isoToDay, dayToIso, todayDay } from './DateRangeCalendar';
import { panelStyles } from './ChecklistWhoPanel';
import { showAlert } from './AppDialog';
import { EXPENSE_CATEGORIES, guessCategory } from '../utils/expenseCategories';
import { groupDigits, formatMoney } from '../utils/money';
import { tripDays, shortDay } from '../utils/checklistSmart';

const firstName = (name) => (name || '').trim().split(/\s+/)[0] || 'Traveller';

/** "1,250.50" → 1250.5, or null. */
function parseAmount(text) {
  const n = Number(String(text).replace(/,/g, '').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** "Today", "Yesterday", "Day 2 · 12 Dec", "12 Dec". */
function dayText(day, startDate, endDate) {
  const { today, start, end } = tripDays(startDate, endDate);
  if (day === today) return 'Today';
  if (day === today - 1) return 'Yesterday';
  if (start != null && day >= start && day <= end) return `Day ${day - start + 1} · ${shortDay(day)}`;
  return shortDay(day, true);
}

/**
 * Add or edit an expense in one sheet on the keyboard (like the checklist's).
 *
 * Main page: the amount, what it was for (its category guessed from that),
 * and chips for the category, who paid, the split and the day, with a line
 * saying what that comes to ("You paid ₹1,200 · ₹300 each"). Who paid, the
 * split and the day each have their own page. Adding keeps the sheet open
 * for the next one (who paid and the day stay); editing saves and closes.
 *
 * @param {boolean} visible
 * @param {object|null} expense   the one being edited, or null to add
 * @param {string} currency
 * @param {Array<{userId, name, photoUrl}>} members  who can pay / share
 * @param {string|null} myUserId
 * @param {string|null} defaultPayerId
 * @param {string|null} tripStartDate, tripEndDate
 * @param {boolean} [canDelete]
 * @param {(draft) => void} onAdd     a new one (the sheet stays open)
 * @param {(draft) => void} onSave    the edited one (then it closes)
 * @param {() => void} [onDelete]
 * @param {() => void} onClose
 */
export default function ExpenseAddSheet({
  visible, expense, currency, members, myUserId, defaultPayerId, tripStartDate, tripEndDate,
  canDelete, onAdd, onSave, onDelete, onClose,
}) {
  const isEdit = !!expense;
  const [view, setView] = useState('main'); // main | payer | split | date
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [categoryAuto, setCategoryAuto] = useState(true);
  const [catOpen, setCatOpen] = useState(false);
  const [payerId, setPayerId] = useState('');
  const [split, setSplit] = useState({ mode: 'equal', splitWith: [], values: {} });
  const [day, setDay] = useState(todayDay());
  const [notes, setNotes] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [error, setError] = useState('');
  const [lastAdded, setLastAdded] = useState(null);
  const [pickingDate, setPickingDate] = useState(false);
  const amountRef = useRef(null);
  const titleRef = useRef(null);
  const addedTimer = useRef(null);

  const everyone = () => members.map((m) => m.userId);

  useEffect(() => {
    if (!visible) return;
    setView('main');
    setError('');
    setCatOpen(false);
    setLastAdded(null);
    setPickingDate(false);
    if (expense) {
      setAmount(expense.amount != null ? groupDigits(String(expense.amount), currency) : '');
      setTitle(expense.title || '');
      setCategory(expense.category || 'other');
      setCategoryAuto(false);
      setPayerId(expense.paidByMemberId || '');
      const mode = expense.splitMode === 'amount' || expense.splitMode === 'percent' ? expense.splitMode : 'equal';
      setSplit({
        mode,
        splitWith: expense.splitWith?.length ? expense.splitWith : everyone(),
        values: Object.fromEntries((expense.splitValues || []).map((v) => [v.userId, groupDigits(String(v.value), currency)])),
      });
      setDay(isoToDay(expense.date) ?? todayDay());
      setNotes(expense.notes || '');
      setNoteOpen(!!expense.notes);
    } else {
      setAmount('');
      setTitle('');
      setCategory('');
      setCategoryAuto(true);
      setPayerId(defaultPayerId || members[0]?.userId || '');
      setSplit({ mode: 'equal', splitWith: everyone(), values: {} });
      setDay(todayDay());
      setNotes('');
      setNoteOpen(false);
    }
    // The keyboard opens with the sheet (it rises to meet it).
    setTimeout(() => amountRef.current?.focus(), 0);
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(addedTimer.current), []);

  const group = members.length > 1;
  const value = parseAmount(amount);
  const payer = members.find((m) => m.userId === payerId);
  const ids = everyone();
  const sharers = split.splitWith.filter((id) => ids.includes(id));
  const cat = EXPENSE_CATEGORIES.find((c) => c.key === category);

  // ── The line under the chips: what it comes to ──
  let summary = null;
  let summaryTone = 'muted';
  if (value && payer) {
    const who = payer.userId === myUserId ? 'You paid' : `${firstName(payer.name)} paid`;
    if (!group) {
      summary = `${who} ${formatMoney(value, currency)}`;
    } else if (split.mode === 'equal') {
      summary = sharers.length
        ? `${who} ${formatMoney(value, currency)} · ${formatMoney(Math.round((value / sharers.length) * 100) / 100, currency)} each`
        : 'Pick who shares it';
      if (!sharers.length) summaryTone = 'warn';
    } else {
      const { left, ok } = splitRemainder(split.mode, value, split.values, ids);
      const fmt = (n) => (split.mode === 'percent' ? `${groupDigits(String(n))}%` : formatMoney(n, currency));
      summary = ok ? `${who} ${formatMoney(value, currency)} · split adds up` : left > 0 ? `${fmt(left)} of the split left to assign` : `The split is ${fmt(-left)} over`;
      if (!ok) summaryTone = 'warn';
    }
  }

  const onTitle = (text) => {
    setTitle(text);
    if (error) setError('');
    if (categoryAuto) setCategory(guessCategory(text));
  };

  const save = () => {
    const errors = [];
    if (!value) errors.push('Enter an amount.');
    if (!title.trim()) errors.push('Add what it was for.');
    if (!payer) errors.push('Choose who paid.');
    if (group && split.mode === 'equal' && sharers.length === 0) errors.push('Pick at least one person to split it with.');
    if (group && split.mode !== 'equal' && value && !splitRemainder(split.mode, value, split.values, ids).ok) {
      errors.push(split.mode === 'percent' ? 'The split\'s percentages need to add up to 100%.' : 'The split\'s amounts need to add up to the total.');
    }
    if (errors.length) {
      setError(errors[0]);
      if (!value) amountRef.current?.focus();
      else if (!title.trim()) titleRef.current?.focus();
      return;
    }
    const draft = {
      title: title.trim(),
      amount: value,
      category: category || 'other',
      date: dayToIso(day),
      paidByMemberId: payer.userId,
      paidByName: payer.name || 'Traveller',
      notes: notes.trim() || null,
      splitMode: group ? split.mode : 'equal',
      // Equally: keep anyone who left the trip but was already sharing it.
      splitWith: group && split.mode === 'equal'
        ? [...split.splitWith.filter((id) => !ids.includes(id)), ...sharers]
        : null,
      splitValues: group && split.mode !== 'equal'
        ? ids.map((id) => ({ userId: id, value: splitNumber(split.values[id]) })).filter((v) => v.value > 0)
        : null,
    };
    if (isEdit) {
      onSave(draft);
      return;
    }
    onAdd(draft);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setLastAdded(`${formatMoney(value, currency)} · ${title.trim()}`);
    clearTimeout(addedTimer.current);
    addedTimer.current = setTimeout(() => setLastAdded(null), 2600);
    // Ready for the next: who paid and the day stay.
    setAmount('');
    setTitle('');
    setCategory('');
    setCategoryAuto(true);
    setCatOpen(false);
    setSplit({ mode: 'equal', splitWith: ids, values: {} });
    setNotes('');
    setNoteOpen(false);
    setError('');
    amountRef.current?.focus();
  };

  const confirmDelete = () => {
    showAlert('Delete expense?', `"${expense?.title}" will be removed.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => onDelete?.() },
    ]);
  };

  const openPanel = (next) => {
    setCatOpen(false);
    setPickingDate(false);
    setView(next);
  };
  const back = () => setView('main');

  // ── Chip labels ──
  const payerLabel = payer ? (payer.userId === myUserId ? 'You paid' : `${firstName(payer.name)} paid`) : 'Who paid?';
  let splitLabel = 'Split equally';
  if (split.mode === 'amount') splitLabel = 'Split by amount';
  else if (split.mode === 'percent') splitLabel = 'Split by %';
  else if (sharers.length === 1) splitLabel = sharers[0] === myUserId ? 'Just you' : `Just ${firstName(members.find((m) => m.userId === sharers[0])?.name)}`;
  else if (sharers.length < ids.length) splitLabel = `Split · ${sharers.length} people`;
  else splitLabel = `Split equally · ${sharers.length}`;
  const canSave = !!value && !!title.trim();

  const main = (
    <View>
      <View style={styles.header}>
        <Text style={styles.title}>{isEdit ? 'Edit expense' : 'New expense'}</Text>
        {lastAdded ? (
          <Animated.View key={lastAdded} entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={styles.added}>
            <Ionicons name="checkmark" size={14} color={COLORS.success} />
            <Text style={styles.addedText} numberOfLines={1}>Added {lastAdded}</Text>
          </Animated.View>
        ) : isEdit && canDelete ? (
          <TouchableOpacity onPress={confirmDelete} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Delete expense">
            <Ionicons name="trash-outline" size={20} color={COLORS.error} />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button">
            <Text style={styles.done}>Done</Text>
          </TouchableOpacity>
        )}
      </View>

      <AmountField
        ref={amountRef}
        value={amount}
        currency={currency}
        onChange={(v) => { setAmount(v); if (error) setError(''); }}
        onSubmitEditing={() => titleRef.current?.focus()}
      />

      <View style={[styles.inputBox, !!title && styles.inputBoxActive]}>
        <View style={[styles.catBadge, { backgroundColor: cat?.tint || COLORS.cardBackground }]}>
          <Ionicons name={cat?.icon || 'pricetag-outline'} size={15} color={cat?.color || COLORS.textMuted} />
        </View>
        <TextInput
          ref={titleRef}
          style={styles.input}
          value={title}
          onChangeText={onTitle}
          placeholder="What was it for?"
          placeholderTextColor={COLORS.textMuted}
          maxLength={120}
          returnKeyType="done"
          blurOnSubmit={false}
          onSubmitEditing={save}
          accessibilityLabel="What it was for"
        />
        <TouchableOpacity
          style={[styles.send, canSave && styles.sendOn]}
          onPress={save}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={isEdit ? 'Save changes' : 'Add expense'}
        >
          <Ionicons name={isEdit ? 'checkmark' : 'arrow-up'} size={18} color={canSave ? COLORS.white : COLORS.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Category · who paid · split · day */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.chips}>
        <TouchableOpacity
          style={[styles.chip, cat && { backgroundColor: cat.tint, borderColor: catOpen ? cat.color : cat.tint }]}
          onPress={() => setCatOpen((o) => !o)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`Category: ${cat?.label || 'none yet'}`}
        >
          <Ionicons name={cat?.icon || 'pricetag-outline'} size={13} color={cat?.color || COLORS.textSecondary} />
          <Text style={[styles.chipText, cat && { color: cat.color }]}>{cat?.label || 'Category'}</Text>
          {categoryAuto && !!cat && <Ionicons name="sparkles" size={11} color={cat.color} />}
        </TouchableOpacity>
        {group && (
          <TouchableOpacity style={styles.chip} onPress={() => openPanel('payer')} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={payerLabel}>
            {payer ? <Avatar name={payer.name} photoUrl={payer.photoUrl} size={18} /> : <Ionicons name="person-outline" size={13} color={COLORS.textSecondary} />}
            <Text style={styles.chipText}>{payerLabel}</Text>
          </TouchableOpacity>
        )}
        {group && (
          <TouchableOpacity style={styles.chip} onPress={() => openPanel('split')} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={splitLabel}>
            <Ionicons name="git-branch-outline" size={13} color={COLORS.textSecondary} />
            <Text style={styles.chipText}>{splitLabel}</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.chip} onPress={() => openPanel('date')} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`Day: ${dayText(day, tripStartDate, tripEndDate)}`}>
          <Ionicons name="calendar-outline" size={13} color={COLORS.textSecondary} />
          <Text style={styles.chipText}>{dayText(day, tripStartDate, tripEndDate)}</Text>
        </TouchableOpacity>
      </ScrollView>

      {catOpen && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.catRow}>
          {EXPENSE_CATEGORIES.map((c) => {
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
      )}

      {error ? (
        <Text style={styles.error}>{error}</Text>
      ) : summary ? (
        <Text style={[styles.summary, summaryTone === 'warn' && styles.summaryWarn]}>{summary}</Text>
      ) : null}

      {noteOpen ? (
        <TextInput
          style={styles.note}
          value={notes}
          onChangeText={setNotes}
          placeholder="A note (optional)"
          placeholderTextColor={COLORS.textMuted}
          maxLength={500}
          multiline
          autoFocus={!notes}
          accessibilityLabel="Note"
        />
      ) : (
        <TouchableOpacity style={styles.noteLink} onPress={() => setNoteOpen(true)} hitSlop={{ top: 6, bottom: 6 }} accessibilityRole="button">
          <Ionicons name="add" size={15} color={COLORS.textSecondary} />
          <Text style={styles.noteLinkText}>Add a note</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  // ── Pages ──
  const { today, start, end, days } = tripDays(tripStartDate, tripEndDate);
  let panel = null;
  if (view === 'payer') {
    panel = (
      <View style={styles.fill}>
        <PanelHead title="Who paid?" sub={value ? formatMoney(value, currency) : null} onBack={back} />
        <ScrollView style={styles.fill} keyboardShouldPersistTaps="handled">
          {[...members].sort((a, b) => Number(b.userId === myUserId) - Number(a.userId === myUserId)).map((m) => {
            const on = m.userId === payerId;
            return (
              <TouchableOpacity
                key={m.userId}
                style={styles.person}
                onPress={() => { Haptics.selectionAsync().catch(() => {}); setPayerId(m.userId); back(); }}
                activeOpacity={0.7}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <Avatar name={m.name} photoUrl={m.photoUrl} size={36} />
                <Text style={styles.personName} numberOfLines={1}>{m.userId === myUserId ? 'You' : m.name}</Text>
                <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    );
  } else if (view === 'split') {
    panel = (
      <View style={styles.fill}>
        <PanelHead title="Split" sub={value ? `${formatMoney(value, currency)} · ${title.trim() || 'this expense'}` : 'Enter the amount first for amounts'} onBack={back} />
        <View style={styles.fill}>
          <SplitEditor
            members={members}
            currency={currency}
            total={value || 0}
            mode={split.mode}
            splitWith={split.splitWith}
            values={split.values}
            onDone={(next) => { Keyboard.dismiss(); setSplit(next); back(); }}
          />
        </View>
      </View>
    );
  } else if (view === 'date') {
    panel = pickingDate ? (
      <View style={styles.fill}>
        <PanelHead title="Pick a date" onBack={() => setPickingDate(false)} />
        <View style={[styles.fill, styles.calendar]}>
          <DateRangeCalendar
            startDate={dayToIso(day)}
            endDate={null}
            minDate={dayToIso(Math.min(day, start ?? day, today) - 31)}
            onChange={(r) => {
              const picked = r.endDate || r.startDate;
              if (picked) setDay(isoToDay(picked));
              setPickingDate(false);
              back();
            }}
          />
        </View>
      </View>
    ) : (
      <View style={styles.fill}>
        <PanelHead title="When was it?" onBack={back} />
        <ScrollView style={styles.fill} keyboardShouldPersistTaps="handled">
          {[{ d: today, label: 'Today' }, { d: today - 1, label: 'Yesterday' }].map((o) => (
            <DayOption key={o.label} label={o.label} sub={shortDay(o.d, true)} on={day === o.d} onPress={() => { setDay(o.d); back(); }} />
          ))}
          {start != null && days > 0 && (
            <>
              <Text style={styles.daysTitle}>ON THE TRIP</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayChips}>
                {Array.from({ length: days }, (_, i) => start + i).map((d, i) => {
                  const on = d === day;
                  return (
                    <TouchableOpacity
                      key={d}
                      style={[styles.dayChip, on && styles.dayChipOn]}
                      onPress={() => { Haptics.selectionAsync().catch(() => {}); setDay(d); back(); }}
                      activeOpacity={0.85}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[styles.dayChipTop, on && styles.dayChipTextOn]}>Day {i + 1}</Text>
                      <Text style={[styles.dayChipSub, on && styles.dayChipTextOn]}>{shortDay(d)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </>
          )}
          <DayOption
            label={day !== today && day !== today - 1 && !(start != null && day >= start && day <= end) ? shortDay(day, true) : 'Pick a date'}
            sub="Any date on the calendar"
            icon="calendar-outline"
            on={day !== today && day !== today - 1 && !(start != null && day >= start && day <= end)}
            onPress={() => setPickingDate(true)}
          />
        </ScrollView>
      </View>
    );
  }

  return (
    <KeyboardSheet
      visible={visible}
      view={view}
      main={main}
      panel={panel}
      onClose={onClose}
      onBack={pickingDate ? () => setPickingDate(false) : back}
      // No "Done" bar on the number pad: iOS counts it as part of the
      // keyboard, so the sheet sat on top of it, a gap above the keys.
      focusMain={() => amountRef.current?.focus()}
    />
  );
}

function PanelHead({ title, sub, onBack }) {
  return (
    <View style={panelStyles.head}>
      <TouchableOpacity style={panelStyles.back} onPress={onBack} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={20} color={COLORS.primary} />
      </TouchableOpacity>
      <View style={panelStyles.headText}>
        <Text style={panelStyles.title}>{title}</Text>
        {!!sub && <Text style={panelStyles.sub} numberOfLines={1}>{sub}</Text>}
      </View>
    </View>
  );
}

function DayOption({ label, sub, on, onPress, icon }) {
  return (
    <TouchableOpacity style={[styles.option, on && styles.optionOn]} onPress={onPress} activeOpacity={0.8} accessibilityRole="radio" accessibilityState={{ selected: on }}>
      {icon && <Ionicons name={icon} size={18} color={on ? COLORS.accentDeep : COLORS.textSecondary} />}
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{label}</Text>
        {!!sub && <Text style={styles.optionSub}>{sub}</Text>}
      </View>
      <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_md,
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
    paddingLeft: 8,
    paddingRight: 6,
    minHeight: 52,
    borderRadius: SIZES.radius_lg,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  inputBoxActive: {
    borderColor: COLORS.accentDeep,
  },
  catBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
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
    backgroundColor: COLORS.white,
  },
  chipText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
    textAlignVertical: 'center',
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
  summary: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  summaryWarn: {
    color: '#B7421F',
  },
  error: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    includeFontPadding: false,
  },
  noteLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    alignSelf: 'flex-start',
    minHeight: 36,
    marginTop: SIZES.spacing_xs,
  },
  noteLinkText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  note: {
    marginTop: SIZES.spacing_sm,
    minHeight: 44,
    maxHeight: 90,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.cardBackground,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    minHeight: 56,
  },
  personName: {
    flex: 1,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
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
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.accentDeep,
  },
  calendar: {
    marginHorizontal: -SIZES.spacing_lg,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    padding: SIZES.spacing_md,
    marginBottom: SIZES.spacing_sm,
    borderRadius: SIZES.radius_lg,
    borderWidth: 1.5,
    borderColor: COLORS.borderLight,
  },
  optionOn: {
    borderColor: COLORS.accentDeep,
    backgroundColor: '#FDEFEA',
  },
  optionText: {
    flex: 1,
  },
  optionLabel: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  optionSub: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  daysTitle: {
    marginTop: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.xs,
    letterSpacing: 0.8,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  dayChips: {
    gap: SIZES.spacing_sm,
    paddingBottom: SIZES.spacing_md,
  },
  dayChip: {
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  dayChipOn: {
    backgroundColor: COLORS.accentDeep,
    borderColor: COLORS.accentDeep,
  },
  dayChipTop: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  dayChipSub: {
    fontSize: SIZES.xs,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  dayChipTextOn: {
    color: COLORS.white,
  },
});
