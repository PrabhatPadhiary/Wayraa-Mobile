import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, { Keyframe, FadeIn } from 'react-native-reanimated';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { formatDateRange, dayCount } from '../utils/tripDates';
import { MAX_TRAVELLERS } from './TravellerStepper';
import { ticketColours, nightTicket } from '../utils/ticketColours';
import PlaceImage from './PlaceImage';
import PhotoCredit from './PhotoCredit';

/**
 * The Create trip form as a travel ticket: a pastel card with the trip's
 * name on a tilted black label, where it's going, a torn-ticket perforation,
 * then when (dates) and who (travellers). Picking dates thumps a passport
 * stamp onto the corner.
 *
 * Each destination gets its own colour (from its placeId), with a second
 * ticket peeking out behind it.
 *
 * The place's photo sits in a window at the top of the ticket (a picked
 * card's photo flies into it: `photoHidden` until it lands, and
 * `onPhotoLayout` says where it is on screen).
 *
 * `bare`: no outer margins (a copy drawn over the real one, for Create's flip).
 *
 * `readOnly`: a trip you're looking at, not making (an invite on Join trip):
 * the name is plain text, no Change, dates just shown, and `who` (a node:
 * who's going) in place of the travellers stepper. `badge` replaces
 * "TRIP PASS" on the photo ("INVITE").
 *
 * ref: { focusName(), measure(cb), measurePhoto(cb) }: cb({ x, y, width, height })
 * in window coordinates, or cb(null).
 */

/**
 * The ticket's outline: a rounded card with a half circle cut out of each
 * side at the perforation (really cut: the page shows through).
 */
function ticketPath(w, h, cy, r = NOTCH / 2, R = RADIUS) {
  return [
    `M${R},0 H${w - R} A${R},${R} 0 0 1 ${w},${R}`,
    `V${cy - r} A${r},${r} 0 0 0 ${w},${cy + r}`,
    `V${h - R} A${R},${R} 0 0 1 ${w - R},${h}`,
    `H${R} A${R},${R} 0 0 1 0,${h - R}`,
    `V${cy + r} A${r},${r} 0 0 0 0,${cy - r}`,
    `V${R} A${R},${R} 0 0 1 ${R},0 Z`,
  ].join(' ');
}

const shortDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).toUpperCase();
};

// The stamp: pressed down hard, a little too big, then settles at an angle.
const STAMP_IN = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 1.8 }, { rotate: '-28deg' }] },
  55: { opacity: 1, transform: [{ scale: 0.92 }, { rotate: '-12deg' }] },
  100: { opacity: 1, transform: [{ scale: 1 }, { rotate: '-14deg' }] },
}).duration(420);

