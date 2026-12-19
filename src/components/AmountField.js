import React, { forwardRef, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, Animated, Platform } from 'react-native';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { formatAmountInput } from '../utils/money';

/**
 * The big amount. Typing goes into an invisible input that holds exactly the
 * keys typed (digits and a point), so it never has to be rewritten mid-typing:
 * reformatting it with commas on every key made fast typing drop or lag keys,
 * and the box didn't widen in time (the first digit got cut off). What you see
 * is a label with the commas, sized to its text, and a blinking caret.
 *
 * Long amounts get a smaller size worked out from their length, not
 * adjustsFontSizeToFit: that fits each new number into the width measured
 * for the last one, so while typing it flashed small for a frame and the
 * caret jumped away from it.
 */
const AMOUNT_SIZE = 40;
const AMOUNT_MIN_SIZE = 24;
const AMOUNT_FULL_CHARS = 9; // "50,000.50" still fits at full size
const amountFontSize = (text) => {
  const n = (text || '').length;
  return n <= AMOUNT_FULL_CHARS ? AMOUNT_SIZE : Math.max(AMOUNT_MIN_SIZE, Math.floor((AMOUNT_SIZE * AMOUNT_FULL_CHARS) / n));
};
const AmountField = forwardRef(function AmountField({ value, currency, onChange, inputAccessoryViewID, onSubmitEditing, style, decimals = true, autoFocus = false, accessibilityLabel = 'Amount' }, ref) {
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  const blink = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!focused) return undefined;
    blink.setValue(1);
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(450),
      Animated.timing(blink, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.delay(450),
      Animated.timing(blink, { toValue: 1, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [focused, value, blink]);

  const raw = String(value || '').replace(/,/g, '');
  const fontSize = amountFontSize(value);
  return (
    <View style={[styles.amountRow, style]}>
      <Text style={styles.currency}>{currency}</Text>
      <View style={styles.amountShown}>
        <Text
          style={[styles.amountText, { fontSize }, !value && styles.amountPlaceholder]}
          numberOfLines={1}
        >
          {value || '0'}
        </Text>
        {focused && <Animated.View style={[styles.amountCaret, { height: fontSize, opacity: blink }]} />}
      </View>
      <TextInput
        ref={ref}
        style={styles.amountInputHidden}
        value={raw}
        onChangeText={(t) => onChange(formatAmountInput(t, currency, decimals))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
        autoFocus={autoFocus}
        maxLength={12}
        caretHidden
        contextMenuHidden
        inputAccessoryViewID={inputAccessoryViewID}
        // iPhone: no return key. The number pad has none, so iOS 26 floats a
        // "Next" button above it that counts as keyboard, and a sheet sitting
        // on the keyboard (Add expense) ended up a big gap above the keys.
        returnKeyType={onSubmitEditing && Platform.OS === 'android' ? 'next' : undefined}
        onSubmitEditing={onSubmitEditing}
        blurOnSubmit={false}
        accessibilityLabel={`${accessibilityLabel}${value ? `, ${currency}${value}` : ''}`}
      />
    </View>
  );
});

export default AmountField;

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: SIZES.spacing_xs,
  },
  currency: {
    fontSize: 28,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  amountShown: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  amountText: {
    flexShrink: 1,
    fontSize: AMOUNT_SIZE,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.primary,
    includeFontPadding: false,
  },
  amountPlaceholder: {
    color: COLORS.border,
  },
  amountCaret: {
    width: 2,
    height: 40,
    marginLeft: 2,
    borderRadius: 1,
    backgroundColor: COLORS.primaryFill,
  },
  // Covers the whole row so a tap anywhere on the amount opens the keypad;
  // its own text is invisible (the label above shows the amount).
  amountInputHidden: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    color: 'transparent',
    backgroundColor: 'transparent',
    fontSize: 1,
  },
}));
