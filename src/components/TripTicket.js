import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Pressable, Platform, Dimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { dayCount, daysUntil } from '../utils/tripDates';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import { tripPhase } from './TripBoardingPass';
import { ticketColours, nightTicket } from '../utils/ticketColours';

// The stub's text: the ticket's own ink, green while you're on the trip,
// grey once it's over.
const LIVE_INK = '#2E7D4F';
const DONE_INK = '#5E6B77';

export const TICKET_HEIGHT = 164;
const STUB_WIDTH = 100;
// The stub is a rounded panel inset from the ticket's edges (so it never
// looks cut off where the ticket ends or joins the section below).
const STUB_INSET = 8;
/** How far the tear line (before the stub) is from the right edge. */
export const TICKET_TEAR_FROM_RIGHT = STUB_WIDTH + STUB_INSET * 2 + 1;
const NOTCH = 20;
const RADIUS = 20;
const AVATAR = 26;
const MAX_AVATARS = 3;
const QR = 54;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2–16 Jan", "28 Dec – 3 Jan", or "Not set". */
function shortRange(start, end) {
  const s = start ? new Date(start) : null;
  const e = end ? new Date(end) : null;
  if (!s) return 'Not set';
  if (!e) return `From ${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]}`;
  if (s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear()) {
    return `${s.getUTCDate()}–${e.getUTCDate()} ${MONTHS[s.getUTCMonth()]}`;
  }
  return `${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]} – ${e.getUTCDate()} ${MONTHS[e.getUTCMonth()]}`;
}

/** A place's main name: "Goa, India" → "Goa". */
const shortName = (name) => (name || '').split(',')[0].trim();

/**
 * The trip's route from its own stops, in order: { from, to, via } (via =
 * how many stops between), or { only } for a one-stop trip.
 */
export function ticketRoute(places) {
  const names = (places || []).map(shortName).filter(Boolean);
  if (names.length <= 1) return { only: names[0] || 'Somewhere new' };
  return { from: names[0], to: names[names.length - 1], via: names.length - 2 };
}

/** What the stub says, from the dates: { top, big, bottom, live, done }. */
function stubState(trip) {
  const phase = tripPhase(trip);
  if (phase === 'past') return { top: 'TRIP', big: '✓', bottom: 'DONE', done: true };
  if (phase === 'draft') return { top: 'DATES', big: 'TBD', bottom: 'not set' };
  const until = daysUntil(trip.startDate);
  if (phase === 'now') {
    const total = dayCount(trip.startDate, trip.endDate);
    const day = 1 - until;
    return { top: 'DAY', big: total ? `${day}/${total}` : String(day), bottom: 'ON TRIP', live: true };
  }
  return until === 1
    ? { top: 'DEPARTS', big: '1', bottom: 'DAY' }
    : { top: 'IN', big: String(until), bottom: 'DAYS' };
}

/**
 * The ticket's outline: rounded, with half circles really cut out of the top
 * and bottom edges where the tear line runs (none at the bottom when it's
 * flat: a section attaches there).
 */
function passPath(w, h, nx, flatBottom, r = NOTCH / 2, R = RADIUS) {
  const top = `M${R},0 H${nx - r} A${r},${r} 0 0 0 ${nx + r},0 H${w - R} A${R},${R} 0 0 1 ${w},${R}`;
  if (flatBottom) return `${top} V${h} H0 V${R} A${R},${R} 0 0 1 ${R},0 Z`;
  return `${top} V${h - R} A${R},${R} 0 0 1 ${w - R},${h} H${nx + r} A${r},${r} 0 0 0 ${nx - r},${h} H${R} A${R},${R} 0 0 1 0,${h - R} V${R} A${R},${R} 0 0 1 ${R},0 Z`;
}

