import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Pressable,
  Dimensions,
  Platform,
  Keyboard,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SheetModal from './SheetModal';
import { SaveLabel, useSaveConfirm } from './Motion';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import { setTripPackage, AuthRequiredError } from '../services';
import { formatAmountInput } from '../utils/money';
import { timeLabel, timeToMinutes, minutesToTime } from '../utils/itinerary';
import { PRICE_UNITS } from './PackageCard';

const WINDOW_HEIGHT = Dimensions.get('window').height;
const MAX_SHEET_HEIGHT = WINDOW_HEIGHT * 0.92;

// One tap each: what agencies' itineraries usually list.
const QUICK_INCLUDED = ['Hotel stay', 'Breakfast', 'All meals', 'Airport transfers', 'Sightseeing', 'Private cab', 'Entry tickets', 'Guide'];
const QUICK_EXCLUDED = ['Flights', 'Train tickets', 'Lunch and dinner', 'Entry tickets', 'Personal expenses', 'Tips', 'Travel insurance', 'GST'];
const CONTACT_ROLES = ['Driver', 'Guide', 'Coordinator'];
const MAX_CONTACTS = 5;

function timeToDate(time) {
  const d = new Date();
  const m = timeToMinutes(time) ?? 7 * 60;
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return d;
}
const dateToTime = (d) => minutesToTime(d.getHours() * 60 + d.getMinutes());

/**
 * Editing an agency trip's package: price, what's included and not (quick
 * picks or your own), pickup, the people to call, terms. Saves the whole
 * package (PUT /trips/{id}/package) and hands back what was saved.
 *
 * @param {object} trip   the trip (its id, package and currency)
 * @param {(pkg) => void} onSaved
 */
