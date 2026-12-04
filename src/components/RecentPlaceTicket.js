import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Path, Line } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { SIZES, PALETTE } from '../constants/theme';
import { ticketPath } from '../utils/ticketShape';
import { placeCode } from './TripBoardingPass';
import { PressScale } from './Motion';

const W = 148;
const H = 112;
const TEAR = 56; // where the notches and the dashed line are
const NOTCH = 7;
const SHAPE = ticketPath(W, H, {
  radius: 18,
  notches: [{ side: 'left', at: TEAR, r: NOTCH }, { side: 'right', at: TEAR, r: NOTCH }],
});
// Slate and orange from the palette, dark enough for white text; taken in
// turn along the row, so two neighbours never match.
const COLOURS = [PALETTE.slateDark, PALETTE.orangeDark, PALETTE.slate, PALETTE.slateInk];

/**
 * Small ticket for a place you looked at before (Home's "Recently explored"),
 * in the style of the trip tickets: its three-letter code, and past the tear
 * line its name and where it is. No photo on purpose: each one is a paid
 * Google request.
 *
 * @param {string} title
 * @param {string} [subtitle]
 * @param {number} index  its place in the row (picks the colour)
 * @param {() => void} onPress
 */
export default function RecentPlaceTicket({ title, subtitle, index = 0, onPress }) {
  return (
    <PressScale
      style={styles.ticket}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
    >
      <Svg width={W} height={H} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Path d={SHAPE} fill={COLOURS[index % COLOURS.length]} />
        <Line
          x1={NOTCH + 8}
          x2={W - NOTCH - 8}
          y1={TEAR}
          y2={TEAR}
          stroke="rgba(255,255,255,0.4)"
          strokeWidth={1.5}
          strokeDasharray="4 4"
        />
      </Svg>
      <View style={styles.top}>
        <Text style={styles.code} maxFontSizeMultiplier={1.1}>{placeCode(title)}</Text>
        <Ionicons name="airplane" size={18} color="rgba(255,255,255,0.75)" />
      </View>
      <View style={styles.bottom}>
        <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.2}>{title}</Text>
        {!!subtitle && <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={1.2}>{subtitle}</Text>}
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  ticket: {
    width: W,
    height: H,
  },
  top: {
    height: TEAR,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SIZES.spacing_base,
  },
  code: {
    fontSize: 24,
    lineHeight: 30,
    fontFamily: 'Poppins_700Bold',
    letterSpacing: 2,
    color: '#ffffff',
    includeFontPadding: false,
  },
  bottom: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SIZES.spacing_base,
  },
  title: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: '#ffffff',
    includeFontPadding: false,
  },
  subtitle: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.85)',
    includeFontPadding: false,
  },
});