/**
 * The trip's ticket, as a boarding pass, in the pastel ticket style of
 * Create trip (same colour for the same place): its route (one stop's name, or
 * first → last stop with "+2 stops" between), the dates, stops, spots and
 * crew as fields, and a stub with what changes (IN 12 DAYS / DAY 1/4 / ✓
 * DONE) and, for people who can invite, a QR code a friend scans to join.
 *
 * @param {object} trip              startDate, endDate, status
 * @param {string[]} places          the stops' names, in route order
 * @param {number} stops
 * @param {number} spots
 * @param {Array} members            [{ userId, name, photoUrl }]
 * @param {number} memberCount
 * @param {string|null} [qrValue]    invite link for the QR
 * @param {() => void} [onPressDates]
 * @param {() => void} [onPressCrew]
 * @param {() => void} [onPressQr]
 * @param {boolean} [flatBottom]     square bottom (a section attaches below)
 * @param {string} [notchColor]     no longer used: the notches are real cut-outs
 */
export default function TripTicket({
  trip,
  places,
  stops,
  spots,
  members = [],
  memberCount,
  qrValue,
  onPressDates,
  onPressCrew,
  onPressQr,
  flatBottom = false,
  notchColor,
}) {
  const styles = useStyles();
  const { colors: COLORS, isDark } = useTheme();
  const stub = stubState(trip);
  // Coloured by the trip's main destination, like its My Trips pass.
  // Dark mode: the same ticket at night (deep card, pastel ink).
  const day = ticketColours(trip?.primaryDestination || (places || [])[0]).front;
  const front = isDark ? nightTicket(day) : day;
  const ink = front.ink;
  const stubInk = stub.done ? DONE_INK : stub.live ? LIVE_INK : ink;
  // The usual width to start with (the screen less the page's side padding),
  // so the notches are cut from the first frame; corrected if different.
  const [w, setW] = useState(() => Math.round(Dimensions.get('window').width - SIZES.spacing_base * 2));
  const shown = members.slice(0, MAX_AVATARS);
  const crew = Math.max(memberCount || 0, members.length, 1);
  const extra = Math.max(0, crew - shown.length);

  const route = ticketRoute(places);
  const days = dayCount(trip.startDate, trip.endDate);
  const dates = shortRange(trip.startDate, trip.endDate);
  // One plane between the places (or after a single place), with the stops
  // in between above it.
  const plane = (via) => (
    <View style={styles.plane}>
      {!!via && <Text style={styles.via} numberOfLines={1}>{via}</Text>}
      <Ionicons name="airplane" size={15} color={ink} />
    </View>
  );

  return (
    <View style={styles.shadow} onLayout={(e) => { const nw = Math.round(e.nativeEvent.layout.width); if (nw !== w) setW(nw); }}>
      {/* The card, drawn with its notches cut out (until measured: a plain one). */}
      {w ? (
        <Svg width={w} height={TICKET_HEIGHT} style={styles.outline} pointerEvents="none">
          <Path d={passPath(w, TICKET_HEIGHT, w - TICKET_TEAR_FROM_RIGHT + 0.5, flatBottom)} fill={front.bg} />
        </Svg>
      ) : (
        <View style={[styles.outline, styles.plain, flatBottom && styles.flat, { backgroundColor: front.bg }]} />
      )}
      <View style={styles.ticket}>
        <View style={styles.main}>
          <View>
            {/* Route: the stop's name, or first → last stop. */}
            {route.only ? (
              <View accessible accessibilityLabel={`Trip to ${route.only}`}>
                <Text style={[styles.routeLabel, { color: ink }]}>TRIP TO</Text>
                <View style={styles.route}>
                  {/* The name on a black label, stuck on at an angle. */}
                  <View style={styles.nameTag}>
                    <Text style={styles.placeOnly} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{route.only}</Text>
                  </View>
                  {plane(null)}
                </View>
              </View>
            ) : (
              <View
                accessible
                accessibilityLabel={`${route.from} to ${route.to}${route.via ? `, ${route.via} more ${route.via === 1 ? 'stop' : 'stops'} between` : ''}`}
              >
                <Text style={[styles.routeLabel, { color: ink }]}>ROUTE</Text>
                <View style={styles.route}>
                  <View style={[styles.nameTag, styles.nameTagShrink]}>
                    <Text style={styles.place} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{route.from}</Text>
                  </View>
                  {plane(route.via ? `+${route.via}` : null)}
                  <View style={[styles.nameTag, styles.nameTagShrink, styles.nameTagOther]}>
                    <Text style={styles.place} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{route.to}</Text>
                  </View>
                </View>
              </View>
            )}

            {/* Dates, on their own line under the place (never cut off). */}
            <TouchableOpacity
              style={styles.datesRow}
              onPress={onPressDates}
              disabled={!onPressDates}
              activeOpacity={0.6}
              hitSlop={6}
              accessibilityRole={onPressDates ? 'button' : undefined}
              accessibilityLabel={`Dates ${dates}${days ? `, ${days} days` : ''}${onPressDates ? '. Change dates' : ''}`}
            >
              <Text style={styles.datesText} numberOfLines={1}>
                {dates}
                {days ? <Text style={styles.datesDays}>{`  ·  ${days} ${days === 1 ? 'day' : 'days'}`}</Text> : null}
              </Text>
              {!!onPressDates && <MaterialCommunityIcons name="pencil" size={14} color={ink} />}
            </TouchableOpacity>
          </View>

          {/* Fields */}
          <View style={styles.fields}>
            <View style={styles.field}>
              <Text style={[styles.label, { color: ink }]}>STOPS</Text>
              <Text style={styles.value}>{stops}</Text>
            </View>
            <View style={styles.field}>
              <Text style={[styles.label, { color: ink }]}>SPOTS</Text>
              <Text style={styles.value}>{spots}</Text>
            </View>
            <TouchableOpacity
              style={styles.field}
              onPress={onPressCrew}
              disabled={!onPressCrew}
              activeOpacity={0.6}
              accessibilityRole={onPressCrew ? 'button' : undefined}
              accessibilityLabel={`${crew} ${crew === 1 ? 'traveller' : 'travellers'}`}
            >
              <Text style={[styles.label, { color: ink }]}>CREW</Text>
              <View style={styles.avatars}>
                {shown.length ? shown.map((m, i) => (
                  <View
                    key={m.userId || i}
                    style={[styles.avatar, { backgroundColor: avatarColorFor(m.name), borderColor: front.bg, marginLeft: i ? -7 : 0, zIndex: MAX_AVATARS - i }]}
                  >
                    {m.photoUrl
                      ? <Image source={{ uri: m.photoUrl }} style={styles.avatarImg} contentFit="cover" />
                      : <Text style={styles.avatarText}>{initialsFor(m.name)}</Text>}
                  </View>
                )) : <Text style={styles.value}>{crew}</Text>}
                {shown.length > 0 && extra > 0 && <Text style={styles.extra}>+{extra}</Text>}
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Tear line */}
        <View style={styles.tear} pointerEvents="none">
          {Array.from({ length: 9 }).map((_, i) => <View key={i} style={[styles.tearDot, { backgroundColor: ink }]} />)}
        </View>

        {/* Stub: the same paper past the tear line (a light tint), with
            what changes printed in the ticket's ink, and the invite QR. */}
        <View style={styles.stub}>
          {/* An ended trip's stub is just the QR: no "TRIP ✓ DONE" above it. */}
          {!(stub.done && qrValue) && (
          <View style={styles.stateWrap} accessible accessibilityLabel={`${stub.top} ${stub.big} ${stub.bottom}`}>
            <View style={styles.stateTopRow}>
              {stub.live && <View style={styles.liveDot} />}
              <Text style={[styles.stateTop, { color: stubInk }]}>{stub.top}</Text>
            </View>
            <Text style={[styles.stateBig, { color: stubInk }, !qrValue && styles.stateBigLarge]} numberOfLines={1} adjustsFontSizeToFit>{stub.big}</Text>
            <Text style={[styles.stateBottom, { color: stubInk }]}>{stub.bottom}</Text>
          </View>
          )}
          {!!qrValue && (
            <Pressable
              style={styles.qrWrap}
              onPress={onPressQr}
              disabled={!onPressQr}
              accessibilityRole="button"
              accessibilityLabel="Invite QR code. A friend scans it to join this trip"
            >
              <View style={styles.qr}>
                <QRCode value={qrValue} size={QR - 8} color={COLORS.textPrimary} backgroundColor={COLORS.white} ecl="L" />
              </View>
              <Text style={[styles.qrLabel, { color: ink }]}>scan to join</Text>
            </Pressable>
          )}
        </View>

      </View>
    </View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  // No background of its own: on iPhone the shadow follows the drawn
  // outline, notches and all (Android's needs a solid box, so none there).
  shadow: Platform.select({
    ios: {
      shadowColor: COLORS.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 10,
    },
    default: {},
  }),
  outline: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  plain: {
    right: 0,
    height: TICKET_HEIGHT,
    borderRadius: RADIUS,
  },
  flat: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },
  ticket: {
    height: TICKET_HEIGHT,
    flexDirection: 'row',
  },
  nameTag: {
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#14171A',
    transform: [{ rotate: '-2deg' }],
  },
  nameTagShrink: {
    flexShrink: 1,
  },
  nameTagOther: {
    transform: [{ rotate: '1.5deg' }],
  },
  main: {
    flex: 1,
    paddingHorizontal: SIZES.spacing_base,
    paddingTop: SIZES.spacing_md + 2,
    paddingBottom: SIZES.spacing_md,
    justifyContent: 'space-between',
  },
  route: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  plane: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  datesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  datesText: {
    flexShrink: 1,
    fontSize: SIZES.base,
    fontFamily: 'DMMono_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  datesDays: {
    fontFamily: 'DMMono_400Regular',
    color: 'rgba(20,23,26,0.55)',
    includeFontPadding: false,
  },
  routeLabel: {
    fontSize: 9,
    lineHeight: 12,
    marginBottom: 3,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1.5,
    includeFontPadding: false,
  },
  place: {
    fontSize: 17,
    lineHeight: 24,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  // A one-stop trip: just its name, bigger.
  placeOnly: {
    fontSize: 22,
    lineHeight: 30,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  via: {
    fontSize: 9,
    lineHeight: 11,
    fontFamily: 'DMMono_500Medium',
    color: COLORS.textPrimary,
    marginBottom: -1,
    includeFontPadding: false,
  },
  fields: {
    flexDirection: 'row',
    gap: SIZES.spacing_lg,
  },
  field: { flexShrink: 0 },
  label: {
    fontSize: 10,
    lineHeight: 13,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1.5,
    includeFontPadding: false,
  },
  value: {
    fontSize: SIZES.lg,
    lineHeight: AVATAR,
    fontFamily: 'DMMono_500Medium',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  avatars: {
    flexDirection: 'row',
    alignItems: 'center',
    height: AVATAR,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarText: {
    fontSize: 9,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  extra: {
    marginLeft: 4,
    fontSize: SIZES.sm,
    fontFamily: 'DMMono_500Medium',
    color: 'rgba(20,23,26,0.6)',
    includeFontPadding: false,
  },
  tear: {
    width: 1,
    marginLeft: STUB_INSET,
    paddingVertical: NOTCH / 2 + 6,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tearDot: {
    width: 1.5,
    height: 5,
    borderRadius: 1,
    opacity: 0.4,
  },
  // The stub: the same paper past the tear line, a light tint of it.
  stub: {
    width: STUB_WIDTH,
    margin: STUB_INSET,
    borderRadius: 14,
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255,255,255,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 6,
  },
  stateWrap: { alignItems: 'center' },
  stateTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: LIVE_INK,
  },
  stateTop: {
    fontSize: 9,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1,
    includeFontPadding: false,
  },
  stateBig: {
    fontSize: 20,
    lineHeight: 24,
    fontFamily: 'DMMono_500Medium',
    includeFontPadding: false,
    maxWidth: STUB_WIDTH - 12,
  },
  stateBigLarge: {
    fontSize: 32,
    lineHeight: 38,
  },
  stateBottom: {
    fontSize: 9,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1,
    includeFontPadding: false,
  },
  qrWrap: { alignItems: 'center' },
  qr: {
    width: QR,
    height: QR,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrLabel: {
    marginTop: 2,
    fontSize: 8,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
}));
