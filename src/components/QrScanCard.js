import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Linking, ActivityIndicator } from 'react-native';
import { CameraView, Camera, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { useIsFocused } from '@react-navigation/native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
  useReducedMotion,
  FadeIn,
  FadeOut,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { PALETTE } from '../constants';

/*
 * Scan a trip's invite QR right on the page: a dark card with a viewfinder.
 * Tapping it turns the camera on inside the card (no full-screen camera);
 * a QR that reads gets a light tick and is handed to `onScan(text)`, which
 * returns true when it was a Wayraa invite. Anything else gets a short
 * "not an invite" note and scanning carries on. Under the card, "Choose
 * from photos" reads a QR from a screenshot (invites are often sent as one).
 *
 * The camera is only mounted while scanning and while the screen is in
 * front (expo-camera: one preview at a time, unmount when unfocused).
 */

const CARD_H = 300;
const FRAME = 140;
const NOT_INVITE = 'That QR isn\'t a Wayraa trip invite.';

export default function QrScanCard({ onScan }) {
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [torch, setTorch] = useState(false);
  const [note, setNote] = useState('');
  const [readingPhoto, setReadingPhoto] = useState(false);
  // Codes keep firing while one stays in view: handle each once.
  const lastCode = useRef(null);
  const noteTimer = useRef(null);
  useEffect(() => () => clearTimeout(noteTimer.current), []);

  const flashNote = (text) => {
    setNote(text);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(''), 2600);
  };

  const handle = (text) => {
    if (onScan?.(text)) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setScanning(false);
      setTorch(false);
      return true;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    flashNote(NOT_INVITE);
    return false;
  };

  const start = async () => {
    setNote('');
    lastCode.current = null;
    let granted = permission?.granted;
    if (!granted && permission?.canAskAgain !== false) granted = (await requestPermission())?.granted;
    if (granted) {
      Haptics.selectionAsync().catch(() => {});
      setScanning(true);
    }
  };

  const stop = () => {
    setScanning(false);
    setTorch(false);
  };

  const onBarcodeScanned = ({ data }) => {
    if (!data || data === lastCode.current) return;
    lastCode.current = data;
    handle(data);
  };

  const fromPhotos = async () => {
    if (readingPhoto) return;
    setNote('');
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const uri = picked?.assets?.[0]?.uri;
    if (picked.canceled || !uri) return;
    setReadingPhoto(true);
    try {
      const found = await Camera.scanFromURLAsync(uri, ['qr']);
      const codes = (found || []).map((c) => c.data).filter(Boolean);
      if (codes.length === 0) {
        flashNote('No QR code found in that photo.');
        return;
      }
      if (!codes.some((c) => onScan?.(c))) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        flashNote(NOT_INVITE);
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      stop();
    } catch {
      flashNote('Couldn\'t read that photo.');
    } finally {
      setReadingPhoto(false);
    }
  };

  // The scan line sweeping the frame while the camera is on.
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (scanning && !reduced) {
      sweep.value = 0;
      sweep.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.quad) }), -1, true);
    } else {
      sweep.value = 0.5;
    }
  }, [scanning, reduced, sweep]);
  const lineStyle = useAnimatedStyle(() => ({ transform: [{ translateY: sweep.value * (FRAME - 4) }] }));

  const blocked = permission && !permission.granted && permission.canAskAgain === false;
  const cameraOn = scanning && focused;
  // The frame is white over the camera, slate on the light card.
  const cornerColor = scanning ? COLORS.white : COLORS.primaryLight;

  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.card, scanning && styles.cardLive, pressed && !scanning && styles.cardPressed]}
        onPress={scanning ? undefined : (blocked ? () => Linking.openSettings() : start)}
        accessibilityRole="button"
        accessibilityLabel={scanning ? 'Scanning for a QR code' : 'Scan a trip QR code'}
      >
        {cameraOn && (
          <CameraView
            style={styles.camera}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={onBarcodeScanned}
          />
        )}
        {/* Shade everything outside the viewfinder so only the square reads clearly. */}
        {cameraOn && (
          <View style={styles.mask} pointerEvents="none">
            <View style={styles.shade} />
            <View style={styles.maskRow}>
              <View style={styles.shade} />
              <View style={styles.hole} />
              <View style={styles.shade} />
            </View>
            <View style={styles.shade} />
          </View>
        )}

        <View style={styles.frame} pointerEvents="none">
          <View style={[styles.corner, styles.tl, { borderColor: cornerColor }]} />
          <View style={[styles.corner, styles.tr, { borderColor: cornerColor }]} />
          <View style={[styles.corner, styles.bl, { borderColor: cornerColor }]} />
          <View style={[styles.corner, styles.br, { borderColor: cornerColor }]} />
          {scanning ? (
            <Animated.View style={[styles.line, lineStyle]} />
          ) : (
            <Ionicons name={blocked ? 'videocam-off-outline' : 'qr-code-outline'} size={56} color={COLORS.primary} />
          )}
        </View>

        {!scanning && (
          <View style={styles.caption} pointerEvents="none">
            <Text style={styles.captionTitle}>{blocked ? 'Camera is off for Wayraa' : 'Scan a trip QR'}</Text>
            <Text style={styles.captionText}>
              {blocked ? 'Turn it on in Settings to scan.' : 'Point at the QR on a friend\'s trip ticket.'}
            </Text>
            <View style={styles.scanPill}>
              <Ionicons name={blocked ? 'settings-outline' : 'scan-outline'} size={15} color={COLORS.white} />
              <Text style={styles.scanPillText}>{blocked ? 'Open Settings' : 'Tap to scan'}</Text>
            </View>
          </View>
        )}

        {scanning && (
          <>
            <Pressable
              style={[styles.roundButton, styles.closeButton]}
              onPress={stop}
              accessibilityLabel="Stop scanning"
              hitSlop={8}
            >
              <Ionicons name="close" size={20} color={COLORS.white} />
            </Pressable>
            <Pressable
              style={[styles.roundButton, styles.torchButton, torch && styles.torchOn]}
              onPress={() => setTorch((t) => !t)}
              accessibilityLabel={torch ? 'Turn off the torch' : 'Turn on the torch'}
              hitSlop={8}
            >
              <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={18} color={torch ? COLORS.primary : COLORS.white} />
            </Pressable>
          </>
        )}

        {!!note && (
          <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={styles.note} pointerEvents="none">
            <Text style={styles.noteText}>{note}</Text>
          </Animated.View>
        )}
      </Pressable>

      <Pressable
        style={({ pressed }) => [styles.photosButton, pressed && styles.photosPressed]}
        onPress={fromPhotos}
        disabled={readingPhoto}
        accessibilityRole="button"
        hitSlop={8}
      >
        {readingPhoto ? (
          <ActivityIndicator size="small" color={COLORS.primaryLight} />
        ) : (
          <Ionicons name="images-outline" size={18} color={COLORS.accent} />
        )}
        <View style={styles.photosLabel}>
          <Text style={styles.photosTitle}>Choose from photos</Text>
          <Text style={styles.photosHint}>Got the QR as a screenshot?</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
      </Pressable>
    </View>
  );
}

