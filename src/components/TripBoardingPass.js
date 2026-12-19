import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated, Platform, Dimensions } from 'react-native';
import Svg, { Path, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import { ticketPath } from '../utils/ticketShape';
import TicketShadow from './TicketShadow';
import useHoldPress, { HOLD_MS } from '../hooks/useHoldPress';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { dayCount, daysUntil } from '../utils/tripDates';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import { formatMoney } from '../utils/money';
import { ticketColours, nightTicket } from '../utils/ticketColours';

// The stub's text: the ticket's own ink, green while you're on the trip,
// grey once it's over.
const LIVE_INK = '#2E7D4F';
const LIVE_INK_DARK = '#6FCF97';

// Your part in the trip, as the Travellers sheet names it.
const ROLES = {
  owner: { label: 'Owner' },
  member: { label: 'Editor' },
  viewer: { label: 'Viewer' },
};
const DONE_INK = '#5E6B77';
const DONE_INK_DARK = '#9AA7B3';

export const PASS_HEIGHT = 174;
// The card's thickness: its face sits this much above a darker edge, so
// each pass reads as a real piece of card, not a flat sticker.
const EDGE = 4;

/** A colour a step darker towards its ink ("#F8C49C" + "#7A3410" → the edge). */
function mix(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
const STUB_WIDTH = 92;
// The stub is a rounded panel inset from the pass's edges, like the trip
// page's ticket (so the one becomes the other without a change).
const STUB_INSET = 8;
// White between the tear line and the photo stub: just wider than the
// notch's reach, so the cut-out never takes a bite of the photo.
const STUB_GAP = 11;
/** How far the tear line (the dots before the photo stub) is from the right edge. */
export const TEAR_FROM_RIGHT = STUB_WIDTH + STUB_GAP + 1;
const NOTCH = 22;
const RADIUS = 20;
/** The pass's outline, for a tip's spotlight: its corners and its two notches. */
export const PASS_TIP_SHAPE = {
  radius: RADIUS,
  notches: [
    { side: 'top', at: TEAR_FROM_RIGHT, fromEnd: true, r: NOTCH / 2 },
    { side: 'bottom', at: TEAR_FROM_RIGHT, fromEnd: true, r: NOTCH / 2 },
  ],
};
// Android's shadow, drawn in the pass's shape (TicketShadow).
const ANDROID_SHADOW = [
  { y: 2, blur: 3, alpha: 0.16 },
  { y: 6, blur: 10, alpha: 0.1 },
  { y: 16, blur: 26, alpha: 0.18 },
];
const AVATAR = 22;
const PLANE = 16;


/** A stretch of the dotted route: `share` of the line's room, dots spread evenly. */
function RouteDots({ share, total, ink }) {
  const styles = useStyles();
  const n = Math.max(1, Math.round(total * share));
  return (
    <View style={[styles.routeLine, { flex: share }]}>
      {Array.from({ length: n }).map((_, i) => <View key={i} style={[styles.routeDot, { backgroundColor: ink }]} />)}
    </View>
  );
}
const MAX_AVATARS = 3;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The destination's main name: "Goa, India" → "Goa". */
export function placeName(trip) {
  const raw = trip.primaryDestination
    || (Array.isArray(trip.stops) && trip.stops[0]?.name)
    || '';
  return raw.split(',')[0].trim();
}

/** The trip's stops in route order, by name (list trips: `stops`; the trip page: `destinations`). */
function stopNames(trip) {
  const list = Array.isArray(trip.stops) && trip.stops.length
    ? trip.stops
    : [...(trip.destinations || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return list.map((d) => (d?.name || '').split(',')[0].trim()).filter(Boolean);
}

/**
 * How far along the trip is, 0..1, for the plane on the route: at the start
 * until it begins, then a step a day, at the end once it's over.
 */
function routeProgress(trip) {
  const phase = tripPhase(trip);
  if (phase === 'past') return 1;
  if (phase !== 'now') return 0;
  const total = dayCount(trip.startDate, trip.endDate);
  if (!total || total < 2) return 0.5;
  const dayNo = 1 - daysUntil(trip.startDate);
  return Math.min(1, Math.max(0, (dayNo - 1) / (total - 1)));
}

/**
 * A three-letter code for a place, like an airport code: "Goa" → "GOA",
 * "New Delhi" → "NDE", "Rann of Kutch" → "ROK".
 */
export function placeCode(name) {
  const words = (name || '').toUpperCase().replace(/[^A-Z\s]/g, '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return '···';
  if (words.length >= 3) return words.slice(0, 3).map((w) => w[0]).join('');
  if (words.length === 2) return (words[0][0] + words[1].slice(0, 2)).padEnd(3, words[1][0]);
  return words[0].slice(0, 3);
}

/** "12–18 Dec", "28 Dec – 3 Jan", "From 12 Dec", or "Not set"; `withYear` adds " ’26". */
function shortRange(trip, withYear) {
  const s = trip.startDate ? new Date(trip.startDate) : null;
  const e = trip.endDate ? new Date(trip.endDate) : null;
  if (!s) return 'Not set';
  const year = withYear ? ` ’${String(s.getUTCFullYear()).slice(2)}` : '';
  if (!e) return `From ${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]}${year}`;
  if (s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear()) {
    return `${s.getUTCDate()}–${e.getUTCDate()} ${MONTHS[s.getUTCMonth()]}${year}`;
  }
  return `${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]} – ${e.getUTCDate()} ${MONTHS[e.getUTCMonth()]}${year}`;
}

/**
 * Where a trip stands, from its dates: 'now' (started, not ended), 'upcoming'
 * (dated, not started), 'draft' (no dates yet) or 'past' (ended or completed).
 */
export function tripPhase(trip) {
  const status = (trip.status || '').toLowerCase();
  const until = daysUntil(trip.startDate);
  const left = trip.endDate ? daysUntil(trip.endDate) : null;
  if (status === 'completed' || (left !== null && left < 0)) return 'past';
  if (until === null) return 'draft';
  return until > 0 ? 'upcoming' : 'now';
}

const tonesFor = (COLORS, isDark) => ({
  todo: COLORS.accentText,
  info: COLORS.primaryLight,
  done: isDark ? COLORS.success : '#2F7A52',
  over: COLORS.error,
});

/**
 * What still needs doing on an upcoming or ongoing trip, from the list's
 * `summary`, most useful first, at most two: days without a plan, packing
 * (from a week out), the checklist, then the budget. "All days planned"
 * when nothing is left. Empty for past trips, drafts and older backends.
 *
 * @returns {Array<{ key, icon, text, tone: 'todo'|'info'|'done'|'over' }>}
 */
export function tripAttention(trip) {
  const s = trip.summary;
  const phase = tripPhase(trip);
  if (!s || (phase !== 'upcoming' && phase !== 'now')) return [];
  const out = [];
  const total = dayCount(trip.startDate, trip.endDate);
  const until = daysUntil(trip.startDate);
  const unplanned = total ? Math.max(0, total - (s.plannedDays || 0)) : 0;
  if (unplanned > 0) {
    out.push({
      key: 'plan',
      icon: 'calendar-outline',
      text: s.plannedDays ? `${unplanned} ${unplanned === 1 ? 'day' : 'days'} unplanned` : 'No days planned yet',
      tone: 'todo',
    });
  }
  if (s.packingTotal > 0 && s.packingDone < s.packingTotal && until !== null && until <= 7) {
    out.push({ key: 'pack', icon: 'bag-handle-outline', text: `Packing ${s.packingDone}/${s.packingTotal}`, tone: 'todo' });
  } else if (s.checklistTotal > 0 && s.checklistDone < s.checklistTotal) {
    out.push({ key: 'list', icon: 'checkbox-outline', text: `Checklist ${s.checklistDone}/${s.checklistTotal}`, tone: 'info' });
  }
  const budget = Number(trip.totalBudget) || 0;
  const spent = Number(s.spent) || 0;
  if (budget > 0 && spent > budget) {
    out.push({ key: 'money', icon: 'alert-circle-outline', text: `${formatMoney(spent - budget, trip.currency)} over budget`, tone: 'over' });
  } else if (spent > 0) {
    out.push({
      key: 'money',
      icon: 'wallet-outline',
      text: budget ? `${formatMoney(spent, trip.currency)} of ${formatMoney(budget, trip.currency)}` : `${formatMoney(spent, trip.currency)} spent`,
      tone: 'info',
    });
  }
  if (out.length === 0 && total) {
    out.push({ key: 'ready', icon: 'checkmark-circle', text: 'All days planned', tone: 'done' });
  }
  return out.slice(0, 2);
}

/**
 * What the stub says: a small label, a large value, a line under it, an
 * optional progress (0..1) while the trip is on, and whether it's live or done.
 */
function stubInfo(trip) {
  const status = (trip.status || '').toLowerCase();
  const until = daysUntil(trip.startDate);
  const left = trip.endDate ? daysUntil(trip.endDate) : null;
  const total = dayCount(trip.startDate, trip.endDate);

  if (status === 'completed' || (left !== null && left < 0)) {
    const d = new Date(trip.endDate || trip.startDate || trip.createdAt || Date.now());
    return { label: 'LANDED', value: MONTHS[d.getUTCMonth()].toUpperCase(), sub: String(d.getUTCFullYear()), done: true, a11y: 'Completed' };
  }
  if (until === null) {
    return { label: 'DATES', value: 'TBD', sub: 'not set', a11y: 'No dates yet' };
  }
  if (until === 1) {
    return { label: 'DEPARTS', value: 'Tomorrow', small: true, a11y: 'Starts tomorrow' };
  }
  if (until > 0) {
    return { label: 'DEPARTS IN', value: String(until), sub: 'DAYS', a11y: `Starts in ${until} days` };
  }
  if (until === 0) {
    return { label: 'DEPARTS', value: 'Today', sub: 'bon voyage', small: true, a11y: 'Starts today' };
  }
  const dayNo = 1 - until;
  return {
    label: 'ON TRIP · DAY',
    value: String(dayNo),
    sub: total ? `OF ${total}` : '',
    progress: total ? Math.min(1, dayNo / total) : null,
    live: true,
    a11y: total ? `Day ${dayNo} of ${total}` : `Day ${dayNo}`,
  };
}

/**
 * A trip as a boarding pass: on the left the place code, trip name and the
 * dates / length / travellers fields; past a perforated tear line, a photo
 * stub with the countdown (or "Day 3 of 5" while on the trip, "Landed" after).
 * A tag says whether it's your trip or one you joined (and who hosts it).
 *
 * @param {object}  trip       a trip from GET /api/Trips
 * @param {string|null} imageUri   no longer shown (the stub has no photo)
 * @param {boolean} isOwner
 * @param {string|null} [hostName]   shown on joined trips
 * @param {boolean} [showYear]       add the year to the dates
 * @param {() => void} onPress
 * @param {() => void} [onPressDates]  just the DATES field is a button (the trip page)
 * @param {() => void} [onLongPress]
 * @param {string} [notchColor]     no longer used: the notches are real cut-outs
 * @param {boolean} [flatBottom]    square bottom (another section attaches below)
 * @param {'owner'|'member'|'viewer'} [role]  the trip page: your ROLE in place of
 *   CREW (the page has its own Travellers card)
 */
export default function TripBoardingPass({
  trip,
  imageUri,
  isOwner,
  hostName,
  showYear = false,
  onPress,
  onPressDates,
  onLongPress,
  accessibilityActions,
  onAccessibilityAction,
  flatBottom = false,
  role,
}) {
  const styles = useStyles();
  const { colors: COLORS, isDark } = useTheme();
  const TONES = tonesFor(COLORS, isDark);
  const H = PASS_HEIGHT;
  const { notches } = PASS_TIP_SHAPE;
  // Presses in while held, with a tick when the menu opens.
  const hold = useHoldPress();
  // The pass's width, for its notched white background.
  // Starts as the usual width (the screen less the list's side padding), so
  // the notches are cut from the first frame; corrected if it's different.
  const [passW, setPassW] = useState(() => Math.round(Dimensions.get('window').width - SIZES.spacing_base * 2));

  const place = placeName(trip) || trip.name;
  const code = placeCode(place);
  // Multi-stop trips: a real route, first stop to last ("GOA ··✈·· MUM").
  const stops = stopNames(trip);
  const endCode = stops.length > 1 ? placeCode(stops[stops.length - 1]) : null;
  const toCode = endCode && endCode !== code ? endCode : null;
  const progress = routeProgress(trip);
  const days = dayCount(trip.startDate, trip.endDate);
  const stub = stubInfo(trip);
  // The place's ticket colour (the same on Create and the trip page).
  // Dark mode: the same ticket at night (deep card, pastel ink).
  const day = ticketColours(place).front;
  const front = isDark ? nightTicket(day) : day;
  const ink = front.ink;
  const stubInk = stub.done ? (isDark ? DONE_INK_DARK : DONE_INK) : stub.live ? (isDark ? LIVE_INK_DARK : LIVE_INK) : ink;

  const members = Array.isArray(trip.members) ? trip.members.slice(0, MAX_AVATARS) : [];
  const memberCount = typeof trip.memberCount === 'number' ? trip.memberCount : members.length;
  const extra = Math.max(0, memberCount - members.length);

  const roleInfo = role ? ROLES[String(role).toLowerCase()] || null : null;
  const attention = tripAttention(trip);
  // An agency trip is hosted by the agency (its whole name), not the person.
  const agencyHost = trip.isAgencyTrip ? (trip.agencyName || trip.agency?.name || null) : null;
  const subline = !isOwner && agencyHost ? `By ${agencyHost}`
    : !isOwner && hostName ? `Hosted by ${hostName.split(' ')[0]}` : trip.primaryDestination || '';

  const a11y = [
    trip.name,
    place !== trip.name ? place : null,
    isOwner ? 'Your trip' : `Joined${agencyHost || hostName ? `, hosted by ${agencyHost || hostName}` : ''}`,
    shortRange(trip, true),
    days ? `${days} ${days === 1 ? 'day' : 'days'}` : null,
    roleInfo ? `Your role: ${roleInfo.label}` : memberCount ? `${memberCount} ${memberCount === 1 ? 'traveller' : 'travellers'}` : null,
    stub.a11y,
    ...attention.map((a) => a.text),
  ].filter(Boolean).join(', ');

  return (
    <Animated.View style={[styles.shadow, flatBottom && styles.flatBottom, onLongPress && hold.style]}>
      {!flatBottom && (
        <TicketShadow d={passW ? ticketPath(passW, H, { radius: RADIUS, notches }) : null} w={passW} h={H} layers={ANDROID_SHADOW} />
      )}
      {/* iOS casts one shadow per view: this one's the tight contact shadow
          under the edge (the outer view's is the soft, far one). */}
      <View style={[styles.contactShadow, flatBottom && styles.flatBottom]}>
      <TouchableOpacity
        // The content sits on the face, not on the edge below it.
        style={[styles.pass, !flatBottom && styles.onFace, flatBottom && styles.flatBottom]}
        activeOpacity={0.92}
        disabled={!onPress && !onLongPress}
        onPress={onPress}
        onLongPress={hold.held(onLongPress)}
        onPressIn={onLongPress ? hold.onPressIn : undefined}
        onPressOut={onLongPress ? hold.onPressOut : undefined}
        delayLongPress={HOLD_MS}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint="Long press for more options"
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (w !== passW) setPassW(w);
        }}
      >
        {/* The white ticket, with its two notches cut out (see-through). Plain
            white for the first frame, until its width is known. */}
        {passW ? (
          <Svg width={passW} height={H} style={styles.fill} pointerEvents="none">
            <Defs>
              {/* Light falling on the top of the card, fading out by the middle. */}
              <SvgGradient id="sheen" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={isDark ? 0.08 : 0.42} />
                <Stop offset="0.45" stopColor="#FFFFFF" stopOpacity="0" />
              </SvgGradient>
            </Defs>
            {/* The edge (the card's thickness), peeking out under the face. */}
            {!flatBottom && (
              <Path d={ticketPath(passW, H, { radius: RADIUS, notches })} fill={isDark ? mix(front.bg, '#000000', 0.4) : mix(front.bg, ink, 0.28)} />
            )}
            {[front.bg, 'url(#sheen)'].map((fill) => (
              <Path
                key={fill}
                d={ticketPath(passW, flatBottom ? H : H - EDGE, {
                  radius: RADIUS,
                  flatBottom,
                  notches: notches.filter((n) => !flatBottom || n.side === 'top'),
                })}
                fill={fill}
              />
            ))}
          </Svg>
        ) : (
          <View style={[styles.fill, styles.plainWhite, { backgroundColor: front.bg }]} pointerEvents="none" />
        )}
        {/* Main part */}
        <View style={styles.main}>
          <View style={styles.codeRow}>
            <Text style={[styles.code, { color: ink }]} numberOfLines={1}>{code}</Text>
            {/* The route: dots before and after the plane, which sits where
                the trip is (at the start until it begins, moving along a day
                at a time). In the line, not over it, so it's always centred. */}
            <View style={[styles.route, { height: PLANE }]}>
              {progress > 0 && <RouteDots share={progress} total={toCode ? 5 : 7} ink={ink} />}
              <Ionicons name="airplane" size={PLANE} color={ink} />
              {progress < 1 && <RouteDots share={1 - progress} total={toCode ? 5 : 7} ink={ink} />}
            </View>
            {toCode && <Text style={[styles.code, styles.codeTo, { color: ink }]} numberOfLines={1}>{toCode}</Text>}
            {!isOwner && (
              <View style={[styles.tag, { borderColor: ink }]}>
                <Ionicons name="people" size={10} color={ink} />
                <Text style={[styles.tagText, { color: ink }]}>JOINED</Text>
              </View>
            )}
          </View>

          {/* The trip's name on a black label, stuck on at an angle. */}
          <View style={styles.nameTag}>
            <Text style={styles.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{trip.name}</Text>
          </View>
          {!!subline && <Text style={styles.subline} numberOfLines={1}>{subline}</Text>}
          {attention.length > 0 && (
            <View style={styles.attention}>
              {attention.map((a) => (
                <View key={a.key} style={styles.attentionItem}>
                  <Ionicons name={a.icon} size={12} color={TONES[a.tone]} />
                  <Text style={[styles.attentionText, { color: TONES[a.tone] }]} numberOfLines={1}>{a.text}</Text>
                </View>
              ))}
            </View>
          )}

          <View style={styles.fields}>
            <TouchableOpacity
              style={styles.field}
              onPress={onPressDates}
              disabled={!onPressDates}
              activeOpacity={0.6}
              hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
              accessible={!!onPressDates}
              accessibilityRole={onPressDates ? 'button' : undefined}
              accessibilityLabel={onPressDates ? `Dates ${shortRange(trip, true)}. Change dates` : undefined}
            >
              <View style={styles.fieldLabelRow}>
                <Text style={[styles.fieldLabel, { color: ink }]}>DATES</Text>
                {!!onPressDates && <Ionicons name="pencil" size={10} color={ink} />}
              </View>
              <Text style={styles.fieldValue} numberOfLines={1}>{shortRange(trip, showYear)}</Text>
            </TouchableOpacity>
            <View style={styles.fieldShort}>
              <Text style={[styles.fieldLabel, { color: ink }]}>DAYS</Text>
              <Text style={styles.fieldValue}>{days || '–'}</Text>
            </View>
            {roleInfo ? (
              <View style={styles.fieldShort}>
                <Text style={[styles.fieldLabel, { color: ink }]}>ROLE</Text>
                <Text style={styles.fieldValue} numberOfLines={1}>{roleInfo.label}</Text>
              </View>
            ) : (
              <View style={styles.fieldShort}>
                <Text style={[styles.fieldLabel, { color: ink }]}>CREW</Text>
                {members.length > 0 ? (
                  <View style={styles.avatars}>
                    {members.map((m, i) => (
                      <View
                        key={m.userId || i}
                        style={[styles.avatar, { backgroundColor: avatarColorFor(m.name), borderColor: front.bg, marginLeft: i ? -7 : 0, zIndex: MAX_AVATARS - i }]}
                      >
                        {m.photoUrl ? (
                          <Image source={{ uri: m.photoUrl }} style={styles.avatarImg} contentFit="cover" />
                        ) : (
                          <Text style={styles.avatarText}>{initialsFor(m.name)}</Text>
                        )}
                      </View>
                    ))}
                    {extra > 0 && <Text style={styles.extra}>+{extra}</Text>}
                  </View>
                ) : (
                  <Text style={styles.fieldValue}>{trip.travelersCount || 1}</Text>
                )}
              </View>
            )}
          </View>
        </View>

        {/* Tear line: dots between two notches cut into the edges. */}
        <View style={styles.tear} pointerEvents="none">
          {Array.from({ length: 9 }).map((_, i) => <View key={i} style={[styles.tearDot, { backgroundColor: ink }]} />)}
        </View>

        {/* Stub: the same paper past the tear line (a light tint), with the
            countdown printed on it in the ticket's ink. */}
        <View style={styles.stub}>
          <View style={styles.stubTop}>
            {stub.live && <View style={styles.liveDot} />}
            <Text style={[styles.stubLabel, { color: stubInk }]} numberOfLines={1}>{stub.label}</Text>
          </View>
          <Text style={[styles.stubValue, { color: stubInk }, stub.small && styles.stubValueSmall]} numberOfLines={1} adjustsFontSizeToFit>
            {stub.value}
          </Text>
          {!!stub.sub && <Text style={[styles.stubSub, { color: stubInk }]} numberOfLines={1}>{stub.sub}</Text>}
          {stub.progress != null && (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.max(8, stub.progress * 100)}%` }]} />
            </View>
          )}
        </View>

      </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  // Layered for depth: a soft shadow far below (lifted off the page) and a
  // tight, darker one right under the edge (where it meets it).
  // iOS: the shadows follow what's drawn, notches included. Android can't
  // (elevation shows grey through the notches; a box shadow leaves them
  // light), so it draws its own in the pass's shape: TicketShadow.
  shadow: {
    borderRadius: RADIUS,
    ...Platform.select({
      ios: {
        shadowColor: COLORS.shadow,
        shadowOffset: { width: 0, height: 14 },
        shadowOpacity: 0.2,
        shadowRadius: 18,
      },
      default: {},
    }),
  },
  contactShadow: {
    borderRadius: RADIUS,
    ...Platform.select({
      ios: {
        shadowColor: COLORS.shadow,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 3,
      },
      default: {},
    }),
  },
  // Attached to a section below: square bottom, and no shadow of its own
  // (it would fall across the join; the whole ticket casts one).
  flatBottom: {
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    shadowOpacity: 0,
    boxShadow: 'none',
  },
  pass: {
    height: PASS_HEIGHT,
    flexDirection: 'row',
    borderRadius: RADIUS,
    // No fill: the notched white shape behind the content is the ticket.
    overflow: 'hidden',
  },
  plainWhite: {
    backgroundColor: COLORS.white,
  },
  onFace: {
    paddingBottom: EDGE,
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  main: {
    flex: 1,
    paddingLeft: SIZES.spacing_base + 2,
    paddingRight: SIZES.spacing_md,
    paddingTop: SIZES.spacing_md,
    paddingBottom: SIZES.spacing_md,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_sm,
  },
  code: {
    fontSize: 24,
    lineHeight: 30,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 2,
    includeFontPadding: false,
  },
  route: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  routeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  codeTo: {
    fontSize: 18,
    lineHeight: 30,
    letterSpacing: 1.5,
  },
  routeDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    opacity: 0.4,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
    borderWidth: 1.2,
    transform: [{ rotate: '-3deg' }],
  },
  tagText: {
    fontSize: 9,
    lineHeight: 14,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1,
    includeFontPadding: false,
  },
  attention: {
    flexDirection: 'row',
    gap: SIZES.spacing_md,
    marginTop: 5,
    overflow: 'hidden',
  },
  attentionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 1,
  },
  attentionText: {
    fontSize: 11,
    lineHeight: 15,
    fontFamily: 'Poppins_600SemiBold',
    includeFontPadding: false,
    flexShrink: 1,
  },
  // The trip's name: the biggest words on the pass, on a black label.
  nameTag: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginTop: 4,
    marginBottom: 5,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: '#14171A',
    transform: [{ rotate: '-2deg' }],
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
    elevation: 2,
  },
  name: {
    fontSize: 19,
    lineHeight: 26,
    letterSpacing: -0.2,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  subline: {
    fontSize: SIZES.xs,
    lineHeight: 15,
    fontFamily: 'DMMono_400Regular',
    color: isDark ? 'rgba(230,236,241,0.65)' : 'rgba(20,23,26,0.6)',
    includeFontPadding: false,
  },
  fields: {
    flexDirection: 'row',
    marginTop: 'auto',
    gap: SIZES.spacing_md,
  },
  field: { flex: 1, minWidth: 0 },
  fieldShort: { flexShrink: 0 },
  fieldLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  fieldLabel: {
    fontSize: 9,
    lineHeight: 12,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1.5,
    includeFontPadding: false,
  },
  fieldValue: {
    fontSize: SIZES.md - 1,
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
    fontSize: 8,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.white,
    includeFontPadding: false,
  },
  extra: {
    marginLeft: 4,
    fontSize: SIZES.xs,
    fontFamily: 'DMMono_500Medium',
    color: isDark ? 'rgba(230,236,241,0.65)' : 'rgba(20,23,26,0.6)',
    includeFontPadding: false,
  },
  tear: {
    width: 2,
    paddingVertical: NOTCH / 2 + 6,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tearDot: {
    width: 2,
    height: 5,
    borderRadius: 1,
    opacity: 0.4,
  },
  stub: {
    width: STUB_WIDTH - STUB_INSET,
    marginLeft: STUB_GAP,
    marginVertical: STUB_INSET,
    marginRight: STUB_INSET,
    borderRadius: 14,
    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SIZES.spacing_sm,
  },
  stubTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: isDark ? LIVE_INK_DARK : LIVE_INK,
  },
  stubLabel: {
    fontSize: 9,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1,
    includeFontPadding: false,
  },
  stubValue: {
    fontSize: 34,
    lineHeight: 40,
    fontFamily: 'Poppins_700Bold',
    includeFontPadding: false,
  },
  stubValueSmall: {
    fontSize: 18,
    lineHeight: 26,
    marginTop: 2,
  },
  stubSub: {
    fontSize: SIZES.xs,
    fontFamily: 'DMMono_500Medium',
    letterSpacing: 1,
    includeFontPadding: false,
  },
  progressTrack: {
    marginTop: 8,
    width: 56,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(46,125,79,0.2)',
    overflow: 'hidden',
  },
  progressFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: isDark ? LIVE_INK_DARK : LIVE_INK,
  },
  // Semicircle cut-outs where the stub tears off (page colour, so they read as holes).
}));