const CreateTripTicket = forwardRef(function CreateTripTicket(
  {
    seed, name, secondary, tripName, onChangeTripName, namePlaceholder, nameMissing,
    startDate, endDate, onPressDates, travelers, onChangeTravelers, onChangeDestination,
    photoUrl, photoHidden, onPhotoLayout, onPhotoLoad, bare,
    readOnly = false, badge = 'TRIP PASS', who,
  },
  ref,
) {
  const styles = useStyles();
  const { colors: COLORS, isDark } = useTheme();
  const nameRef = useRef(null);
  // The card's size and where the perforation runs, for its outline.
  const [box, setBox] = useState(null);
  const [perfY, setPerfY] = useState(null);
  const photoRef = useRef(null);
  const measurePhoto = () => {
    photoRef.current?.measureInWindow?.((x, y, width, height) => {
      if (width) onPhotoLayout?.({ x, y, width, height });
    });
  };
  const wrapRef = useRef(null);
  const inWindow = (node, cb) => {
    if (!node?.measureInWindow) { cb(null); return; }
    node.measureInWindow((x, y, width, height) => cb(width ? { x, y, width, height } : null));
  };
  useImperativeHandle(ref, () => ({
    focusName: () => nameRef.current?.focus(),
    measure: (cb) => inWindow(wrapRef.current, cb),
    measurePhoto: (cb) => inWindow(photoRef.current, cb),
  }), []);
  // Dark mode: the same ticket at night (deep card, pastel ink).
  const day = ticketColours(name || seed || '');
  const front = isDark ? nightTicket(day.front) : day.front;
  const back = isDark ? nightTicket(day.back) : day.back;
  const hasDates = !!startDate && !!endDate;
  const days = dayCount(startDate, endDate);
  const step = (n) => {
    const next = Math.min(MAX_TRAVELLERS, Math.max(1, travelers + n));
    if (next === travelers) return;
    Haptics.selectionAsync().catch(() => {});
    onChangeTravelers(next);
  };

  return (
    <View ref={wrapRef} collapsable={false} style={!bare && styles.wrap}>
      {/* Another ticket in the pile, peeking out behind. */}
      <View style={[styles.backTicket, { backgroundColor: back.bg }]} />

      <View
        style={styles.ticket}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width !== box?.w || height !== box?.h) setBox({ w: width, h: height });
        }}
      >
        {/* The card itself, drawn with the notches cut out. Until it's been
            measured, a plain card for that first frame. */}
        {box && perfY != null ? (
          <Svg width={box.w} height={box.h} style={styles.outline} pointerEvents="none">
            <Path d={ticketPath(box.w, box.h, perfY + NOTCH / 2)} fill={front.bg} />
          </Svg>
        ) : (
          <View style={[styles.outline, styles.plainCard, { backgroundColor: front.bg }]} />
        )}
        {/* ── The place's photo, in a window ── */}
        <View
          ref={photoRef}
          collapsable={false}
          onLayout={measurePhoto}
          style={[styles.photo, { backgroundColor: back.bg }]}
        >
          {photoUrl ? (
            <View style={[styles.fill, photoHidden && styles.hidden]}>
              <PlaceImage source={{ uri: photoUrl }} style={styles.fill} contentFit="cover" onLoad={onPhotoLoad} />
              <View style={styles.credit}><PhotoCredit uri={photoUrl} /></View>
            </View>
          ) : (
            <View style={[styles.fill, styles.photoEmpty]}>
              <Ionicons name="airplane" size={34} color={back.ink} />
            </View>
          )}

          {/* On the photo: just the ticket's badge (the photo stays clear). */}
          <View style={[styles.brand, { backgroundColor: front.bg }]}>
            <Ionicons name="airplane" size={11} color={front.ink} />
            <Text style={[styles.brandText, { color: front.ink }]}>{badge}</Text>
          </View>
        </View>

        {/* ── Top: the trip's name (tap to rename), then where ── */}
        <View style={styles.top}>
          {readOnly ? (
            <View style={[styles.nameRow, hasDates && styles.nameRowBesideStamp]}>
              <Text style={styles.nameInput} numberOfLines={1} accessibilityRole="header">{tripName}</Text>
            </View>
          ) : (
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => nameRef.current?.focus()}
            style={[styles.nameRow, hasDates && styles.nameRowBesideStamp]}
            accessibilityRole="none"
          >
            <TextInput
              ref={nameRef}
              style={[styles.nameInput, nameMissing && styles.nameInputMissing]}
              value={tripName}
              onChangeText={onChangeTripName}
              placeholder={namePlaceholder || 'Name your trip'}
              placeholderTextColor="rgba(20,23,26,0.35)"
              maxLength={100}
              returnKeyType="done"
              selectionColor={COLORS.textPrimary}
              accessibilityLabel="Trip name"
              accessibilityHint={nameMissing ? 'Required. Give your trip a name.' : 'Tap to rename'}
            />
            <Ionicons name="pencil" size={14} color={front.ink} style={styles.namePencil} />
          </TouchableOpacity>
          )}
          {nameMissing && (
            <View style={styles.pencilRow}>
              <Ionicons name="pencil" size={11} color={COLORS.error} />
              <Text style={[styles.pencilText, { color: COLORS.error }]}>Give your trip a name</Text>
            </View>
          )}

          <TouchableOpacity
            style={styles.placeRow}
            onPress={onChangeDestination}
            disabled={readOnly}
            activeOpacity={0.7}
            accessibilityRole={readOnly ? 'text' : 'button'}
            accessibilityLabel={`Destination: ${[name, secondary].filter(Boolean).join(', ')}${readOnly ? '' : '. Change'}`}
          >
            <Ionicons name="location" size={15} color={COLORS.textPrimary} />
            <Text style={styles.placeText} numberOfLines={1}>
              {[name, secondary].filter(Boolean).join(', ')}
            </Text>
            {!readOnly && <Text style={[styles.change, { color: front.ink }]}>Change</Text>}
          </TouchableOpacity>
        </View>

        {/* ── Tear here ── */}
        <View style={styles.perforation} onLayout={(e) => setPerfY(e.nativeEvent.layout.y)}>
          <View style={[styles.dashes, { borderColor: front.ink }]} />
        </View>

        {/* ── Bottom: when and who ── */}
        <View style={styles.bottom}>
          <TouchableOpacity
            style={styles.when}
            onPress={onPressDates}
            disabled={readOnly}
            activeOpacity={0.7}
            accessibilityRole={readOnly ? 'text' : 'button'}
            accessibilityLabel={hasDates ? `Dates: ${formatDateRange(startDate, endDate)}${readOnly ? '' : '. Change'}` : (readOnly ? 'Dates not set yet' : 'Add dates')}
          >
            <Text style={[styles.label, { color: front.ink }]}>WHEN</Text>
            {hasDates ? (
              <>
                <Text style={styles.value} numberOfLines={1}>{formatDateRange(startDate, endDate)}</Text>
                {!!days && <Text style={styles.sub}>{days} {days === 1 ? 'day' : 'days'}</Text>}
              </>
            ) : (
              <>
                <Text style={styles.value}>{readOnly ? 'Not set yet' : 'Add dates'}</Text>
                <Text style={styles.sub}>{readOnly ? 'the host will pick' : 'or skip for now'}</Text>
              </>
            )}
          </TouchableOpacity>

          <View style={[styles.divider, { backgroundColor: front.ink }]} />

          <View style={styles.who}>
            <Text style={[styles.label, { color: front.ink }]}>WHO</Text>
            {who || (
            <>
            <View style={styles.stepper}>
              <TouchableOpacity
                style={[styles.stepButton, travelers <= 1 && styles.stepOff]}
                onPress={() => step(-1)}
                disabled={travelers <= 1}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="One less traveller"
              >
                <Ionicons name="remove" size={18} color={COLORS.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.count} accessibilityLabel={`${travelers} travellers`}>{travelers}</Text>
              <TouchableOpacity
                style={[styles.stepButton, travelers >= MAX_TRAVELLERS && styles.stepOff]}
                onPress={() => step(1)}
                disabled={travelers >= MAX_TRAVELLERS}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="One more traveller"
              >
                <Ionicons name="add" size={18} color={COLORS.textPrimary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.sub}>{travelers === 1 ? 'Just me' : 'travellers'}</Text>
            </>
            )}
          </View>
        </View>

        {/* The passport stamp: thumps on when the dates are set (again on a change). */}
        {hasDates && (
          <Reanimated.View
            key={`${startDate}-${endDate}`}
            entering={bare ? undefined : STAMP_IN /* the flip's copy: already stamped */}
            pointerEvents="none"
            style={[styles.stamp, { borderColor: front.ink, backgroundColor: front.bg }]}
          >
            <View style={[styles.stampInner, { borderColor: front.ink }]}>
              <Text style={[styles.stampSmall, { color: front.ink }]}>ARRIVAL</Text>
              <Text style={[styles.stampBig, { color: front.ink }]} numberOfLines={1} adjustsFontSizeToFit>
                {(name || '').toUpperCase()}
              </Text>
              <Text style={[styles.stampSmall, { color: front.ink }]}>{shortDate(startDate)}</Text>
            </View>
          </Reanimated.View>
        )}
      </View>
      {nameMissing && (
        <Reanimated.Text entering={FadeIn.duration(160)} style={styles.srOnly} accessibilityLiveRegion="polite">
          Give your trip a name
        </Reanimated.Text>
      )}
    </View>
  );
});

