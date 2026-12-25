import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  ScrollView,
  Dimensions,
  Linking,
  AppState,
  Platform,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import SheetModal from './SheetModal';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeInUp, FadeOut } from 'react-native-reanimated';
import { ArrivalGlow, useLiveArrivals, SaveLabel, useSaveConfirm, useShake } from './Motion';
import { useCountUp, BudgetBar, CategoryBar, INTRO_MS } from './BudgetMotion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { formatMoney, groupDigits, formatAmountInput } from '../utils/money';
import {
  getExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
  setTripBudget,
  getStoredUser,
  peekExpenses,
  getBalances,
  peekBalances,
  settleUp,
  deleteSettlement,
} from '../services';
import { showAlert, AppDialogHost } from './AppDialog';
import { setCache, CacheKeys } from '../services/cache';
import { formatDay, dayCount } from '../utils/tripDates';
import AmountField from './AmountField';
import ExpenseAddSheet from './ExpenseAddSheet';
import { EXPENSE_CATEGORIES } from '../utils/expenseCategories';
import { isoToDay, todayDay } from './DateRangeCalendar';
import { BudgetSkeleton } from './skeletons';
import { useOnReconnect } from '../hooks/useNetwork';
import UpiIdSheet from './UpiIdSheet';
import { isRupee, upiPayLink } from '../utils/upi';

const firstName = (name) => (name || 'Traveller').trim().split(/\s+/)[0];

const CATEGORY_BY_KEY = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.key, c]));

// "Where it's going" lists the biggest few; the rest behind "+N more".
const CATEGORIES_SHOWN = 3;
// Expenses: the newest few, the rest behind "Show N more" (all of them while
// filtered, which already makes the list short).
const EXPENSES_SHOWN = 10;

/** Same currency list as the website. */
const CURRENCIES = ['₹', '$', '€', '£', '¥', 'A$', 'S$', 'AED', 'THB฿'];


function dayHeading(iso) {
  const day = isoToDay(iso);
  const today = todayDay();
  if (day === today) return 'Today';
  if (day === today - 1) return 'Yesterday';
  return formatDay(new Date(iso), true);
}

/**
 * Small sheet for the trip's total budget + currency (owners and editors).
 */
function BudgetSheet({ visible, totalBudget, currency, onClose, onSave }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState('');
  const [cur, setCur] = useState('₹');
  const [saving, setSaving] = useState(false);
  const [saved, confirmSaved] = useSaveConfirm(); // "✓ Saved", then close
  const [amountShake, shakeAmount] = useShake();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setAmount(totalBudget ? groupDigits(Math.round(totalBudget), currency || '₹') : '');
    setCur(currency || '₹');
    setError('');
    setSaving(false);
  }, [visible, totalBudget, currency]);

  const save = async () => {
    const value = Number(amount.replace(/,/g, ''));
    if (!Number.isFinite(value) || value <= 0) {
      setError('Enter a budget greater than zero.');
      shakeAmount();
      return;
    }
    setSaving(true);
    try {
      await onSave({ totalBudget: value, currency: cur });
      confirmSaved(() => { setSaving(false); onClose(); });
    } catch (e) {
      setError(e?.message || 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} style={styles.backdrop} keyboardBehavior="padding">
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + SIZES.spacing_base }]}>
        <View style={styles.grabber} />
        <Text style={styles.sheetTitle}>Trip budget</Text>
        <Animated.View style={amountShake}>
          <AmountField
            style={styles.amountRow}
            value={amount}
            currency={cur}
            onChange={setAmount}
            decimals={false}
            autoFocus
            accessibilityLabel="Total budget"
          />
        </Animated.View>
        <View style={styles.currencyRow}>
          {CURRENCIES.map((c) => {
            const active = c === cur;
            return (
              <TouchableOpacity
                key={c}
                style={[styles.currencyChip, active && styles.currencyChipActive]}
                onPress={() => {
                  setCur(c);
                  // Rupees group 1,00,000; others 100,000.
                  setAmount((a) => formatAmountInput(a, c));
                }}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.currencyText, active && styles.currencyTextActive]}>{c}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {!!error && <Text style={styles.error}>{error}</Text>}
        <View style={styles.sheetFooter}>
          <TouchableOpacity style={styles.secondaryButton} onPress={onClose} activeOpacity={0.85}>
            <Text style={styles.secondaryButtonText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryButton, saving && !saved && { opacity: 0.6 }, saved && { backgroundColor: COLORS.success }]}
            onPress={save}
            disabled={saving || saved}
            activeOpacity={0.9}
          >
            <SaveLabel saving={saving} saved={saved} label="Save budget" textStyle={styles.primaryButtonText} />
          </TouchableOpacity>
        </View>
      </View>
    </SheetModal>
  );
}

/**
 * An expense you can't change, read-only: the full detail the list row leaves
 * out (category, date, who shares it and how much, notes), and why it can't
 * be edited.
 */
function ExpenseDetailsSheet({ expense, currency, payer, shares, note, onClose }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const e = expense;
  const c = e ? CATEGORY_BY_KEY[e.category] || CATEGORY_BY_KEY.other : null;
  return (
    <SheetModal visible={!!e} onRequestClose={onClose} style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      {e && (
        <View
          style={[
            styles.sheet,
            { maxHeight: Dimensions.get('window').height * 0.85, paddingBottom: insets.bottom + SIZES.spacing_base },
          ]}
        >
          <View style={styles.grabber} />
          <View style={styles.sheetHeaderRow}>
            <Text style={styles.sheetTitle} numberOfLines={1}>{e.title}</Text>
            <TouchableOpacity
              style={styles.sheetClose}
              onPress={onClose}
              accessibilityLabel="Close"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close" size={20} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>
          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.detailAmount}>{formatMoney(e.amount, currency)}</Text>
            <View style={styles.detailMetaRow}>
              <View style={[styles.detailCategory, { backgroundColor: c.tint }]}>
                <Ionicons name={c.icon} size={13} color={c.color} />
                <Text style={styles.detailCategoryText}>{c.label}</Text>
              </View>
              <Text style={styles.detailMeta}>{`${dayHeading(e.date)} · ${payer} paid`}</Text>
            </View>

            {shares.length > 1 && (
              <>
                <Text style={styles.detailLabel}>Split</Text>
                {shares.map((x) => (
                  <View key={x.userId} style={styles.detailShareRow}>
                    <Text style={styles.detailShareName}>{x.name}</Text>
                    <Text style={styles.detailShareAmount}>{formatMoney(x.amount, currency)}</Text>
                  </View>
                ))}
              </>
            )}

            {!!e.notes && (
              <>
                <Text style={styles.detailLabel}>Notes</Text>
                <Text style={styles.detailNotes}>{e.notes}</Text>
              </>
            )}

            <View style={styles.detailNote}>
              <Ionicons name="lock-closed-outline" size={15} color={COLORS.textSecondary} />
              <Text style={styles.detailNoteText}>{note}</Text>
            </View>
          </ScrollView>
        </View>
      )}
      <AppDialogHost />
    </SheetModal>
  );
}

