import React, { useEffect } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, {
  FadeIn,
  FadeInDown,
  ZoomIn,
  useSharedValue,
  useAnimatedStyle,
  withDelay,
  withRepeat,
  withTiming,
  Easing,
  useReducedMotion,
} from 'react-native-reanimated';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import AgencyPreview from './AgencyPreview';

const POINTS = [
  { icon: 'link-outline', text: 'Send customers one link: your logo and WhatsApp on the plan, no PDF.' },
  { icon: 'swap-horizontal', text: 'Your agency has its own side: a Dashboard and customer trips. Switch account on Profile anytime.' },
  { icon: 'notifications-outline', text: 'Customers tap "Get updates" to follow changes live.' },
];

/**
 * "You're an agency now": after registering. The agency's card springs up,
 * a tick lands on it with a success buzz, two soft rings spread out behind,
 * then what changed, one line at a time. Reduced motion: just fades.
 */
export default function AgencyWelcome({ agency, contacts, visible, onClose, closeLabel = 'Start sending trips' }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const ring = useSharedValue(0);
  const ring2 = useSharedValue(0);

  useEffect(() => {
    if (!visible) return;
    const buzz = setTimeout(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}), 420);
    ring.value = 0;
    ring2.value = 0;
    if (!reduceMotion) {
      const spread = withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.cubic) }), 2, false);
      ring.value = withDelay(420, spread);
      ring2.value = withDelay(720, withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.cubic) }), 2, false));
    }
    return () => clearTimeout(buzz);
  }, [visible, reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rings: invisible until they start, then grow and fade out.
  const ringA = useAnimatedStyle(() => ({
    opacity: ring.value > 0 ? (1 - ring.value) * 0.5 : 0,
    transform: [{ scale: 0.6 + ring.value * 0.9 }],
  }));
  const ringB = useAnimatedStyle(() => ({
    opacity: ring2.value > 0 ? (1 - ring2.value) * 0.3 : 0,
    transform: [{ scale: 0.6 + ring2.value * 1.2 }],
  }));

  if (!visible || !agency) return null;

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(220)} style={styles.backdrop}>
        <View style={[styles.content, { paddingTop: insets.top + SIZES.spacing_xl, paddingBottom: insets.bottom + SIZES.spacing_lg }]}>
          <View style={styles.stage}>
            <Animated.View pointerEvents="none" style={[styles.ring, ringA]} />
            <Animated.View pointerEvents="none" style={[styles.ring, ringB]} />
            <Animated.View entering={reduceMotion ? FadeIn : FadeInDown.duration(360).delay(80)} style={styles.cardWrap}>
              <AgencyPreview name={agency.name} city={agency.city} logoUri={agency.logoUrl} contacts={contacts} />
              <Animated.View entering={reduceMotion ? FadeIn.delay(200) : ZoomIn.duration(280).delay(360)} style={styles.tick}>
                <Ionicons name="checkmark" size={22} color={COLORS.white} />
              </Animated.View>
            </Animated.View>
          </View>

          <Animated.Text entering={FadeInDown.duration(360).delay(520)} style={styles.title}>
            You're an agency now
          </Animated.Text>
          <Animated.Text entering={FadeInDown.duration(360).delay(600)} style={styles.subtitle}>
            {agency.name} is on every trip you send.
          </Animated.Text>

          <View style={styles.points}>
            {POINTS.map((p, i) => (
              <Animated.View key={p.icon} entering={FadeInDown.duration(340).delay(720 + i * 90)} style={styles.point}>
                <View style={styles.pointIcon}>
                  <Ionicons name={p.icon} size={17} color={COLORS.white} />
                </View>
                <Text style={styles.pointText}>{p.text}</Text>
              </Animated.View>
            ))}
          </View>

          <Animated.View entering={FadeIn.duration(300).delay(1050)} style={styles.footer}>
            <TouchableOpacity style={styles.button} onPress={onClose} activeOpacity={0.9} accessibilityRole="button">
              <Text style={styles.buttonText}>{closeLabel}</Text>
              <Ionicons name="arrow-forward" size={18} color={COLORS.white} />
            </TouchableOpacity>
          </Animated.View>
        </View>
      </Animated.View>
    </Modal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: COLORS.inkFill },
  content: { flex: 1, paddingHorizontal: SIZES.spacing_lg, justifyContent: 'center' },
  stage: { alignItems: 'center', justifyContent: 'center', marginBottom: SIZES.spacing_xl },
  ring: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    borderWidth: 2,
    borderColor: COLORS.accent,
  },
  cardWrap: { alignSelf: 'stretch' },
  tick: {
    position: 'absolute',
    top: -14,
    right: -10,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.success,
    borderWidth: 3,
    borderColor: COLORS.textPrimary,
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    textAlign: 'center',
    includeFontPadding: false,
  },
  subtitle: {
    marginTop: 6,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.72)',
    textAlign: 'center',
    includeFontPadding: false,
  },
  points: { marginTop: SIZES.spacing_xl, gap: SIZES.spacing_md },
  point: { flexDirection: 'row', alignItems: 'center', gap: SIZES.spacing_md },
  pointIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.01)' : 'rgba(255,255,255,0.1)',
  },
  pointText: {
    flex: 1,
    fontSize: SIZES.sm,
    lineHeight: 20,
    fontFamily: 'Poppins_400Regular',
    color: 'rgba(255,255,255,0.88)',
    includeFontPadding: false,
  },
  footer: { marginTop: SIZES.spacing_xl },
  button: {
    height: 54,
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
  },
  buttonText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },
}));