const CORNER = 26;
const BORDER = 3;

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  // minHeight, not height: frame + caption stack in normal flow, so a
  // taller Android text box grows the card instead of overlapping the frame.
  card: {
    minHeight: CARD_H,
    paddingVertical: SIZES.spacing_base,
    borderRadius: SIZES.radius_xl,
    overflow: 'hidden',
    backgroundColor: PALETTE.frost,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Camera on: no border around the picture.
  cardLive: {
    borderWidth: 0,
    backgroundColor: COLORS.primaryFill,
  },
  cardPressed: {
    backgroundColor: PALETTE.frostDeep,
  },
  camera: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  // The frame sits dead centre (equal padding, nothing else in flow while
  // scanning), so a centred hole of the same size lines up with it.
  mask: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  maskRow: {
    flexDirection: 'row',
    height: FRAME,
  },
  shade: {
    flex: 1,
    backgroundColor: 'rgba(8,12,20,0.68)',
  },
  hole: {
    width: FRAME,
    height: FRAME,
  },
  frame: {
    width: FRAME,
    height: FRAME,
    alignItems: 'center',
    justifyContent: 'center',
  },
  corner: {
    position: 'absolute',
    width: CORNER,
    height: CORNER,
  },
  tl: { top: 0, left: 0, borderTopWidth: BORDER, borderLeftWidth: BORDER, borderTopLeftRadius: 10 },
  tr: { top: 0, right: 0, borderTopWidth: BORDER, borderRightWidth: BORDER, borderTopRightRadius: 10 },
  bl: { bottom: 0, left: 0, borderBottomWidth: BORDER, borderLeftWidth: BORDER, borderBottomLeftRadius: 10 },
  br: { bottom: 0, right: 0, borderBottomWidth: BORDER, borderRightWidth: BORDER, borderBottomRightRadius: 10 },
  line: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 2,
    borderRadius: 1,
    backgroundColor: COLORS.accent,
  },
  caption: {
    alignSelf: 'stretch',
    marginTop: SIZES.spacing_base,
    paddingHorizontal: SIZES.spacing_base,
    alignItems: 'center',
  },
  captionTitle: {
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  captionText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  scanPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: 8,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.accent,
  },
  scanPillText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  roundButton: {
    position: 'absolute',
    top: SIZES.spacing_md,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  closeButton: { left: SIZES.spacing_md },
  torchButton: { right: SIZES.spacing_md },
  torchOn: { backgroundColor: COLORS.surface },
  note: {
    position: 'absolute',
    left: SIZES.spacing_base,
    right: SIZES.spacing_base,
    bottom: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_sm,
    paddingHorizontal: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
  },
  noteText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.white,
    textAlign: 'center',
    includeFontPadding: false,
  },
  photosButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginTop: SIZES.spacing_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  photosPressed: {
    backgroundColor: PALETTE.frostLight,
  },
  photosLabel: {
    flex: 1,
  },
  photosTitle: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  photosHint: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
}));