export default function PackageSheet({ visible, trip, onClose, onSaved }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [saved, confirmSaved] = useSaveConfirm();

  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState('₹');
  const [unit, setUnit] = useState('person');
  const [included, setIncluded] = useState([]);
  const [excluded, setExcluded] = useState([]);
  const [newIncluded, setNewIncluded] = useState('');
  const [newExcluded, setNewExcluded] = useState('');
  const [pickupPoint, setPickupPoint] = useState('');
  const [pickupTime, setPickupTime] = useState(null);
  const [timeOpen, setTimeOpen] = useState(false);
  const [contacts, setContacts] = useState([]);
  const [terms, setTerms] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    const p = trip?.package || {};
    const cur = p.currency || trip?.currency || '₹';
    setCurrency(cur);
    setPrice(p.price ? formatAmountInput(String(p.price), cur, true) : '');
    setUnit(p.priceUnit || 'person');
    setIncluded(p.included || []);
    setExcluded(p.excluded || []);
    setNewIncluded('');
    setNewExcluded('');
    setPickupPoint(p.pickupPoint || '');
    setPickupTime(p.pickupTime || null);
    setTimeOpen(false);
    setContacts((p.contacts || []).map((c) => ({ role: c.role || '', name: c.name || '', phone: c.phone || '' })));
    setTerms(p.terms || '');
    setSaving(false);
    setError('');
  }, [visible, trip]);

  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  // An item is in one list or the other, never both.
  const toggle = (item, list, setList, other, setOther) => {
    if (list.some((x) => same(x, item))) {
      setList(list.filter((x) => !same(x, item)));
    } else {
      setList([...list, item]);
      if (other.some((x) => same(x, item))) setOther(other.filter((x) => !same(x, item)));
    }
  };
  const addOwn = (text, setText, list, setList, other, setOther) => {
    const item = text.trim();
    setText('');
    if (!item || list.some((x) => same(x, item))) return;
    setList([...list, item]);
    if (other.some((x) => same(x, item))) setOther(other.filter((x) => !same(x, item)));
  };

  const setContact = (i, key, value) => setContacts((prev) => prev.map((c, j) => (j === i ? { ...c, [key]: value } : c)));
  const addContact = () => setContacts((prev) => (prev.length >= MAX_CONTACTS ? prev
    : [...prev, { role: prev.some((c) => c.role === 'Driver') ? 'Guide' : 'Driver', name: '', phone: '' }]));
  const removeContact = (i) => setContacts((prev) => prev.filter((_, j) => j !== i));

  const save = async () => {
    setError('');
    const amount = Number(price.replace(/,/g, ''));
    const bad = contacts.find((c) => c.phone.trim() && c.phone.replace(/\D/g, '').length < 5);
    if (bad) {
      setError(`Check ${bad.name || bad.role || 'the contact'}'s phone number.`);
      return;
    }
    // Typed into "Add your own" but not added yet: keep it.
    const inc = newIncluded.trim() && !included.some((x) => same(x, newIncluded)) ? [...included, newIncluded.trim()] : included;
    const exc = newExcluded.trim() && !excluded.some((x) => same(x, newExcluded)) ? [...excluded, newExcluded.trim()] : excluded;
    const pkg = {
      price: amount > 0 ? amount : null,
      currency,
      priceUnit: unit,
      included: inc,
      excluded: exc,
      pickupPoint: pickupPoint.trim() || null,
      pickupTime: pickupTime || null,
      contacts: contacts
        .map((c) => ({ role: c.role.trim() || null, name: c.name.trim() || null, phone: c.phone.trim() || null }))
        .filter((c) => c.name || c.phone),
      terms: terms.trim() || null,
    };
    setSaving(true);
    try {
      const result = await setTripPackage(trip.id, pkg);
      confirmSaved(() => onSaved?.(result));
    } catch (e) {
      setError(e instanceof AuthRequiredError
        ? 'Sign in again to edit this trip.'
        : (e?.message || 'Could not save. Please try again.'));
      setSaving(false);
    }
  };

  const sheetMaxHeight = keyboardHeight
    ? WINDOW_HEIGHT - keyboardHeight - insets.top - SIZES.spacing_sm
    : MAX_SHEET_HEIGHT;

  const chips = (quick, list, setList, other, setOther) => {
    const all = [...quick, ...list.filter((x) => !quick.some((q) => same(q, x)))];
    return (
      <View style={styles.chips}>
        {all.map((item) => {
          const on = list.some((x) => same(x, item));
          return (
            <TouchableOpacity
              key={item}
              style={[styles.chip, on && styles.chipOn]}
              onPress={() => toggle(item, list, setList, other, setOther)}
              activeOpacity={0.85}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={item}
            >
              {on && <Ionicons name="checkmark" size={14} color={COLORS.white} />}
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{item}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  };

  const ownField = (value, setValue, onAdd, label) => (
    <View style={styles.ownRow}>
      <TextInput
        style={[styles.input, styles.ownInput]}
        value={value}
        onChangeText={setValue}
        placeholder="Add your own"
        placeholderTextColor={COLORS.textMuted}
        maxLength={120}
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={onAdd}
        accessibilityLabel={label}
      />
      <TouchableOpacity
        style={[styles.ownAdd, !value.trim() && styles.buttonDisabled]}
        onPress={onAdd}
        disabled={!value.trim()}
        accessibilityRole="button"
        accessibilityLabel="Add"
      >
        <Ionicons name="add" size={20} color={COLORS.white} />
      </TouchableOpacity>
    </View>
  );

  return (
    <SheetModal visible={visible} onRequestClose={onClose} style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View
        style={[
          styles.sheet,
          { maxHeight: sheetMaxHeight, marginBottom: keyboardHeight },
          { paddingBottom: (keyboardHeight ? 0 : insets.bottom) + SIZES.spacing_base },
        ]}
      >
        <View style={styles.grabber} />
        <View style={styles.header}>
          <Text style={styles.title}>Package details</Text>
          <TouchableOpacity style={styles.closeButton} onPress={onClose} accessibilityLabel="Close" hitSlop={8}>
            <Ionicons name="close" size={20} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>
        <Text style={styles.sub}>Customers see this on the trip and their link.</Text>

        <ScrollView
          style={styles.body}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.label}>Price</Text>
          <View style={styles.priceRow}>
            <View style={styles.currencyBox}>
              <TextInput
                style={styles.currencyInput}
                value={currency}
                onChangeText={(t) => setCurrency(t.slice(0, 5))}
                maxLength={5}
                autoCapitalize="characters"
                accessibilityLabel="Currency"
              />
            </View>
            <TextInput
              style={[styles.input, styles.priceInput]}
              value={price}
              onChangeText={(t) => setPrice(formatAmountInput(t, currency, true))}
              placeholder="e.g. 24,999"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="decimal-pad"
              maxLength={14}
              accessibilityLabel="Price"
            />
          </View>
          <View style={[styles.chips, { marginTop: SIZES.spacing_sm }]}>
            {PRICE_UNITS.map((u) => (
              <TouchableOpacity
                key={u.key}
                style={[styles.chip, unit === u.key && styles.chipOn]}
                onPress={() => setUnit(u.key)}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: unit === u.key }}
              >
                <Text style={[styles.chipText, unit === u.key && styles.chipTextOn]}>{u.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>What's included</Text>
          {chips(QUICK_INCLUDED, included, setIncluded, excluded, setExcluded)}
          {ownField(newIncluded, setNewIncluded,
            () => addOwn(newIncluded, setNewIncluded, included, setIncluded, excluded, setExcluded), 'Add something included')}

          <Text style={styles.label}>Not included</Text>
          {chips(QUICK_EXCLUDED, excluded, setExcluded, included, setIncluded)}
          {ownField(newExcluded, setNewExcluded,
            () => addOwn(newExcluded, setNewExcluded, excluded, setExcluded, included, setIncluded), 'Add something not included')}

          <Text style={styles.label}>Pickup</Text>
          <TextInput
            style={styles.input}
            value={pickupPoint}
            onChangeText={setPickupPoint}
            placeholder="e.g. Goa airport, arrivals gate"
            placeholderTextColor={COLORS.textMuted}
            maxLength={200}
            accessibilityLabel="Pickup point"
          />
          <View style={[styles.chips, { marginTop: SIZES.spacing_sm }]}>
            {pickupTime ? (
              <>
                <TouchableOpacity style={[styles.chip, styles.chipOn]} onPress={() => { Keyboard.dismiss(); setTimeOpen(true); }} activeOpacity={0.85} accessibilityLabel={`Pickup at ${timeLabel(pickupTime)}. Tap to change.`}>
                  <Ionicons name="time" size={15} color={COLORS.white} />
                  <Text style={[styles.chipText, styles.chipTextOn]}>{timeLabel(pickupTime)}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.chip} onPress={() => { setPickupTime(null); setTimeOpen(false); }} activeOpacity={0.85} accessibilityLabel="Clear pickup time">
                  <Ionicons name="close" size={15} color={COLORS.textSecondary} />
                  <Text style={styles.chipText}>No set time</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity style={styles.chip} onPress={() => { Keyboard.dismiss(); setTimeOpen(true); if (Platform.OS === 'ios') setPickupTime('07:00'); }} activeOpacity={0.85}>
                <Ionicons name="time-outline" size={15} color={COLORS.textSecondary} />
                <Text style={styles.chipText}>Set pickup time</Text>
              </TouchableOpacity>
            )}
          </View>
          {timeOpen && Platform.OS === 'ios' && (
            <View style={styles.pickerBox}>
              <DateTimePicker
                value={timeToDate(pickupTime)}
                mode="time"
                display="spinner"
                minuteInterval={5}
                is24Hour
                locale="en_GB"
                onChange={(_, date) => { if (date) setPickupTime(dateToTime(date)); }}
              />
              <TouchableOpacity style={styles.pickerDone} onPress={() => setTimeOpen(false)} activeOpacity={0.85} accessibilityRole="button">
                <Text style={styles.pickerDoneText}>Done</Text>
              </TouchableOpacity>
            </View>
          )}
          {timeOpen && Platform.OS === 'android' && (
            <DateTimePicker
              value={timeToDate(pickupTime)}
              mode="time"
              display="default"
              minuteInterval={5}
              is24Hour
              onChange={(event, date) => {
                setTimeOpen(false);
                if (event.type === 'set' && date) setPickupTime(dateToTime(date));
              }}
            />
          )}

          <Text style={styles.label}>Who to call</Text>
          {contacts.map((c, i) => (
            <View key={i} style={styles.contact}>
              <View style={styles.contactTop}>
                <View style={styles.chips}>
                  {CONTACT_ROLES.map((r) => (
                    <TouchableOpacity
                      key={r}
                      style={[styles.chipSmall, c.role === r && styles.chipOn]}
                      onPress={() => setContact(i, 'role', r)}
                      activeOpacity={0.85}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: c.role === r }}
                    >
                      <Text style={[styles.chipText, c.role === r && styles.chipTextOn]}>{r}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity onPress={() => removeContact(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove contact">
                  <Ionicons name="trash-outline" size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>
              <TextInput
                style={styles.input}
                value={c.name}
                onChangeText={(t) => setContact(i, 'name', t)}
                placeholder="Name"
                placeholderTextColor={COLORS.textMuted}
                maxLength={80}
                accessibilityLabel="Contact name"
              />
              <TextInput
                style={[styles.input, { marginTop: SIZES.spacing_sm }]}
                value={c.phone}
                onChangeText={(t) => setContact(i, 'phone', t)}
                placeholder="Phone, e.g. 98765 43210"
                placeholderTextColor={COLORS.textMuted}
                keyboardType="phone-pad"
                maxLength={25}
                accessibilityLabel="Contact phone"
              />
            </View>
          ))}
          {contacts.length < MAX_CONTACTS && (
            <TouchableOpacity style={styles.addContact} onPress={addContact} activeOpacity={0.85} accessibilityRole="button">
              <Ionicons name="add-circle-outline" size={20} color={COLORS.accentText} />
              <Text style={styles.addContactText}>{contacts.length ? 'Add another' : 'Add driver or guide'}</Text>
            </TouchableOpacity>
          )}

          <Text style={styles.label}>Terms</Text>
          <TextInput
            style={[styles.input, styles.multiline]}
            value={terms}
            onChangeText={setTerms}
            placeholder="Optional, e.g. 30% advance to book. Free cancellation up to 15 days before."
            placeholderTextColor={COLORS.textMuted}
            multiline
            maxLength={2000}
            accessibilityLabel="Terms"
          />

          {!!error && <Text style={styles.error}>{error}</Text>}
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity style={styles.secondaryButton} onPress={onClose} activeOpacity={0.85}>
            <Text style={styles.secondaryButtonText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryButton, saving && !saved && styles.buttonDisabled, saved && styles.buttonDone]}
            onPress={save}
            disabled={saving || saved}
            activeOpacity={0.9}
          >
            <SaveLabel saving={saving} saved={saved} label="Save package" textStyle={styles.primaryButtonText} />
          </TouchableOpacity>
        </View>
      </View>
    </SheetModal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: SIZES.xl, fontFamily: 'Poppins_700Bold', color: COLORS.primary, includeFontPadding: false },
  sub: {
    marginTop: 2,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  body: { flexGrow: 0, flexShrink: 1 },
  label: {
    marginTop: SIZES.spacing_lg,
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  priceRow: { flexDirection: 'row', gap: SIZES.spacing_sm },
  currencyBox: {
    width: 64,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
    justifyContent: 'center',
  },
  currencyInput: {
    textAlign: 'center',
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    paddingVertical: SIZES.spacing_md,
    includeFontPadding: false,
  },
  priceInput: { flex: 1, fontFamily: 'Poppins_600SemiBold' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.spacing_sm, flexShrink: 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SIZES.spacing_md,
    paddingVertical: 7,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.cardBackground,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  chipSmall: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.cardBackground,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  chipOn: {
    backgroundColor: isDark ? COLORS.accentDeep : COLORS.primary,
    borderColor: isDark ? COLORS.accentDeep : COLORS.primary,
  },
  chipText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  chipTextOn: { color: COLORS.white },
  ownRow: { flexDirection: 'row', gap: SIZES.spacing_sm, marginTop: SIZES.spacing_sm },
  ownInput: { flex: 1, paddingVertical: 10 },
  ownAdd: {
    width: 44,
    borderRadius: SIZES.radius_md,
    backgroundColor: isDark ? COLORS.accentDeep : COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerBox: {
    marginTop: SIZES.spacing_sm,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.cardBackground,
    alignItems: 'center',
    paddingBottom: SIZES.spacing_sm,
  },
  pickerDone: {
    paddingHorizontal: SIZES.spacing_lg,
    paddingVertical: 8,
    borderRadius: SIZES.radius_full,
    backgroundColor: isDark ? COLORS.accentDeep : COLORS.primary,
  },
  pickerDoneText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
  contact: {
    padding: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    backgroundColor: isDark ? '#1A2530' : '#F5F7F9',
    marginBottom: SIZES.spacing_sm,
    gap: SIZES.spacing_sm,
  },
  contactTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SIZES.spacing_sm },
  addContact: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: SIZES.spacing_sm },
  addContactText: { fontSize: SIZES.md, fontFamily: 'Poppins_600SemiBold', color: COLORS.accentText, includeFontPadding: false },
  error: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    includeFontPadding: false,
  },
  footer: { flexDirection: 'row', gap: SIZES.spacing_md, marginTop: SIZES.spacing_md },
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
  buttonDone: { backgroundColor: COLORS.success },
  buttonDisabled: { opacity: 0.6 },
}));
