import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import KeyboardSheet from './KeyboardSheet';
import WhyDisabled from './WhyDisabled';
import { usePanelStyles } from './ChecklistWhoPanel';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import {
  createPoll,
  POLL_QUESTION_MAX,
  POLL_OPTION_MAX,
  POLL_MIN_OPTIONS,
  POLL_MAX_OPTIONS,
} from '../services/pollsService';
import { DAY_SLOTS, tripDays, dayToIso, weekdayOf, dateOf } from '../utils/itinerary';

/** Ideas for an empty poll: the question, and which saved places fill the options. */
const IDEAS = [
  { question: 'Where should we eat?', category: 'food', slot: 'evening', icon: 'restaurant-outline' },
  { question: 'What should we do?', category: 'activities', icon: 'walk-outline' },
  { question: 'Where should we stay?', category: 'stays', icon: 'bed-outline' },
];

const PLACE_ICONS = { food: 'restaurant-outline', stays: 'bed-outline', activities: 'walk-outline' };
const CATEGORY_OF = (c) => {
  const k = (c || '').toLowerCase();
  if (['food', 'restaurant', 'restaurants'].includes(k)) return 'food';
  if (['stay', 'stays', 'hotel', 'hotels'].includes(k)) return 'stays';
  return 'activities';
};
const iconFor = (place) => PLACE_ICONS[CATEGORY_OF(place.category)];
const CATEGORY_WORDS = { food: 'food', stays: 'stay', activities: 'activity' };

/** Closing time choices. Each returns an ISO time, or null for "when someone ends it". */
function closeChoices(now = new Date()) {
  const inHours = (h) => new Date(now.getTime() + h * 3600000);
  const tonight = new Date(now);
  tonight.setHours(22, 0, 0, 0);
  const choices = [
    { key: 'none', label: 'When it\'s ended', sub: 'Stays open until you end it', at: () => null },
    { key: '1h', label: 'In 1 hour', at: () => inHours(1).toISOString() },
    { key: '3h', label: 'In 3 hours', at: () => inHours(3).toISOString() },
  ];
  if (tonight.getTime() - now.getTime() > 3.5 * 3600000) {
    choices.push({ key: 'tonight', label: 'Tonight, 10pm', at: () => tonight.toISOString() });
  }
  choices.push({ key: '24h', label: 'In 24 hours', at: () => inHours(24).toISOString() });
  return choices;
}

let rowId = 0;
const textRow = (text = '') => ({ key: `r${(rowId += 1)}`, text });
const placeRow = (p) => ({ key: `p${p.id}`, text: p.placeName, place: p });
/** At least two rows, empty ones made up. */
const padRows = (rows) => (rows.length >= POLL_MIN_OPTIONS
  ? rows
  : [...rows, ...Array.from({ length: POLL_MIN_OPTIONS - rows.length }, () => textRow())]);

/**
 * "New poll": a sheet on the keyboard (like New item and Add expense), the
 * keyboard only once a box is tapped.
 *
 *  - Header: the title and "Start", always in view.
 *  - The question, with ideas while it's empty: one tap asks it and fills
 *    the options from the trip's saved places of that kind.
 *  - Options: typed, or picked from saved places (their own panel).
 *  - "Day and closing time": its own panel; the row shows what's set.
 *
 * `draft`: null (closed) or { day?, slot? } (from an itinerary slot, those
 * come pre-picked).
 *
 * @param {object} trip
 * @param {object[]} sortedDests
 * @param {(poll) => void} onCreated
 */