export default CreateTripTicket;

const NOTCH = 26;
const RADIUS = 26;
const PHOTO_HEIGHT = 136;
const PHOTO_INSET = 10;
const STAMP = 86;

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  wrap: {
    marginTop: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_base,
  },
  // Only peeks out at the bottom: kept well below the notches, so what shows
  // through them is the page, not this ticket.
  backTicket: {
    position: 'absolute',
    height: 80,
    bottom: -8,
    left: 12,
    right: 12,
    borderRadius: 26,
    transform: [{ rotate: '2.5deg' }],
  },
  photo: {
    height: PHOTO_HEIGHT,
    margin: PHOTO_INSET,
    marginBottom: 0,
    borderRadius: 18,
    overflow: 'hidden',
  },
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  hidden: {
    opacity: 0,
  },
  photoEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  credit: {
    position: 'absolute',
    left: 8,
    bottom: 6,
  },
  // No background of its own: on iPhone the shadow then follows the drawn
  // outline, notches and all. (Android's shadow needs a solid box, which
  // would fill the notches, so none there.)
  ticket: Platform.select({
    ios: {
      shadowColor: '#2B3F51',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.12,
      shadowRadius: 16,
    },
    default: {},
  }),
  outline: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  plainCard: {
    right: 0,
    bottom: 0,
    borderRadius: RADIUS,
  },
  top: {
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_md,
    paddingBottom: SIZES.spacing_sm,
  },
  brand: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: SIZES.radius_full,
  },
  brandText: {
    fontSize: 10,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1.5,
    includeFontPadding: false,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_sm,
  },
  // Clear of the stamp, which hangs half off the photo's right corner.
  nameRowBesideStamp: {
    paddingRight: 84,
  },
  nameInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    paddingHorizontal: 0,
    fontSize: 24,
    lineHeight: 32,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  nameInputMissing: {
    borderBottomWidth: 2,
    borderBottomColor: COLORS.error,
  },
  namePencil: {
    opacity: 0.7,
  },
  pencilRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 8,
  },
  pencilText: {
    fontSize: 11,
    fontFamily: 'DMMono_400Regular',
    includeFontPadding: false,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  placeText: {
    flex: 1,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  change: {
    fontSize: SIZES.sm,
    fontFamily: 'DMMono_500Medium',
    textDecorationLine: 'underline',
    includeFontPadding: false,
  },
  perforation: {
    height: NOTCH,
    justifyContent: 'center',
  },
  dashes: {
    marginHorizontal: NOTCH / 2 + 6,
    borderTopWidth: 1.5,
    borderStyle: 'dashed',
    opacity: 0.45,
  },
  bottom: {
    flexDirection: 'row',
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_sm,
    paddingBottom: SIZES.spacing_base,
  },
  when: {
    flex: 1.25,
  },
  divider: {
    width: 1,
    marginHorizontal: SIZES.spacing_base,
    opacity: 0.2,
  },
  who: {
    flex: 1,
  },
  label: {
    fontSize: 10,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1.5,
    marginBottom: 4,
    includeFontPadding: false,
  },
  value: {
    fontSize: SIZES.md,
    letterSpacing: -0.2,
    fontFamily: 'DMMono_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  sub: {
    marginTop: 2,
    fontSize: SIZES.sm,
    fontFamily: 'DMMono_400Regular',
    color: 'rgba(20,23,26,0.6)',
    includeFontPadding: false,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.75)',
  },
  stepOff: {
    opacity: 0.4,
  },
  count: {
    minWidth: 22,
    textAlign: 'center',
    fontSize: SIZES.lg,
    fontFamily: 'DMMono_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  stamp: {
    position: 'absolute',
    right: 16,
    // Half on the photo, half on the ticket.
    top: PHOTO_INSET + PHOTO_HEIGHT - STAMP / 2,
    width: STAMP,
    height: STAMP,
    borderRadius: 43,
    borderWidth: 2,
    padding: 3,
    opacity: 0.88,
    transform: [{ rotate: '-14deg' }],
  },
  stampInner: {
    flex: 1,
    borderRadius: 40,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  stampSmall: {
    fontSize: 8,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1.2,
    includeFontPadding: false,
  },
  stampBig: {
    marginVertical: 1,
    fontSize: 13,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 0.5,
    includeFontPadding: false,
  },
  srOnly: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
}));