/** Every payment on the trip, in a sheet (opened from a folded Balances card). */
function TransfersSheet({ visible, transfers, renderTransfer, onClose }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <SheetModal visible={visible} onRequestClose={onClose} style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View
        style={[
          styles.sheet,
          { maxHeight: Dimensions.get('window').height * 0.85, paddingBottom: insets.bottom + SIZES.spacing_base },
        ]}
      >
        <View style={styles.grabber} />
        <View style={styles.sheetHeaderRow}>
          <Text style={styles.sheetTitle}>All payments</Text>
          <TouchableOpacity
            style={styles.sheetClose}
            onPress={onClose}
            accessibilityLabel="Close"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="close" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>
        <Text style={styles.sheetSubtitle}>
          {transfers.length} payments settle everyone up.
        </Text>
        <ScrollView showsVerticalScrollIndicator={false}>
          {transfers.map(renderTransfer)}
        </ScrollView>
      </View>
      <AppDialogHost />
    </SheetModal>
  );
}

/**
 * Budget tab of the trip screen: spent vs budget, category breakdown and the
 * expense list. Renders section cards for the trip sheet's grey canvas.
 *
 * @param {object} trip  trip from GET /Trips/{id} (totalBudget, currency, members, ...)
 * @param {boolean} canEdit  owners and editors can add expenses
 * @param {(b: { totalBudget, currency }) => void} onBudgetSaved
 * @param {boolean} [openBudgetSheet]  open the budget sheet on arrival (owners)
 * @param {() => void} [onBudgetSheetOpened]  called once it has been opened
 * @param {object|boolean} [openExpenseSheet]  open a new expense (the floating +;
 *   { cx, cy, r } where it is, so the sheet pours out of it)
 * @param {() => void} [onExpenseSheetOpened]  called once it has been opened
 * @param {(y: number) => void} [onRevealY]  scroll the page so this y (in the tab) is in view
 * @param {{ id: string, key: any }|null} [focusExpense]  a notification's expense:
 *   show it (filters off, the whole list), scroll to it and let it glow
 * @param {(windowY: number) => void} [onRevealWindowY]  scroll the page so this
 *   window y comes to the top
 */