export default function PollComposer({ trip, sortedDests = [], draft, onClose, onCreated }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { height: screenH } = useWindowDimensions();
  const [view, setView] = useState('main'); // main | places | more
  const [question, setQuestion] = useState('');
  const [rows, setRows] = useState(() => padRows([]));
  const [day, setDay] = useState(null);
  const [slot, setSlot] = useState(null);
  const [closeKey, setCloseKey] = useState('none');
  const [focusCategory, setFocusCategory] = useState(null);
  // The box being typed in ('question' or a row's key): only it is outlined.
  const [focused, setFocused] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inputs = useRef({});
  const lastFocused = useRef('question');

  const days = useMemo(() => tripDays(trip, sortedDests), [trip, sortedDests]);
  const choices = useMemo(() => closeChoices(), [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!draft) return;
    setView('main');
    setQuestion('');
    setRows(padRows([]));
    setDay(draft.day ?? null);
    setSlot(draft.slot ?? null);
    setCloseKey('none');
    setFocusCategory(null);
    setFocused(null);
    setSaving(false);
    setError('');
    lastFocused.current = 'question';
  }, [draft]);

  // Every saved place on the trip; the idea's kind first.
  const allPlaces = useMemo(() => {
    const all = sortedDests.flatMap((d) => (d.places || []).map((p) => ({ ...p, destName: d.name })));
    if (!focusCategory) return all;
    return [
      ...all.filter((p) => CATEGORY_OF(p.category) === focusCategory),
      ...all.filter((p) => CATEGORY_OF(p.category) !== focusCategory),
    ];
  }, [sortedDests, focusCategory]);
  const countOf = (category) => allPlaces.filter((p) => CATEGORY_OF(p.category) === category).length;

  const filled = rows.filter((r) => r.place || r.text.trim());
  const canSave = !!question.trim() && question.length <= POLL_QUESTION_MAX
    && filled.length >= POLL_MIN_OPTIONS && !saving;
  const showIdeas = !question.trim() && filled.length === 0;
  // Why Start is grey, for a tap on it.
  let whyNotSave = null;
  if (!saving) {
    if (!question.trim()) whyNotSave = 'Write your question first';
    else if (question.length > POLL_QUESTION_MAX) whyNotSave = `Keep the question under ${POLL_QUESTION_MAX} characters`;
    else if (filled.length < POLL_MIN_OPTIONS) whyNotSave = `Add at least ${POLL_MIN_OPTIONS} options to vote on`;
  }

  const setRowText = (key, text) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, text } : r)));
    setError('');
  };
  const removeRow = (key) => setRows((prev) => padRows(prev.filter((r) => r.key !== key)));
  const addRow = () => setRows((prev) => (prev.length < POLL_MAX_OPTIONS ? [...prev, textRow()] : prev));

  // An idea: ask it, and fill the options with saved places of that kind.
  const applyIdea = (idea) => {
    Haptics.selectionAsync().catch(() => {});
    setQuestion(idea.question);
    setFocusCategory(idea.category);
    if (idea.slot && day != null && !slot) setSlot(idea.slot);
    const picks = allPlaces.filter((p) => CATEGORY_OF(p.category) === idea.category).slice(0, POLL_MAX_OPTIONS);
    if (picks.length) setRows(padRows(picks.map(placeRow)));
  };

  // Back from the saved-places panel: typed options stay, picked places follow.
  const applyPlaces = (ids) => {
    const byId = new Map(allPlaces.map((p) => [p.id, p]));
    setRows((prev) => {
      const typed = prev.filter((r) => !r.place && r.text.trim());
      const kept = prev.filter((r) => r.place && ids.includes(r.place.id));
      const keptIds = new Set(kept.map((r) => r.place.id));
      const added = ids.filter((id) => !keptIds.has(id)).map((id) => byId.get(id)).filter(Boolean).map(placeRow);
      return padRows([...typed, ...kept, ...added].slice(0, POLL_MAX_OPTIONS));
    });
    setView('main');
  };

  // "Any day · Open until ended", or what's been picked.
  const moreSummary = [
    day != null
      ? `${weekdayOf(day)} ${dateOf(day)}${slot ? `, ${DAY_SLOTS.find((x) => x.key === slot)?.label.toLowerCase() || ''}` : ''}`
      : days.length ? 'Any day' : null,
    closeKey === 'none' ? 'Open until ended' : `Closes ${choices.find((c) => c.key === closeKey)?.label.toLowerCase() || ''}`,
  ].filter(Boolean).join(' · ');

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      const poll = await createPoll(trip.id, {
        question: question.trim(),
        options: filled.map((r) => (r.place
          ? { tripPlaceId: r.place.id }
          : { text: r.text.trim().slice(0, POLL_OPTION_MAX) })),
        scheduledDate: day != null ? dayToIso(day) : null,
        slot: day != null ? slot : null,
        closesAt: choices.find((c) => c.key === closeKey)?.at() ?? null,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onCreated(poll);
    } catch (e) {
      setError(e?.message || 'Couldn\'t start the poll. Please try again.');
      setSaving(false);
    }
  };

  const focusProps = (key) => ({
    ref: (el) => { inputs.current[key] = el; },
    onFocus: () => { setFocused(key); lastFocused.current = key; },
    onBlur: () => setFocused((f) => (f === key ? null : f)),
  });

  // The form scrolls inside the room left above the keyboard.
  const bodyMax = Math.max(200, screenH - insets.top - 130 - Math.max(keyboardHeight, insets.bottom));
  const placesInPoll = rows.filter((r) => r.place).length;

  const main = (
    <View>
      <View style={styles.header}>
        <Text style={styles.title}>New poll</Text>
        <WhyDisabled reason={whyNotSave} label="Start poll" placement="below" align="right">
          <TouchableOpacity
            style={[styles.start, !canSave && styles.startOff]}
            onPress={save}
            disabled={!canSave}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Start poll"
            accessibilityState={{ disabled: !canSave }}
          >
            {saving
              ? <ActivityIndicator size="small" color={COLORS.white} />
              : <Text style={[styles.startText, !canSave && styles.startTextOff]}>Start</Text>}
          </TouchableOpacity>
        </WhyDisabled>
      </View>

      <ScrollView
        style={{ maxHeight: bodyMax }}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
      >
        <TextInput
          {...focusProps('question')}
          style={[styles.questionInput, focused === 'question' && styles.boxFocused]}
          value={question}
          onChangeText={(t) => { setQuestion(t); setError(''); }}
          placeholder="Ask the group…"
          placeholderTextColor={COLORS.textMuted}
          maxLength={POLL_QUESTION_MAX}
          multiline
          editable={!saving}
          accessibilityLabel="Question"
        />

        {/* Ideas: a short list under the empty question, like suggestions
            under a search box. Each one asks and fills in the options. */}
        {showIdeas && (
          <View style={styles.ideas}>
            {IDEAS.map((idea, i) => {
              const n = countOf(idea.category);
              return (
                <TouchableOpacity
                  key={idea.question}
                  style={[styles.idea, i > 0 && styles.ideaDivider]}
                  onPress={() => applyIdea(idea)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`${idea.question}${n ? `, adds your ${n} saved places` : ''}`}
                >
                  <Ionicons name={idea.icon} size={16} color={COLORS.primaryLight} />
                  <Text style={styles.ideaText} numberOfLines={1}>{idea.question}</Text>
                  {n > 0 && (
                    <Text style={styles.ideaSub} numberOfLines={1}>
                      {`${Math.min(n, POLL_MAX_OPTIONS)} saved ${CATEGORY_WORDS[idea.category]} ${Math.min(n, POLL_MAX_OPTIONS) === 1 ? 'place' : 'places'}`}
                    </Text>
                  )}
                  <Ionicons name="arrow-forward" size={14} color={COLORS.textLight} />
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <Text style={styles.label}>Options</Text>
        {rows.map((r, i) => (
          <View key={r.key} style={[styles.optionRow, focused === r.key && styles.boxFocused]}>
            {r.place ? (
              <View style={styles.placeOption}>
                <View style={styles.placeIcon}>
                  <Ionicons name={iconFor(r.place)} size={14} color={COLORS.primaryLight} />
                </View>
                <Text style={styles.placeName} numberOfLines={1}>{r.place.placeName}</Text>
              </View>
            ) : (
              <TextInput
                {...focusProps(r.key)}
                style={styles.optionInput}
                value={r.text}
                onChangeText={(t) => setRowText(r.key, t)}
                placeholder={`Option ${i + 1}`}
                placeholderTextColor={COLORS.textMuted}
                maxLength={POLL_OPTION_MAX}
                editable={!saving}
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => {
                  const next = rows[i + 1];
                  if (next && !next.place) inputs.current[next.key]?.focus();
                }}
                accessibilityLabel={`Option ${i + 1}`}
              />
            )}
            {(rows.length > POLL_MIN_OPTIONS || r.place || r.text) && (
              <TouchableOpacity
                onPress={() => removeRow(r.key)}
                hitSlop={8}
                style={styles.removeOption}
                accessibilityRole="button"
                accessibilityLabel={`Remove option ${i + 1}`}
              >
                <Ionicons name="close" size={16} color={COLORS.textMuted} />
              </TouchableOpacity>
            )}
          </View>
        ))}

        {/* Add a typed option, or pick from saved places. */}
        <View style={styles.addRow}>
          {rows.length < POLL_MAX_OPTIONS && (
            <TouchableOpacity style={styles.addButton} onPress={addRow} activeOpacity={0.7} accessibilityRole="button">
              <Ionicons name="add" size={16} color={COLORS.primary} />
              <Text style={styles.addText}>Add option</Text>
            </TouchableOpacity>
          )}
          {allPlaces.length > 0 && (
            <TouchableOpacity style={styles.addButton} onPress={() => setView('places')} activeOpacity={0.7} accessibilityRole="button">
              <Ionicons name="bookmark-outline" size={15} color={COLORS.primary} />
              <Text style={styles.addText}>
                {placesInPoll ? `Saved places (${placesInPoll})` : 'From saved places'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Day and closing time: their own panel, what's set shown here. */}
        <TouchableOpacity
          style={styles.moreRow}
          onPress={() => setView('more')}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Day and closing time: ${moreSummary}`}
        >
          <Ionicons name="time-outline" size={17} color={COLORS.primaryLight} />
          <View style={styles.moreText}>
            <Text style={styles.moreLabel}>{days.length ? 'Day and closing time' : 'Closing time'}</Text>
            <Text style={styles.moreSummary} numberOfLines={1}>{moreSummary}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
        </TouchableOpacity>

        {!!error && <Text style={styles.error}>{error}</Text>}
      </ScrollView>
    </View>
  );

  return (
    <KeyboardSheet
      visible={!!draft}
      view={view}
      main={main}
      panel={view === 'places' ? (
        <PlacesPanel
          places={allPlaces}
          picked={rows.filter((r) => r.place).map((r) => r.place.id)}
          room={POLL_MAX_OPTIONS - rows.filter((r) => !r.place && r.text.trim()).length}
          onBack={() => setView('main')}
          onDone={applyPlaces}
        />
      ) : view === 'more' ? (
        <MorePanel
          days={days}
          day={day}
          slot={slot}
          closeKey={closeKey}
          choices={choices}
          onBack={() => setView('main')}
          onDone={(v) => { setDay(v.day); setSlot(v.slot); setCloseKey(v.closeKey); setView('main'); }}
        />
      ) : null}
      onClose={() => !saving && onClose()}
      onBack={() => setView('main')}
      focusMain={() => inputs.current[lastFocused.current]?.focus()}
      opensWithKeyboard={false}
    />
  );
}

/** Saved places to vote on: tick up to `room` of them. */
function PlacesPanel({ places, picked, room, onBack, onDone }) {
  const panelStyles = usePanelStyles();
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [ids, setIds] = useState(picked);
  const full = ids.length >= room;
  const toggle = (id) => {
    Haptics.selectionAsync().catch(() => {});
    setIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < room ? [...prev, id] : prev));
  };
  return (
    <View style={styles.fill}>
      <View style={panelStyles.head}>
        <TouchableOpacity style={panelStyles.back} onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={20} color={COLORS.primary} />
        </TouchableOpacity>
        <View style={panelStyles.headText}>
          <Text style={panelStyles.title}>Saved places</Text>
          <Text style={panelStyles.sub}>{full ? `That's the most a poll can have` : `Pick up to ${room}`}</Text>
        </View>
      </View>
      <ScrollView style={styles.fill} keyboardShouldPersistTaps="always" showsVerticalScrollIndicator={false}>
        {places.map((p) => {
          const on = ids.includes(p.id);
          const off = !on && full;
          return (
            <TouchableOpacity
              key={p.id}
              style={[styles.pickRow, off && styles.pickRowOff]}
              onPress={() => toggle(p.id)}
              disabled={off}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: off }}
            >
              <View style={styles.placeIcon}>
                <Ionicons name={iconFor(p)} size={14} color={COLORS.primaryLight} />
              </View>
              <View style={styles.pickText}>
                <Text style={styles.pickName} numberOfLines={1}>{p.placeName}</Text>
                {!!p.destName && <Text style={styles.pickSub} numberOfLines={1}>{p.destName}</Text>}
              </View>
              <View style={[styles.check, on && styles.checkOn]}>
                {on && <Ionicons name="checkmark" size={14} color={COLORS.white} />}
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <TouchableOpacity style={panelStyles.button} onPress={() => onDone(ids)} activeOpacity={0.9} accessibilityRole="button">
        <Text style={panelStyles.buttonText}>Done</Text>
      </TouchableOpacity>
    </View>
  );
}

/** Which day the poll is for (and when in it), and when voting closes. */
function MorePanel({ days, day: day0, slot: slot0, closeKey: close0, choices, onBack, onDone }) {
  const panelStyles = usePanelStyles();
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [day, setDay] = useState(day0);
  const [slot, setSlot] = useState(slot0);
  const [closeKey, setCloseKey] = useState(close0);
  const pick = (fn) => { Haptics.selectionAsync().catch(() => {}); fn(); };
  return (
    <View style={styles.fill}>
      <View style={panelStyles.head}>
        <TouchableOpacity style={panelStyles.back} onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={20} color={COLORS.primary} />
        </TouchableOpacity>
        <View style={panelStyles.headText}>
          <Text style={panelStyles.title}>{days.length ? 'Day and closing time' : 'Closing time'}</Text>
          <Text style={panelStyles.sub}>Both optional</Text>
        </View>
      </View>
      <ScrollView style={styles.fill} keyboardShouldPersistTaps="always" showsVerticalScrollIndicator={false}>
        {days.length > 0 && (
          <>
            <Text style={styles.panelLabel}>For a day</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayRow} keyboardShouldPersistTaps="always">
              <DayTile top="Any" bottom="day" on={day == null} onPress={() => pick(() => { setDay(null); setSlot(null); })} />
              {days.map((d) => (
                <DayTile
                  key={d.day}
                  top={`Day ${d.index + 1}`}
                  bottom={`${weekdayOf(d.day)} ${dateOf(d.day)}`}
                  on={day === d.day}
                  onPress={() => pick(() => setDay(d.day))}
                />
              ))}
            </ScrollView>
            {day != null && (
              <View style={styles.slotRow}>
                {DAY_SLOTS.map((s) => {
                  const on = slot === s.key;
                  return (
                    <TouchableOpacity
                      key={s.key}
                      style={[styles.slot, on && styles.slotOn]}
                      onPress={() => pick(() => setSlot(on ? null : s.key))}
                      activeOpacity={0.8}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <Ionicons name={s.icon} size={15} color={on ? COLORS.white : COLORS.primaryLight} />
                      <Text style={[styles.slotText, on && styles.slotTextOn]}>{s.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </>
        )}

        <Text style={styles.panelLabel}>Voting closes</Text>
        {choices.map((c) => {
          const on = closeKey === c.key;
          return (
            <TouchableOpacity
              key={c.key}
              style={styles.radioRow}
              onPress={() => pick(() => setCloseKey(c.key))}
              activeOpacity={0.7}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
            >
              <View style={styles.pickText}>
                <Text style={[styles.pickName, on && styles.pickNameOn]}>{c.label}</Text>
                {!!c.sub && <Text style={styles.pickSub}>{c.sub}</Text>}
              </View>
              <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <TouchableOpacity
        style={panelStyles.button}
        onPress={() => onDone({ day, slot: day != null ? slot : null, closeKey })}
        activeOpacity={0.9}
        accessibilityRole="button"
      >
        <Text style={panelStyles.buttonText}>Done</Text>
      </TouchableOpacity>
    </View>
  );
}

function DayTile({ top, bottom, on, onPress }) {
  const styles = useStyles();
  return (
    <TouchableOpacity
      style={[styles.dayTile, on && styles.dayTileOn]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
    >
      <Text style={[styles.dayTileTop, on && styles.dayTileTextOn]}>{top}</Text>
      <Text style={[styles.dayTileBottom, on && styles.dayTileTextOn]}>{bottom}</Text>
    </TouchableOpacity>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  fill: {
    flex: 1,
  },
  header: {
    zIndex: 2, // the Start button's "why" bubble drops over the form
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
  start: {
    minWidth: 76,
    height: 36,
    paddingHorizontal: SIZES.spacing_base,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accentDeep,
    justifyContent: 'center',
    alignItems: 'center',
  },
  startOff: {
    backgroundColor: COLORS.cardBackground,
  },
  startText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  startTextOff: {
    color: COLORS.textMuted,
  },
  questionInput: {
    minHeight: 52,
    maxHeight: 96,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_lg,
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: 14,
    paddingBottom: 14,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  boxFocused: {
    borderColor: COLORS.accentDeep,
  },
  // Ideas: a soft list under the question.
  ideas: {
    marginTop: SIZES.spacing_sm,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.cardBackground,
    overflow: 'hidden',
  },
  idea: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    minHeight: 46,
    paddingHorizontal: SIZES.spacing_md,
  },
  ideaDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  ideaText: {
    flexShrink: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  ideaSub: {
    flex: 1,
    textAlign: 'right',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  label: {
    marginTop: SIZES.spacing_base,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SIZES.spacing_sm,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
    minHeight: 48,
  },
  optionInput: {
    flex: 1,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: 12,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  placeOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
  },
  placeIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeName: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  removeOption: {
    paddingHorizontal: SIZES.spacing_md,
    alignSelf: 'stretch',
    justifyContent: 'center',
  },
  addRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.spacing_lg,
    paddingVertical: SIZES.spacing_xs,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: SIZES.spacing_xs,
  },
  addText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  moreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  moreText: {
    flex: 1,
  },
  moreLabel: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  moreSummary: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  error: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.error,
    includeFontPadding: false,
  },
  // Panels
  panelLabel: {
    marginTop: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_sm,
    fontSize: 11,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderLight,
  },
  pickRowOff: {
    opacity: 0.4,
  },
  pickText: {
    flex: 1,
  },
  pickName: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  pickNameOn: {
    fontFamily: 'Poppins_600SemiBold',
  },
  pickSub: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkOn: {
    borderColor: COLORS.accentDeep,
    backgroundColor: COLORS.accentDeep,
  },
  dayRow: {
    gap: SIZES.spacing_sm,
    paddingBottom: SIZES.spacing_xs,
  },
  dayTile: {
    width: 64,
    paddingVertical: SIZES.spacing_sm,
    borderRadius: SIZES.radius_md,
    borderWidth: 1.5,
    borderColor: COLORS.borderLight,
    alignItems: 'center',
  },
  dayTileOn: {
    borderColor: COLORS.accentDeep,
    backgroundColor: COLORS.accentDeep,
  },
  dayTileTop: {
    fontSize: 11,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  dayTileBottom: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  dayTileTextOn: {
    color: COLORS.white,
  },
  slotRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_sm,
  },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
    borderRadius: SIZES.radius_md,
    borderWidth: 1.5,
    borderColor: COLORS.borderLight,
  },
  slotOn: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryFill,
  },
  slotText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  slotTextOn: {
    color: COLORS.white,
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderLight,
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
}));
