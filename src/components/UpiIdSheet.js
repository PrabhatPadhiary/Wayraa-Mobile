import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import KeyboardSheet from './KeyboardSheet';
import { updateMyUpiId } from '../services';
import { isValidUpiId, normalizeUpiId, MAX_UPI_ID } from '../utils/upi';

/**
 * "Your UPI ID": a small sheet on the keyboard (Settings, and the Budget
 * tab's "Add your UPI ID" nudge). Friends on your trips see it, so they can
 * pay you back from the Budget tab in one tap. Empty + Save removes it.
 *
 * @param {boolean} visible
 * @param {string|null} upiId   the saved one
 * @param {(saved: string|null) => void} onSaved
 * @param {() => void} onClose
 */
export default function UpiIdSheet({ visible, upiId, onSaved, onClose }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (!visible) return;
    setDraft(upiId || '');
    setSaving(false);
    setError('');
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = normalizeUpiId(draft);
  const changed = value !== (upiId || '');
  const canSave = changed && !saving && (value === '' || isValidUpiId(value));

  const save = async () => {
    if (!changed) { onClose(); return; }
    if (value && !isValidUpiId(value)) {
      setError("That doesn't look like a UPI ID. It should look like name@bank.");
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await updateMyUpiId(value);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onSaved?.(saved);
      onClose();
    } catch (e) {
      setError(e?.message || 'Could not save. Please try again.');
      setSaving(false);
    }
  };

  const main = (
    <View>
      <View style={styles.header}>
        <Text style={styles.title}>Your UPI ID</Text>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button">
          <Text style={styles.cancel}>Cancel</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.hint}>
        People on your trips can pay you back from the Budget tab with their UPI app. Only they see it.
      </Text>

      <View style={[styles.inputBox, !!draft && styles.inputBoxActive, !!error && styles.inputBoxError]}>
        <TextInput
          ref={inputRef}
          style={styles.input}
          value={draft}
          onChangeText={(t) => { setDraft(t); if (error) setError(''); }}
          placeholder="name@okhdfcbank"
          placeholderTextColor={COLORS.textMuted}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          maxLength={MAX_UPI_ID}
          returnKeyType="done"
          onSubmitEditing={save}
          accessibilityLabel="Your UPI ID"
        />
        <TouchableOpacity
          style={[styles.send, canSave && styles.sendOn]}
          onPress={save}
          disabled={!canSave}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={value ? 'Save UPI ID' : 'Remove UPI ID'}
        >
          {saving
            ? <ActivityIndicator size="small" color={COLORS.white} />
            : <Ionicons name="checkmark" size={20} color={canSave ? COLORS.white : COLORS.textMuted} />}
        </TouchableOpacity>
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}
      {!error && !!upiId && !value && (
        <Text style={styles.note}>Saving empty removes your UPI ID.</Text>
      )}
    </View>
  );

  return (
    <KeyboardSheet
      visible={visible}
      view="main"
      main={main}
      onClose={onClose}
      onBack={onClose}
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
    marginBottom: SIZES.spacing_xs,
  },
  title: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  cancel: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hint: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    lineHeight: 19,
    marginBottom: SIZES.spacing_md,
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
  inputBoxError: {
    borderColor: COLORS.error,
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
  error: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
  },
  note: {
    marginTop: SIZES.spacing_sm,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
  },
}));