export default function BudgetTab({
  trip, canEdit, onBudgetSaved, openBudgetSheet, onBudgetSheetOpened,
  openExpenseSheet, onExpenseSheetOpened, onRevealY, liveKey = 0,
  playIntro = false, onIntroPlayed, focusExpense = null, onRevealWindowY,
}) {
  const styles = useStyles();
  const { colors: COLORS, isDark } = useTheme();
  // Opening the tab for the first time on this visit to the trip (the trip
  // page keeps track): the total counts up and the bars fill. Fixed for this
  // mount, so it doesn't stop halfway when the page is told it has played.
  const intro = useRef(playIntro).current;
  // As last loaded for this trip, at once (switching tabs is instant); the
  // fresh copy loads behind it.
  const [expenses, setExpenses] = useState(() => peekExpenses(trip.id) || []);
  // Expenses a friend just added (live): they glow once.
  const freshExpenses = useLiveArrivals(expenses, liveKey);
  const [status, setStatus] = useState(() => (peekExpenses(trip.id) ? 'ready' : 'loading')); // loading | ready | error
  // What you see is what the next visit starts from (your own edits too).
  useEffect(() => {
    // Not ones still saving: if the app closes first, they were never saved.
    if (status === 'ready') setCache(CacheKeys.expenses(trip.id), expenses.filter((e) => !e.pending));
  }, [status, expenses, trip.id]);
  const [myUserId, setMyUserId] = useState(null);
  // Who owes whom (from the server, so every screen agrees). Null until loaded.
  const [balances, setBalances] = useState(() => peekBalances(trip.id) || null);
  useEffect(() => {
    if (balances) setCache(CacheKeys.balances(trip.id), balances);
  }, [balances, trip.id]);
  // The expense sheet: { expense: null } adds (stays open for the next),
  // { expense } edits.
  const [sheet, setSheet] = useState(null);
  // An expense you can't change, shown read-only.
  const [viewing, setViewing] = useState(null);
  const [budgetOpen, setBudgetOpen] = useState(false);

  const role = (trip.myRole || '').toLowerCase();
  const isOwner = role === 'owner';
  const currency = trip.currency || '₹';
  const budget = trip.totalBudget || 0;
  const members = useMemo(
    () => (trip.members || []).filter((m) => m.userId).map((m) => ({ userId: m.userId, name: m.name, photoUrl: m.photoUrl })),
    [trip.members]
  );

  // Quietly: when it can't load, the saved copy (or nothing) stays.
  const loadBalances = useCallback(async () => {
    try {
      setBalances(await getBalances(trip.id));
    } catch {}
  }, [trip.id]);

  const load = useCallback(async () => {
    loadBalances();
    try {
      const data = await getExpenses(trip.id);
      // Rows keep the key they were added with (no second slide-in).
      setExpenses((prev) => {
        const keys = new Map(prev.filter((e) => e.clientKey).map((e) => [e.id, e.clientKey]));
        return keys.size ? data.map((e) => (keys.has(e.id) ? { ...e, clientKey: keys.get(e.id) } : e)) : data;
      });
      setStatus('ready');
    } catch (e) {
      // Offline or the server didn't answer: keep showing the saved copy if
      // there is one; only show the error when there's nothing to show.
      setStatus(peekExpenses(trip.id) ? 'ready' : 'error');
    }
  }, [trip.id, loadBalances]);
  // Back online: reload what may have failed.
  useOnReconnect(load);

  useEffect(() => {
    if (!peekExpenses(trip.id)) setStatus('loading');
    load();
    getStoredUser().then((u) => setMyUserId(u?.id || null));
  }, [load]);

  // A friend changed the trip (live update): reload quietly.
  useEffect(() => {
    if (liveKey) load();
  }, [liveKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Arriving from the Overview "Set budget" card opens the sheet straight away.
  useEffect(() => {
    if (!openBudgetSheet) return;
    if (canEdit) setBudgetOpen(true);
    onBudgetSheetOpened?.();
  }, [openBudgetSheet, canEdit, onBudgetSheetOpened]);

  // The screen's floating + (always in reach, however long the page): a new
  // expense.
  useEffect(() => {
    if (!openExpenseSheet) return;
    if (canEdit) setSheet({ expense: null });
    onExpenseSheetOpened?.();
  }, [openExpenseSheet, canEdit, onExpenseSheetOpened]);

  // Owners can change any expense; editors the ones they paid or added
  // (backend rule). Older expenses don't know who added them: payer only.
  const canChange = (expense) =>
    isOwner || (canEdit && !!myUserId && (expense.paidByMemberId === myUserId || expense.createdByUserId === myUserId));

  // Saving is instant: the list shows the change at once ("Saving…" on the
  // row), while the server catches up (it can take a few seconds, more when
  // it's been asleep). If it fails, the change is undone and you're told.
  // The sheet closes straight away, for a new one or an edit.
  const saveExpense = (draft) => {
    const editing = sheet?.expense;
    if (editing) {
      setSheet(null);
      const before = editing;
      // The server works out the shares again; until then count from the draft.
      setExpenses((prev) => prev.map((e) => (e.id === before.id ? { ...e, ...draft, shares: undefined, pending: true } : e)));
      updateExpense(trip.id, before.id, draft)
        .then((updated) => {
          setExpenses((prev) => prev.map((e) => (e.id === before.id ? { ...before, ...updated } : e)));
          loadBalances();
        })
        .catch((err) => {
          setExpenses((prev) => prev.map((e) => (e.id === before.id ? before : e)));
          showAlert(`Couldn't save "${draft.title}"`, err?.message || 'Check your connection and try again.');
        });
      return;
    }
    setSheet(null);
    const tempId = `pending-${Date.now()}`;
    const now = new Date().toISOString();
    markJustAdded(tempId);
    setExpenses((prev) => [...prev, { ...draft, id: tempId, clientKey: tempId, createdByUserId: myUserId, createdAt: now, updatedAt: now, pending: true }]);
    createExpense(trip.id, draft)
      .then((created) => {
        // A live reload may already have brought it in: never twice. It keeps
        // the key it was added with, so the row doesn't slide in again.
        setExpenses((prev) => [...prev.filter((e) => e.id !== tempId && e.id !== created.id), { ...created, clientKey: tempId }]);
        loadBalances();
      })
      .catch((err) => {
        setExpenses((prev) => prev.filter((e) => e.id !== tempId));
        showAlert(`Couldn't add "${draft.title}"`, err?.message || 'Check your connection and add it again.');
      });
  };

  // A row you just added: it slides in and glows once.
  const [justAdded, setJustAdded] = useState(() => new Set());
  const markJustAdded = (key) => {
    setJustAdded((prev) => new Set(prev).add(key));
    setTimeout(() => setJustAdded((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    }), 1500);
  };
  // Deleting: the row is drawn once with its fade-out, then taken away.
  const [removing, setRemoving] = useState(null);
  useEffect(() => {
    if (removing) setExpenses((prev) => prev.filter((e) => e.id !== removing.id));
  }, [removing]);

  const removeExpense = () => deleteNow(sheet?.expense);
  const deleteNow = (editing) => {
    if (!editing) return;
    setSheet(null);
    setRemoving(editing);
    deleteExpense(trip.id, editing.id)
      .then(() => loadBalances())
      .catch((err) => {
        // Put it back where it was.
        setExpenses((prev) => (prev.some((e) => e.id === editing.id) ? prev : [...prev, editing]));
        showAlert(`Couldn't delete "${editing.title}"`, err?.message || 'Check your connection and try again.');
      });
  };

  // Holding an expense: what you can do with it, from a menu.
  const expenseMenu = (e) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const amount = formatMoney(e.amount, currency);
    if (!canChange(e)) {
      showAlert(e.title, `${amount} · ${payerLabel(e)} paid`, [
        { text: 'View details', icon: 'eye-outline', onPress: () => setViewing(e) },
        { text: 'Cancel', style: 'cancel' },
      ], { sheet: true });
      return;
    }
    showAlert(e.title, `${amount} · ${payerLabel(e)} paid`, [
      { text: 'Edit expense', onPress: () => setSheet({ expense: e }) },
      {
        text: 'Delete expense',
        style: 'destructive',
        onPress: () => showAlert('Delete expense?', `"${e.title}" will be removed.`, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => deleteNow(e) },
        ]),
      },
      { text: 'Cancel', style: 'cancel' },
    ], { sheet: true });
  };

  // ── Settling up ────────────────────────────────────────────────────────
  const people = balances?.people || [];
  const personName = (id) =>
    id === myUserId ? 'You' : firstName(people.find((p) => p.userId === id)?.name || members.find((m) => m.userId === id)?.name);
  // Either person in a payment can mark it paid; the owner can mark any.
  const canSettle = (t) => isOwner || t.fromUserId === myUserId || t.toUserId === myUserId;
  const isMine = (t) => t.fromUserId === myUserId || t.toUserId === myUserId;
  const [allPaymentsOpen, setAllPaymentsOpen] = useState(false);
  const [showAllCategories, setShowAllCategories] = useState(false);
  // Tapping a category in "Where it's going" shows only its expenses.
  const [categoryFilter, setCategoryFilter] = useState(null);
  // "Paid by me" chip on the Expenses card (group trips).
  const [paidByMe, setPaidByMe] = useState(false);
  const [showAllExpenses, setShowAllExpenses] = useState(false);

  // A notification's expense: filters off and the whole list, then (once it's
  // drawn) scroll to it and it glows.
  const expenseRowRefs = useRef(new Map());
  const [flashExpenseId, setFlashExpenseId] = useState(null);
  useEffect(() => {
    if (!focusExpense?.id) return undefined;
    setCategoryFilter(null);
    setPaidByMe(false);
    setShowAllExpenses(true);
    const timers = [];
    const go = (tries) => {
      const node = expenseRowRefs.current.get(focusExpense.id);
      if (!node?.measureInWindow) {
        // Not loaded / drawn yet: try a little later.
        if (tries > 0) timers.push(setTimeout(() => go(tries - 1), 300));
        return;
      }
      node.measureInWindow((x, y) => {
        onRevealWindowY?.(y);
        setFlashExpenseId(focusExpense.id);
        timers.push(setTimeout(() => setFlashExpenseId(null), 1600));
      });
    };
    timers.push(setTimeout(() => go(10), 350));
    return () => timers.forEach(clearTimeout);
  }, [focusExpense?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Where the Expenses card sits, so picking a category can bring it into view.
  const expensesY = React.useRef(0);
  // Only yours on the card; everyone else's fold into one row that opens
  // them all in a sheet (a 20-person trip can have up to 19).
  const transfers = balances?.transfers || [];
  const myTransfers = transfers.filter(isMine);
  const sortedTransfers = [...myTransfers, ...transfers.filter((t) => !isMine(t))];
  const shownTransfers = myTransfers;
  const foldedCount = transfers.length - shownTransfers.length;

  const renderTransfer = (t) => {
    const from = personName(t.fromUserId);
    const to = personName(t.toUserId);
    return (
      <View key={`${t.fromUserId}-${t.toUserId}`} style={styles.transferRow}>
        <Text style={styles.transferText} numberOfLines={2}>
          <Text style={styles.transferName}>{from}</Text>
          {from === 'You' ? ' pay ' : ' pays '}
          <Text style={styles.transferName}>{to === 'You' ? 'you' : to}</Text>
        </Text>
        <Text style={styles.transferAmount}>{formatMoney(t.amount, currency)}</Text>
        {canSettle(t) && (
          <TouchableOpacity
            style={styles.settleButton}
            onPress={() => confirmSettle(t)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`Mark ${formatMoney(t.amount, currency)} from ${from} to ${to} as paid`}
          >
            <Text style={styles.settleButtonText}>Settle</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const markPaid = async (t) => {
    try {
      setBalances(await settleUp(trip.id, t));
    } catch (e) {
      showAlert("Couldn't save that", e?.message || 'Please try again.');
    }
  };

  // ── Paying with UPI ──
  // Rupee trips, when you're the one paying: your UPI app opens with the
  // friend, amount and a note filled in. Wayraa can't see whether it went
  // through (only the banks can), so when you come back we always ask, and
  // only "Yes" marks it paid.
  const payee = (t) => people.find((p) => p.userId === t.toUserId);
  const canPayWithUpi = (t) => Platform.OS !== 'web' && isRupee(currency) && t.fromUserId === myUserId;
  // The payment waiting for an answer, and whether the app has been left for
  // the UPI app yet (so the question waits until you're back).
  const upiPending = useRef(null);
  const [upiSheetOpen, setUpiSheetOpen] = useState(false);

  const askUpiResult = (t) => {
    const to = personName(t.toUserId);
    showAlert(
      'Did the payment go through?',
      `${formatMoney(t.amount, currency)} to ${to}. If you're not sure, check your UPI app. Mark it paid only once the money has gone.`,
      [
        { text: 'Not yet', style: 'cancel', icon: 'close-outline' },
        { text: 'Yes, mark paid', icon: 'checkmark-done-outline', onPress: () => markPaid(t) },
      ]
    );
  };
  const askUpiResultRef = useRef(askUpiResult);
  askUpiResultRef.current = askUpiResult;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const pending = upiPending.current;
      if (!pending) return;
      if (state !== 'active') { pending.left = true; return; }
      if (!pending.left) return;
      upiPending.current = null;
      askUpiResultRef.current(pending.t);
    });
    return () => sub.remove();
  }, []);

  const payWithUpi = async (t, person) => {
    const url = upiPayLink({
      upiId: person.upiId,
      name: person.name,
      amount: t.amount,
      note: trip.name ? `Wayraa: ${trip.name}` : 'Wayraa trip',
    });
    upiPending.current = { t, left: false };
    try {
      await Linking.openURL(url);
    } catch {
      upiPending.current = null;
      showAlert(
        'No UPI app found',
        `Pay ${person.upiId} from any UPI app, then come back and mark it paid.`,
        [
          { text: 'Copy UPI ID', icon: 'copy-outline', onPress: () => Clipboard.setStringAsync(person.upiId).catch(() => {}) },
          { text: 'OK', style: 'cancel' },
        ]
      );
    }
  };

  const confirmSettle = (t) => {
    const from = personName(t.fromUserId);
    const to = personName(t.toUserId);
    const toPerson = payee(t);
    if (canPayWithUpi(t) && toPerson?.upiId) {
      showAlert(
        `Pay ${to}`,
        `${formatMoney(t.amount, currency)} to ${toPerson.upiId}. Your UPI app opens with it filled in.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Already paid', icon: 'checkmark-done-outline', onPress: () => markPaid(t) },
          { text: 'Pay with UPI', icon: 'phone-portrait-outline', onPress: () => payWithUpi(t, toPerson) },
        ]
      );
      return;
    }
    const upiTip = canPayWithUpi(t)
      ? `\n\nTo pay with UPI from here, ask ${to} to add their UPI ID in Settings.`
      : '';
    showAlert(
      'Mark as paid?',
      `${from} paid ${to === 'You' ? 'you' : to} ${formatMoney(t.amount, currency)}.${upiTip}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Mark paid', onPress: () => markPaid(t) },
      ]
    );
  };

  const confirmUndoSettlement = (s) => {
    showAlert(
      'Undo this repayment?',
      `${personName(s.fromUserId)} paid ${personName(s.toUserId)} ${formatMoney(s.amount, currency)}. Removing it puts the amount back in the balances.`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Undo',
          style: 'destructive',
          onPress: async () => {
            try {
              setBalances(await deleteSettlement(trip.id, s.id));
            } catch (e) {
              showAlert("Couldn't undo that", e?.message || 'Please try again.');
            }
          },
        },
      ]
    );
  };

  const saveBudget = async (value) => {
    const res = await setTripBudget(trip.id, value);
    onBudgetSaved?.({ totalBudget: res.totalBudget ?? value.totalBudget, currency: res.currency || value.currency });
    // The sheet shows "✓ Saved" and closes itself.
  };

  // ── Numbers ────────────────────────────────────────────────────────────
  const spent = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const ratio = budget > 0 ? spent / budget : 0;
  const left = budget - spent;
  const days = dayCount(trip.startDate, trip.endDate);
  // Split trips: what's yours, not the average.
  const isGroup = members.length > 1 || people.length > 1;
  const me = people.find((p) => p.userId === myUserId);
  // "You" or the payer's first name.
  const payerLabel = (e) => (e.paidByMemberId === myUserId ? 'You' : firstName(e.paidByName || 'Someone'));
  // Who shares an expense and how much each, for its details.
  const sharesOf = (e) => {
    if (!e) return [];
    const list = Array.isArray(e.shares)
      ? e.shares.filter((x) => Number(x.amount) > 0).map((x) => ({ userId: x.userId, amount: Number(x.amount) }))
      : (e.splitWith?.length ? e.splitWith : members.map((m) => m.userId))
        .map((id, _, all) => ({ userId: id, amount: (Number(e.amount) || 0) / all.length }));
    return list
      .map((x) => ({ ...x, name: personName(x.userId) }))
      .sort((a, b) => (a.name === 'You' ? -1 : b.name === 'You' ? 1 : 0));
  };
  // Why you can't change it (the backend rule: owners any, editors their own).
  const readOnlyNote = (e) => (!canEdit
    ? "You're viewing this trip, so you can't change its expenses."
    : `You can't edit this because you didn't pay for it. Only ${e ? firstName(e.paidByName || 'the payer') : 'the payer'} or the trip owner can change it.`);
  // How your balance comes about, under it: what you paid against your share
  // of everything (and any paying back), so "you owe ₹X" adds up. From the
  // expenses here, so it matches the list (the server folds paybacks into
  // paid/share).
  const myMath = (() => {
    if (!me || !myUserId) return null;
    let paid = 0;
    let share = 0;
    for (const e of expenses) {
      if (e.paidByMemberId === myUserId) paid += Number(e.amount) || 0;
      share += sharesOf(e).find((x) => x.userId === myUserId)?.amount || 0;
    }
    let sentBack = 0;
    let gotBack = 0;
    for (const s of balances?.settlements || []) {
      if (s.fromUserId === myUserId) sentBack += Number(s.amount) || 0;
      if (s.toUserId === myUserId) gotBack += Number(s.amount) || 0;
    }
    if (share < 0.5 && paid < 0.5) return null;
    // [label, amount]: the amounts are drawn bold.
    const yourShare = ['your share', share];
    const youPaid = ['you paid', paid];
    // The bigger side first: "You paid ₹72,436 · your share ₹20,687".
    const parts = paid > share ? [youPaid, yourShare] : [yourShare, youPaid];
    if (sentBack >= 0.5) parts.push(['you paid back', sentBack]);
    if (gotBack >= 0.5) parts.push(['paid back to you', gotBack]);
    parts[0] = [parts[0][0].charAt(0).toUpperCase() + parts[0][0].slice(1), parts[0][1]];
    return parts.map(([label, v]) => ({ label, amount: formatMoney(Math.round(v), currency) }));
  })();
  // How many people share it ("split 8 ways").
  const splitCount = (e) => (Array.isArray(e.shares)
    ? e.shares.filter((x) => Number(x.amount) > 0).length
    : (e.splitWith?.length || members.length));

  // The "a day" tile. Never "spent ÷ days so far": things booked ahead (a
  // hotel for the whole stay) would make day 1 look huge. Instead:
  //  - a budget with money left (before or during the trip): what's left ÷
  //    the days still to come (all of them before it starts), so bookings
  //    count as budget already used;
  //  - otherwise (over budget, no budget, trip over): everything spent ÷ all
  //    the trip's days, bookings spread over the stay they cover.
  const startDay = isoToDay(trip.startDate);
  const endDay = isoToDay(trip.endDate);
  const today = todayDay();
  const daysToGo = days && endDay != null && today <= endDay
    ? Math.min(days, endDay - Math.max(today, startDay) + 1)
    : 0;
  const perDayText = !days ? null
    : budget > 0 && left > 0 && daysToGo > 0
      ? `${formatMoney(left / daysToGo, currency)} a day ${today < startDay
        ? 'for the trip'
        : `for ${daysToGo} more ${daysToGo === 1 ? 'day' : 'days'}`}`
      : spent > 0
        ? `${formatMoney(spent / days, currency)} a day${budget > 0 ? ` (budget ${formatMoney(budget / days, currency)})` : ''}`
        : null;
  // One line under the bar: how it's going, then the daily figure.
  const budgetLine = [
    budget > 0 ? (left >= 0 ? `${formatMoney(left, currency)} left` : `${formatMoney(-left, currency)} over`) : null,
    perDayText,
  ].filter(Boolean).join(' · ');

  const byCategory = EXPENSE_CATEGORIES
    .map((c) => ({
      ...c,
      total: expenses.filter((e) => (CATEGORY_BY_KEY[e.category] ? e.category : 'other') === c.key)
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total);

  // Newest day first; within a day, newest first. Repayments sit among the
  // expenses on the day they were made.
  const categoryOf = (e) => (CATEGORY_BY_KEY[e.category] ? e.category : 'other');
  // The filter only counts while that category still has expenses (one may
  // have been edited or deleted since).
  const activeFilter = byCategory.length > 1 && byCategory.some((c) => c.key === categoryFilter)
    ? CATEGORY_BY_KEY[categoryFilter]
    : null;
  const canFilterMine = isGroup && !!myUserId;
  const mineOnly = paidByMe && canFilterMine;
  const filtering = !!activeFilter || mineOnly;
  const rows = [
    ...expenses.filter((e) => (!activeFilter || categoryOf(e) === activeFilter.key)
      && (!mineOnly || e.paidByMemberId === myUserId)),
    // Repayments aren't spending (no category, not "paid for"): hidden while filtering.
    ...(filtering ? [] : (balances?.settlements || []).map((s) => ({ ...s, isSettlement: true }))),
  ].sort((a, b) => new Date(b.date) - new Date(a.date) || new Date(b.createdAt) - new Date(a.createdAt));
  // Each day's spending (in the current filter), for its heading, from the
  // whole list even when only the newest few are shown.
  const dayTotals = {};
  rows.forEach((e) => {
    if (e.isSettlement) return;
    const key = isoToDay(e.date);
    dayTotals[key] = (dayTotals[key] || 0) + (Number(e.amount) || 0);
  });
  const capped = !filtering && !showAllExpenses && rows.length > EXPENSES_SHOWN;
  const hiddenCount = capped ? rows.length - EXPENSES_SHOWN : 0;
  const groups = [];
  (capped ? rows.slice(0, EXPENSES_SHOWN) : rows).forEach((e) => {
    const key = isoToDay(e.date);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(e);
    else groups.push({ key, date: e.date, items: [e] });
  });

  const defaultPayerId = members.some((m) => m.userId === myUserId) ? myUserId : members[0]?.userId || null;

  // "₹X spent": counts to the new total (from 0 when the tab opens).
  // Opening: slower, creeping up to the figure at the end. Later changes: quick.
  const spentShown = useCountUp(spent, { fromZero: intro, delay: intro ? 150 : 0, duration: intro ? INTRO_MS + 200 : 600, slowEnd: intro });
  useEffect(() => {
    if (intro && status === 'ready') onIntroPlayed?.();
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  // Rows that appear after the tab has opened (a new category) grow from empty.
  const opened = useRef(false);
  useEffect(() => {
    if (status === 'ready') opened.current = true;
  }, [status]);

  // Loading: placeholders shaped like the tab, so nothing jumps when it arrives.
  if (status === 'loading') return <BudgetSkeleton />;

  return (
    <View>
      {/* Budget and spending in one card: "₹X spent of ₹Y", the bar, and
          your share / per day. With no budget it's just what's been spent
          (editors get "Set budget"). */}
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>{budget > 0 || canEdit ? 'Trip budget' : 'Spent'}</Text>
          {/* No budget yet: the big button below instead. */}
          {canEdit && budget > 0 && (
            <TouchableOpacity
              style={styles.outlineButton}
              onPress={() => setBudgetOpen(true)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={budget ? 'Edit budget' : 'Set budget'}
            >
              <Ionicons name={budget ? 'create-outline' : 'add'} size={15} color={COLORS.textSecondary} />
              <Text style={styles.outlineButtonText}>{budget ? 'Edit' : 'Set budget'}</Text>
            </TouchableOpacity>
          )}
        </View>

        {status === 'error' ? (
          <>
            {budget > 0 && (
              <View style={styles.spentRow}>
                <Text style={styles.spentValue}>{formatMoney(budget, currency)}</Text>
                <Text style={styles.spentLabel}> budget</Text>
              </View>
            )}
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>Couldn't load expenses.</Text>
              <TouchableOpacity onPress={() => { setStatus('loading'); load(); }}>
                <Text style={styles.retryLink}>Retry</Text>
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            <View style={styles.spentRow}>
              {/* Holds the final figure's width while it counts up, so the
                  label beside it doesn't jump to the next line and back. */}
              <View>
                <Text style={[styles.spentValue, styles.spentSizer]} accessible={false} importantForAccessibility="no" accessibilityElementsHidden>{formatMoney(spent, currency)}</Text>
                <Text style={[styles.spentValue, styles.spentCounting]}>{formatMoney(spentShown, currency)}</Text>
              </View>
              <Text style={styles.spentLabel}>
                {budget > 0 ? ` spent of ${formatMoney(budget, currency)}` : ' spent'}
              </Text>
            </View>

            {/* Green, then orange from 80%, red at the budget. Over budget
                the bar is everything spent, cut at the budget line, with
                what went past it in a much darker red: you see how far
                over, not just "full". It grows into each new figure. */}
            {budget > 0 && <BudgetBar ratio={ratio} fromZero={intro} style={styles.barSpacing} />}

            {!!budgetLine && (
              // Fades in afresh when it turns to "over" (and back).
              <Animated.Text
                key={budget > 0 && left < 0 ? 'over' : 'left'}
                entering={opened.current ? FadeIn.duration(300) : undefined}
                style={[styles.leftText, budget > 0 && left < 0 && styles.overText]}
              >
                {budgetLine}
              </Animated.Text>
            )}

            {!budget && canEdit && (
              <>
                <Text style={styles.budgetEmpty}>Set a budget to see how much is left as you spend.</Text>
                <TouchableOpacity
                  style={styles.setBudgetButton}
                  onPress={() => setBudgetOpen(true)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Set budget"
                >
                  <Ionicons name="wallet-outline" size={20} color="#FFFFFF" />
                  <Text style={styles.setBudgetText}>Set budget</Text>
                </TouchableOpacity>
              </>
            )}

          </>
        )}
      </View>

      {/* Balances: who owes whom. Only on trips with more than one person. */}
      {status === 'ready' && isGroup && balances && (expenses.length > 0 || balances.settlements?.length > 0) && (
        <View style={styles.card}>
          {/* Same as Trip budget: the title, then your figure big like
              "₹X spent of ₹Y", so the title leads and the rows follow. */}
          <Text style={styles.title}>Balances</Text>
          {me && (Math.abs(me.net) >= 0.5 ? (
            <View style={styles.spentRow}>
              <Text style={[styles.spentValue, me.net > 0 && { color: '#327956' }]}>
                {formatMoney(Math.abs(me.net), currency)}
              </Text>
              {/* Owing a friend isn't an error: dark, not red. */}
              <Text style={styles.spentLabel}>{me.net > 0 ? " you're owed" : ' you owe'}</Text>
            </View>
          ) : (
            <Text style={styles.myBalance}>You're all settled up</Text>
          ))}
          {!!myMath && (
            <Text style={styles.leftText}>
              {myMath.map((p, i) => (
                <Text key={p.label}>
                  {i > 0 ? ' · ' : ''}
                  {p.label} <Text style={styles.mathAmount}>{p.amount}</Text>
                </Text>
              ))}
            </Text>
          )}
          {balances.transfers.length === 0 ? (
            <View style={styles.settledRow}>
              <Ionicons name="checkmark-circle" size={16} color="#327956" />
              <Text style={styles.settledText}>Everyone's square. Nothing to pay back.</Text>
            </View>
          ) : (
            <>
              {shownTransfers.map(renderTransfer)}
              {/* Friends owe you and you've no UPI ID: one tap to add it. */}
              {Platform.OS !== 'web' && isRupee(currency) && me && !me.upiId
                && myTransfers.some((t) => t.toUserId === myUserId) && (
                <TouchableOpacity
                  style={styles.upiNudge}
                  onPress={() => setUpiSheetOpen(true)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Add your UPI ID so friends can pay you back with UPI"
                >
                  <Ionicons name="phone-portrait-outline" size={16} color={COLORS.accentText} />
                  <Text style={styles.upiNudgeText}>Add your UPI ID so friends can pay you with UPI</Text>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.textSecondary} />
                </TouchableOpacity>
              )}
              {foldedCount > 0 && (
                <TouchableOpacity
                  style={styles.foldRow}
                  onPress={() => setAllPaymentsOpen(true)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`See all ${transfers.length} payments`}
                >
                  <Text style={styles.foldText}>
                    {foldedCount} {shownTransfers.length ? 'other ' : ''}
                    {foldedCount === 1 ? 'payment' : 'payments'} between friends
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.textSecondary} />
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
      )}

      {/* Breakdown */}
      {status === 'ready' && byCategory.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.title}>Where it's going</Text>
          {byCategory.length > 1 && (
            <Text style={styles.breakHint}>Tap one to see its expenses</Text>
          )}
          {/* A bar per category, filled to its share of all spending (41%
              fills 41%). One category: just the row (a full bar and
              "100%" say nothing, and there's nothing to filter). */}
          {(showAllCategories ? byCategory : byCategory.slice(0, CATEGORIES_SHOWN)).map((c, i) => {
            const single = byCategory.length === 1;
            const selected = activeFilter?.key === c.key;
            return (
              <TouchableOpacity
                key={c.key}
                style={[
                  styles.breakRow,
                  selected && { backgroundColor: c.tint },
                  activeFilter && !selected && styles.breakRowDimmed,
                ]}
                onPress={() => {
                  setCategoryFilter(selected ? null : c.key);
                  // Picking one: scroll down to the (now filtered) expenses.
                  if (!selected) onRevealY?.(expensesY.current);
                }}
                disabled={single}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${c.label}, ${formatMoney(c.total, currency)}${single ? '' : `, ${Math.round((c.total / spent) * 100)} percent`}`}
                accessibilityHint={single ? undefined : selected ? 'Shows all expenses again' : `Shows only ${c.label} expenses`}
              >
                <View style={[styles.breakIcon, { backgroundColor: selected ? COLORS.white : c.tint }]}>
                  <Ionicons name={c.icon} size={14} color={c.color} />
                </View>
                <View style={styles.breakBody}>
                  <View style={styles.breakTop}>
                    <Text style={styles.breakLabel} numberOfLines={1}>{c.label}</Text>
                    <Text style={styles.breakAmount}>{formatMoney(c.total, currency)}</Text>
                    {!single && (
                      <Text style={styles.breakPct}>{Math.round((c.total / spent) * 100)}%</Text>
                    )}
                  </View>
                  {!single && (
                    // Fill one after another as the tab opens, after the budget bar.
                    <CategoryBar
                      share={spent > 0 ? c.total / spent : 0}
                      color={c.color}
                      fromZero={intro || opened.current}
                      delay={opened.current ? 0 : 350 + i * 110}
                    />
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
          {byCategory.length > CATEGORIES_SHOWN && (
            <TouchableOpacity
              style={styles.moreRow}
              onPress={() => setShowAllCategories((v) => !v)}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.moreText}>
                {showAllCategories ? 'Show less' : `+${byCategory.length - CATEGORIES_SHOWN} more`}
              </Text>
              <Ionicons name={showAllCategories ? 'chevron-up' : 'chevron-down'} size={15} color={COLORS.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Expenses */}
      {status === 'ready' && (
        <View style={styles.card} onLayout={(e) => { expensesY.current = e.nativeEvent.layout.y; }}>
          {/* Adding is the screen's floating +, always in reach. */}
          <View style={styles.headerRow}>
          <Text style={styles.title}>Expenses</Text>
          {expenses.length > 0 && (canFilterMine || activeFilter) && (
            <View style={styles.filterRow}>
              {canFilterMine && (
                <TouchableOpacity
                  style={[styles.filterChip, mineOnly ? styles.filterChipOn : styles.filterChipOff]}
                  onPress={() => setPaidByMe((v) => !v)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ selected: mineOnly }}
                  accessibilityLabel={mineOnly ? 'Showing what you paid. Show everyone\'s' : 'Show only what you paid'}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Text style={[styles.filterChipText, mineOnly && styles.filterChipTextOn]}>Paid by me</Text>
                  {mineOnly && <Ionicons name="close" size={15} color={COLORS.white} />}
                </TouchableOpacity>
              )}
              {activeFilter && (
                <TouchableOpacity
                  style={[styles.filterChip, { backgroundColor: activeFilter.tint }]}
                  onPress={() => setCategoryFilter(null)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Showing ${activeFilter.label} only. Show all expenses`}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Ionicons name={activeFilter.icon} size={15} color={activeFilter.color} />
                  <Text style={styles.filterChipText}>{activeFilter.label}</Text>
                  <Ionicons name="close" size={15} color={COLORS.textSecondary} />
                </TouchableOpacity>
              )}
            </View>
          )}
          </View>

          {expenses.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="receipt-outline" size={32} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>No expenses yet</Text>
              <Text style={styles.emptyText}>
                {canEdit ? 'Log what you spend and see it add up here.' : 'Nothing has been logged for this trip.'}
              </Text>
            </View>
          ) : rows.length === 0 ? (
            // Only possible while filtering.
            <Text style={styles.filterEmpty}>
              {mineOnly && activeFilter
                ? `You haven't paid for any ${activeFilter.label.toLowerCase()} yet.`
                : 'You haven\'t paid for anything on this trip yet.'}
            </Text>
          ) : (
            groups.map((g) => (
              <View key={g.key}>
                <Text style={styles.dayHeading}>
                  {dayHeading(g.date)}
                  {dayTotals[g.key] > 0 && (
                    <Text style={styles.dayTotal}>{`  ·  ${formatMoney(dayTotals[g.key], currency)}`}</Text>
                  )}
                </Text>
                {g.items.map((e) => {
                  if (e.isSettlement) {
                    const undoable = isOwner || [e.createdByUserId, e.fromUserId, e.toUserId].includes(myUserId);
                    const from = personName(e.fromUserId);
                    const to = personName(e.toUserId);
                    return (
                      <TouchableOpacity
                        key={e.id}
                        style={styles.expenseRow}
                        onPress={() => undoable && confirmUndoSettlement(e)}
                        disabled={!undoable}
                        activeOpacity={0.8}
                        accessibilityLabel={`${from} paid ${to} ${formatMoney(e.amount, currency)}`}
                      >
                        <View style={[styles.expenseIcon, { backgroundColor: isDark ? '#17302A' : '#E8F5EE' }]}>
                          <Ionicons name="swap-horizontal" size={16} color="#327956" />
                        </View>
                        <View style={styles.expenseText}>
                          <Text style={styles.expenseTitle} numberOfLines={1}>
                            {from} paid {to === 'You' ? 'you' : to}
                          </Text>
                          <Text style={styles.expenseMeta}>Paid back</Text>
                        </View>
                        <Text style={[styles.expenseAmount, styles.settlementAmount]}>
                          {formatMoney(e.amount, currency)}
                        </Text>
                      </TouchableOpacity>
                    );
                  }
                  const c = CATEGORY_BY_KEY[e.category] || CATEGORY_BY_KEY.other;
                  const editable = canChange(e);
                  const rowKey = e.clientKey || e.id;
                  const added = justAdded.has(rowKey);
                  return (
                    // Just added: slides up into place and glows. Deleted:
                    // fades out (the total and bars count down with it).
                    <Animated.View
                      key={rowKey}
                      ref={(node) => {
                        if (node) expenseRowRefs.current.set(e.id, node);
                        else expenseRowRefs.current.delete(e.id);
                      }}
                      collapsable={false}
                      entering={added ? FadeInUp.duration(320) : undefined}
                      exiting={removing?.id === e.id ? FadeOut.duration(220) : undefined}
                    >
                    <TouchableOpacity
                      style={[styles.expenseRow, e.pending && styles.expensePending]}
                      // Yours to change: the edit sheet. Otherwise its details,
                      // read-only. Still saving: wait (it has no id yet).
                      onPress={() => (editable ? setSheet({ expense: e }) : setViewing(e))}
                      onLongPress={() => expenseMenu(e)}
                      delayLongPress={350}
                      disabled={!!e.pending}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`${e.title}, ${formatMoney(e.amount, currency)}, ${payerLabel(e)} paid`}
                      accessibilityHint={editable ? 'Edit this expense. Hold for more' : 'See its details'}
                    >
                      <ArrivalGlow active={freshExpenses.has(e.id) || added || flashExpenseId === e.id} radius={12} style={styles.expenseGlow} />
                      <View style={[styles.expenseIcon, { backgroundColor: c.tint }]}>
                        <Ionicons name={c.icon} size={16} color={c.color} />
                      </View>
                      <View style={styles.expenseText}>
                        <Text style={styles.expenseTitle} numberOfLines={1}>{e.title}</Text>
                        <Text style={styles.expenseMeta} numberOfLines={1}>
                          {/* Just who paid; the split only when it isn't everyone.
                              The rest is a tap away. */}
                          {e.pending ? 'Saving…' : `${payerLabel(e)} paid${isGroup && splitCount(e) < members.length
                            ? ` · ${splitCount(e)} ${splitCount(e) === 1 ? 'person' : 'people'}`
                            : ''}`}
                        </Text>
                      </View>
                      <Text style={styles.expenseAmount}>{formatMoney(e.amount, currency)}</Text>
                    </TouchableOpacity>
                    </Animated.View>
                  );
                })}
              </View>
            ))
          )}
          {(hiddenCount > 0 || (showAllExpenses && !filtering && rows.length > EXPENSES_SHOWN)) && (
            <TouchableOpacity
              style={styles.moreRow}
              onPress={() => setShowAllExpenses((v) => !v)}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.moreText}>
                {hiddenCount > 0 ? `Show ${hiddenCount} more` : 'Show less'}
              </Text>
              <Ionicons name={hiddenCount > 0 ? 'chevron-down' : 'chevron-up'} size={15} color={COLORS.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      )}

      <ExpenseAddSheet
        visible={!!sheet}
        expense={sheet?.expense || null}
        currency={currency}
        members={members}
        myUserId={myUserId}
        defaultPayerId={defaultPayerId}
        tripStartDate={trip.startDate}
        tripEndDate={trip.endDate}
        canDelete={!!sheet?.expense && canChange(sheet.expense)}
        onAdd={saveExpense}
        onSave={saveExpense}
        onDelete={removeExpense}
        onClose={() => setSheet(null)}
      />

      <ExpenseDetailsSheet
        expense={viewing}
        currency={currency}
        payer={viewing ? payerLabel(viewing) : ''}
        shares={sharesOf(viewing)}
        note={readOnlyNote(viewing)}
        onClose={() => setViewing(null)}
      />

      <UpiIdSheet
        visible={upiSheetOpen}
        upiId={me?.upiId || null}
        onSaved={() => loadBalances()}
        onClose={() => setUpiSheetOpen(false)}
      />

      <TransfersSheet
        visible={allPaymentsOpen && foldedCount > 0}
        transfers={sortedTransfers}
        renderTransfer={renderTransfer}
        onClose={() => setAllPaymentsOpen(false)}
      />

      <BudgetSheet
        visible={budgetOpen}
        totalBudget={budget}
        currency={currency}
        onClose={() => setBudgetOpen(false)}
        onSave={saveBudget}
      />
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  // Matches the trip screen's section cards.
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_xl,
    padding: SIZES.spacing_base,
    marginBottom: SIZES.spacing_md,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
    shadowColor: '#2B3F51',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SIZES.spacing_sm,
  },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  // Edit / Set budget: a quiet text link (dark slate is kept for + Add).
  outlineButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SIZES.spacing_xs,
    paddingVertical: 7,
  },
  outlineButtonText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_md,
  },
  errorText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  retryLink: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },

  spentRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    marginTop: SIZES.spacing_md,
  },
  spentValue: {
    fontSize: 30,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  spentSizer: {
    opacity: 0,
  },
  // Room to spare on the right: an in-between figure can be a hair wider than
  // the final one (digits aren't all the same width), and squeezed into the
  // exact width Android would wrap it or cut it short with "…".
  spentCounting: {
    position: 'absolute',
    left: 0,
    right: -120,
    bottom: 0,
  },
  spentLabel: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  barSpacing: {
    marginTop: SIZES.spacing_sm,
  },
  overText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.error,
    includeFontPadding: false,
  },
  setBudgetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.spacing_sm,
    height: 52,
    marginTop: SIZES.spacing_base,
    borderRadius: 16,
    backgroundColor: COLORS.primaryFill,
  },
  setBudgetText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
  budgetEmpty: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  leftText: {
    marginTop: SIZES.spacing_xs,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },

  breakHint: {
    marginTop: 2,
    marginBottom: SIZES.spacing_xs,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  breakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingVertical: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_sm,
    marginHorizontal: -SIZES.spacing_sm, // the selected tint reaches past the icon
    borderRadius: SIZES.radius_md,
  },
  breakRowDimmed: {
    opacity: 0.45,
  },
  breakBody: {
    flex: 1,
  },
  breakTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SIZES.spacing_sm,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 8,
    borderRadius: SIZES.radius_full,
  },
  // Right of the "Expenses" title; wraps under it on a narrow phone.
  filterRow: {
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SIZES.spacing_sm,
  },
  filterChipOff: {
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterChipOn: {
    borderWidth: 1,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryFill,
  },
  filterChipTextOn: {
    color: COLORS.white,
  },
  filterEmpty: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  dayTotal: {
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  filterChipText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  breakIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  breakLabel: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  breakPct: {
    minWidth: 34,
    textAlign: 'right',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  breakAmount: {
    textAlign: 'right',
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },

  empty: {
    alignItems: 'center',
    paddingVertical: SIZES.spacing_lg,
    gap: 4,
  },
  emptyTitle: {
    marginTop: SIZES.spacing_xs,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  emptyText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  dayHeading: {
    marginTop: SIZES.spacing_md,
    marginBottom: 2,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  moreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingTop: SIZES.spacing_sm,
  },
  moreText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  mathAmount: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
  },
  myBalance: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: '#327956',
    includeFontPadding: false,
  },
  settledRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_xs,
    marginTop: SIZES.spacing_sm,
  },
  settledText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  transferRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    paddingVertical: SIZES.spacing_sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    marginTop: SIZES.spacing_xs,
  },
  detailAmount: {
    marginTop: SIZES.spacing_sm,
    fontSize: 30,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  detailMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_xs,
  },
  detailCategory: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SIZES.spacing_sm,
    paddingVertical: 4,
    borderRadius: SIZES.radius_full,
  },
  detailCategoryText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  detailMeta: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  detailLabel: {
    marginTop: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_xs,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  detailShareRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  detailShareName: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  detailShareAmount: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  detailNotes: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  detailNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_lg,
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.cardBackground,
  },
  detailNoteText: {
    flex: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  foldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_xs,
    paddingVertical: SIZES.spacing_md,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    marginTop: SIZES.spacing_xs,
  },
  foldText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.borderLight,
  },
  sheetSubtitle: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    marginTop: 2,
    marginBottom: SIZES.spacing_xs,
    includeFontPadding: false,
  },
  transferText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  transferName: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  transferAmount: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  // Light pill: one per payment you're in, so not a dark block on every row.
  settleButton: {
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 6,
    borderRadius: SIZES.radius_full,
    backgroundColor: isDark ? '#1F2B36' : '#E9EEF2',
  },
  settleButtonText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.primary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  upiNudge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
    borderRadius: SIZES.radius_lg,
    backgroundColor: COLORS.cardBackground,
  },
  upiNudgeText: {
    flex: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  settlementAmount: {
    color: COLORS.textMuted,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
  },
  // The "just added by a friend" wash, a little wider than the row.
  expenseGlow: {
    left: -8,
    right: -8,
  },
  expenseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm,
  },
  expenseIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  expenseText: {
    flex: 1,
  },
  expenseTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  expensePending: {
    opacity: 0.6,
  },
  expenseMeta: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  expenseAmount: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },

  // Budget sheet
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheet: {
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
  sheetTitle: {
    fontSize: SIZES.xl,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  amountRow: {
    justifyContent: 'center',
    paddingVertical: SIZES.spacing_md,
    // Full-size text's height, so the sheet stays put when a long amount shrinks.
    minHeight: 60 + SIZES.spacing_md * 2,
  },
  currencyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.spacing_sm,
    justifyContent: 'center',
  },
  currencyChip: {
    minWidth: 44,
    alignItems: 'center',
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 7,
    borderRadius: SIZES.radius_full,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  currencyChipActive: {
    backgroundColor: COLORS.primaryFill,
    borderColor: COLORS.primary,
  },
  currencyText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  currencyTextActive: {
    color: COLORS.white,
  },
  error: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    textAlign: 'center',
    includeFontPadding: false,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_lg,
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
  secondaryButton: {
    minHeight: 50,
    paddingHorizontal: SIZES.spacing_lg,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryButtonText: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
}));
