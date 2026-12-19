import React, { useEffect, useMemo, useState } from 'react';
import { View, Text as RNText, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { COLORS as LIGHT } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import PassportStamp from './PassportStamp';
import PlaceImage from './PlaceImage';
import { placeName } from './TripBoardingPass';
import { getItinerary, peekItinerary } from '../services/itineraryService';
import { getPolls, peekPolls } from '../services/pollsService';
import { formatMoney } from '../utils/money';
import { avatarColorFor, initialsFor } from '../utils/avatars';
import { distanceKm } from '../utils/itinerary';
import { utcDayOf, dayNumber, mappedStops, storyLine } from '../utils/memoryBook';

/**
 * The pages of a trip's book, in a scrapbook style: photos to the edge
 * with torn paper, washi tape, ticket stubs, stamps and stickers, notes in
 * handwriting, on kraft, gingham, grid or lined paper.
 *
 * Pages are laid out at PAGE_W × PAGE_H, then scaled to fit. Photos are
 * your story's photos (free) and the trip's cover photo; a Google photo
 * goes through PlaceImage, so it's kept in memory only.
 */
export const PAGE_W = 240;
export const PAGE_H = 336;

/**
 * Text on a page. A page is a picture scaled as a whole, so its text
 * doesn't grow with the phone's text size (it would spill out of the
 * page's boxes). Handwriting gets a little room on the right: Caveat's
 * strokes run past the letters, and the last one was cut off.
 */
function Text({ style, ...rest }) {
  const { colors: COLORS } = useTheme();
  const flat = StyleSheet.flatten(style) || {};
  const hand = typeof flat.fontFamily === 'string' && flat.fontFamily.startsWith('Caveat');
  const room = hand ? Math.ceil((flat.fontSize || 14) * 0.14) : 0;
  return (
    <RNText
      allowFontScaling={false}
      style={hand ? [style, { paddingRight: Math.max(room, flat.paddingRight ?? flat.paddingHorizontal ?? 0) }] : style}
      {...rest}
    />
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HAND = 'Caveat_700Bold';
const HAND_SOFT = 'Caveat_600SemiBold';
const MONO = 'DMMono_500Medium';
const INK = '#2B3F51';
/** Book cloth colours, one per book on the shelf. */
export const BOOK_COLORS = ['#2F5D50', '#8E3B3B', '#23407A', '#B5762E', '#5B3A8E', '#3F5A73'];
// Washi tape, taking turns.
const TAPES = ['rgba(242,201,76,0.72)', 'rgba(159,198,228,0.75)', 'rgba(236,150,120,0.7)', 'rgba(170,200,150,0.75)'];
const PAPERS = ['kraft', 'gingham', 'grid', 'lined', 'cream'];
const PAPER_BG = {
  kraft: '#D9C4A3',
  gingham: '#F6F1E8',
  grid: '#FBFAF6',
  lined: '#FCFAF4',
  cream: '#F5EEE2',
  greige: '#D6CEC1',
};
// Dark mode: the same papers by lamplight (dark, warm), written on in cream ink.
const PAPER_BG_DARK = {
  kraft: '#3B3024',
  gingham: '#262420',
  grid: '#1F2328',
  lined: '#23221E',
  cream: '#2A261F',
  greige: '#2F2B26',
};
const INK_DARK = '#E9E2D3';
const usePapers = () => (useTheme().isDark ? PAPER_BG_DARK : PAPER_BG);
const useInk = () => (useTheme().isDark ? INK_DARK : INK);

export const bookColor = (tint) => BOOK_COLORS[((tint % BOOK_COLORS.length) + BOOK_COLORS.length) % BOOK_COLORS.length];

const yearOf = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? String(d.getUTCFullYear()) : '';
};
export const shortRange = (trip) => {
  const s = trip.startDate ? new Date(trip.startDate) : null;
  const e = trip.endDate ? new Date(trip.endDate) : null;
  if (!s) return '';
  if (!e) return `${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]}`;
  return s.getUTCMonth() === e.getUTCMonth()
    ? `${s.getUTCDate()}–${e.getUTCDate()} ${MONTHS[e.getUTCMonth()]}`
    : `${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]} – ${e.getUTCDate()} ${MONTHS[e.getUTCMonth()]}`;
};

/** A small repeatable random number generator, so a page always looks the same. */
function seeded(seed) {
  let x = (Math.abs(seed) % 2147483646) + 1;
  return () => {
    x = (x * 16807) % 2147483647;
    return (x - 1) / 2147483646;
  };
}
const hashOf = (text) => {
  let h = 7;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
};

/**
 * A trip's plan, as last loaded (instant) and then fresh. Shared with the
 * trip page through the app's cache: one request per trip.
 */
function useItinerary(tripId, wanted) {
  const [items, setItems] = useState(() => (wanted ? peekItinerary(tripId) : undefined));
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    getItinerary(tripId).then((list) => { if (live) setItems(list); }).catch(() => { if (live) setItems((cur) => cur || []); });
    return () => { live = false; };
  }, [tripId, wanted]);
  return items;
}

function usePolls(tripId) {
  const [polls, setPolls] = useState(() => peekPolls(tripId));
  useEffect(() => {
    let live = true;
    getPolls(tripId).then((list) => { if (live) setPolls(list); }).catch(() => { if (live) setPolls((cur) => cur || []); });
    return () => { live = false; };
  }, [tripId]);
  return polls;
}

/** The planned days in order: [{ day, items }]. */
export function plannedDays(items) {
  const byDay = new Map();
  (items || []).forEach((it) => {
    const day = utcDayOf(it.scheduledDate);
    if (day == null) return;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(it);
  });
  return [...byDay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, list]) => ({
      day,
      items: list.sort((a, b) => (a.startTime || '99').localeCompare(b.startTime || '99') || (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    }));
}

/** A photo, cropped to fill its box (a Google photo from memory only). */
function Photo({ uri, style }) {
  const styles = useStyles();
  return (
    <View style={[{ overflow: 'hidden', backgroundColor: '#D8DEE3' }, style]}>
      {!!uri && <PlaceImage source={{ uri }} style={styles.fillAbs} contentFit="cover" transition={0} />}
    </View>
  );
}

/** The page's paper: its colour and its pattern. */
function Paper({ kind, seed }) {
  const styles = useStyles();
  const PAPER_BG = usePapers();
  const marks = [];
  const rand = seeded(seed);
  if (kind === 'kraft' || kind === 'greige') {
    for (let i = 0; i < 70; i += 1) {
      marks.push(<Circle key={i} cx={rand() * PAGE_W} cy={rand() * PAGE_H} r={0.5 + rand() * 1.1} fill="rgba(92,62,30,0.16)" />);
    }
  } else if (kind === 'gingham') {
    const ink = seed % 2 ? 'rgba(198,92,82,0.13)' : 'rgba(80,120,170,0.13)';
    for (let x = 0; x < PAGE_W; x += 24) marks.push(<Rect key={`v${x}`} x={x} y={0} width={12} height={PAGE_H} fill={ink} />);
    for (let y = 0; y < PAGE_H; y += 24) marks.push(<Rect key={`h${y}`} x={0} y={y} width={PAGE_W} height={12} fill={ink} />);
  } else if (kind === 'grid') {
    for (let x = 8; x < PAGE_W; x += 16) marks.push(<Rect key={`v${x}`} x={x} y={0} width={0.7} height={PAGE_H} fill="rgba(80,120,160,0.2)" />);
    for (let y = 8; y < PAGE_H; y += 16) marks.push(<Rect key={`h${y}`} x={0} y={y} width={PAGE_W} height={0.7} fill="rgba(80,120,160,0.2)" />);
  } else if (kind === 'lined') {
    for (let y = 58; y < PAGE_H; y += 22) marks.push(<Rect key={`h${y}`} x={0} y={y} width={PAGE_W} height={0.8} fill="rgba(70,110,160,0.25)" />);
    marks.push(<Rect key="margin" x={30} y={0} width={1} height={PAGE_H} fill="rgba(210,80,80,0.35)" />);
  }
  return (
    <View style={[styles.fillAbs, { backgroundColor: PAPER_BG[kind] || PAPER_BG.cream }]}>
      {marks.length > 0 && <Svg width={PAGE_W} height={PAGE_H}>{marks}</Svg>}
    </View>
  );
}

/** A jagged line across `w`, for a torn edge: y offsets 0..depth. */
function tornPoints(w, depth, rand) {
  const pts = [];
  for (let x = 0; x <= w + 6; x += 5 + rand() * 5) pts.push([Math.min(x, w + 2), rand() * depth]);
  return pts;
}

/**
 * A photo torn along its bottom (or top) edge: a white fringe of torn
 * paper, then the page showing through.
 */
function TornPhoto({ uri, top, height, edge = 'bottom', seed, paper }) {
  const PAPER_BG = usePapers();
  const styles = useStyles();
  const rand = seeded(seed);
  const w = PAGE_W;
  const depth = 9;
  const fringe = tornPoints(w, depth, rand);
  const cut = tornPoints(w, depth, rand);
  // Bottom: the fringe sits just above the cut; the page fills below.
  const path = (pts, base, dir) => {
    const line = pts.map(([x, y]) => `L${x} ${base + dir * y}`).join(' ');
    const far = dir > 0 ? base + depth + 4 : base - depth - 4;
    return `M-2 ${far} L-2 ${base} ${line} L${w + 2} ${far} Z`;
  };
  const svgTop = edge === 'bottom' ? height - depth - 6 : -4;
  const base = edge === 'bottom' ? depth + 2 : depth + 2;
  return (
    <View style={{ position: 'absolute', left: 0, top, width: w, height }}>
      <Photo uri={uri} style={styles.fillAbs} />
      <Svg width={w} height={depth * 2 + 8} style={{ position: 'absolute', left: 0, top: svgTop }}>
        {edge === 'bottom' ? (
          <>
            <Path d={path(fringe, base - 3, 1)} fill="#FFFDF8" />
            <Path d={path(cut, base + 1, 1)} fill={PAPER_BG[paper] || PAPER_BG.cream} />
          </>
        ) : (
          <>
            <Path d={path(fringe, base + 3, -1)} fill="#FFFDF8" />
            <Path d={path(cut, base - 1, -1)} fill={PAPER_BG[paper] || PAPER_BG.cream} />
          </>
        )}
      </Svg>
    </View>
  );
}

/** A strip of washi tape. */
function Tape({ left, top, width = 62, turn = -8, color = TAPES[0] }) {
  const styles = useStyles();
  return <View style={[styles.tape, { left, top, width, backgroundColor: color, transform: [{ rotate: `${turn}deg` }] }]} />;
}

/** A photo in a white frame, a little crooked, taped on. */
function Polaroid({ uri, width, turn, style, tape = TAPES[1] }) {
  const styles = useStyles();
  return (
    <View style={[styles.polaroid, { width, transform: [{ rotate: `${turn}deg` }] }, style]}>
      <Photo uri={uri} style={{ width: width - 12, height: width - 12 }} />
      <View style={[styles.tape, { left: width / 2 - 26, top: -9, width: 52, backgroundColor: tape, transform: [{ rotate: `${-turn * 1.4}deg` }] }]} />
    </View>
  );
}

/** A ticket stub: "DAY 3", the date. */
function TicketStub({ title, sub, turn = -4, style, color = '#FFF7E6' }) {
  const styles = useStyles();
  return (
    <View style={[styles.stub, { backgroundColor: color, transform: [{ rotate: `${turn}deg` }] }, style]}>
      <View style={styles.stubInner}>
        <Text style={styles.stubTitle} numberOfLines={1}>{title}</Text>
        {!!sub && <Text style={styles.stubSub} numberOfLines={1}>{sub}</Text>}
      </View>
      {/* The punched notches either side. */}
      <View style={[styles.notch, { left: -6 }]} />
      <View style={[styles.notch, { right: -6 }]} />
    </View>
  );
}

/** A round sticker with an icon. */
function Sticker({ icon, color, size = 46, turn = 8, style }) {
  const styles = useStyles();
  return (
    <View style={[styles.sticker, { width: size, height: size, borderRadius: size / 2, backgroundColor: color, transform: [{ rotate: `${turn}deg` }] }, style]}>
      <Ionicons name={icon} size={size * 0.5} color="#fff" />
    </View>
  );
}

/** A postage stamp with a photo in it. */
function PostageStamp({ uri, width = 84, height = 100, turn = 5, label, style }) {
  const styles = useStyles();
  const holes = [];
  const r = 3.2;
  for (let x = 6; x < width; x += 9) {
    holes.push(<Circle key={`t${x}`} cx={x} cy={0} r={r} fill="rgba(0,0,0,1)" />);
    holes.push(<Circle key={`b${x}`} cx={x} cy={height} r={r} fill="rgba(0,0,0,1)" />);
  }
  for (let y = 6; y < height; y += 9) {
    holes.push(<Circle key={`l${y}`} cx={0} cy={y} r={r} fill="rgba(0,0,0,1)" />);
    holes.push(<Circle key={`r${y}`} cx={width} cy={y} r={r} fill="rgba(0,0,0,1)" />);
  }
  return (
    <View style={[{ width, height, transform: [{ rotate: `${turn}deg` }] }, styles.stampShadow, style]}>
      <View style={[styles.stampPaper, { width, height }]}>
        <Photo uri={uri} style={{ flex: 1 }} />
        {!!label && <Text style={styles.stampLabel} numberOfLines={1}>{label}</Text>}
      </View>
      {/* Perforations: the page's colour can't be known here, so they're
          cut as soft dark dots that read as holes against the paper. */}
      <Svg width={width} height={height} style={styles.fillAbs} opacity={0.08}>{holes}</Svg>
    </View>
  );
}

/** A few lines in handwriting, ticked off. */
function HandList({ names, style, color: colorProp }) {
  const ink = useInk();
  const color = colorProp || ink;
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  return (
    <View style={style}>
      {names.map((name, i) => (
        <View key={`${name}-${i}`} style={styles.handRow}>
          <Text style={[styles.handTick, { color: COLORS.accent }]}>✓</Text>
          <Text style={[styles.handItem, { color }]} numberOfLines={1}>{name}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * The front of a trip's book: its photo to the edges, the name across
 * the top in handwriting. Used on the flat shelf and the flat book.
 */
export function BookFront({ trip, tint, photoUri, width, height }) {
  const styles = useStyles();
  const k = width / PAGE_W;
  const color = bookColor(tint);
  const place = placeName(trip) || trip.name;
  return (
    <View style={{ width, height, backgroundColor: color, borderRadius: 4 * k, overflow: 'hidden' }}>
      {!!photoUri && <Photo uri={photoUri} style={styles.fillAbs} />}
      {!!photoUri && (
        <LinearGradient colors={['rgba(0,0,0,0.5)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.35)']} locations={[0, 0.42, 0.7, 1]} style={styles.fillAbs} />
      )}
      {!photoUri && (
        <View style={[styles.fillAbs, styles.center]}>
          <Ionicons name="airplane" size={44 * k} color="rgba(255,255,255,0.35)" />
        </View>
      )}
      {/* The hinge groove near the spine. */}
      <View style={[styles.hinge, { left: 10 * k, width: 3 * k }]} />
      <View style={{ position: 'absolute', left: 22 * k, right: 16 * k, top: 18 * k }}>
        <Text style={[styles.coverTitle, { fontSize: 44 * k, lineHeight: 46 * k }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.55}>
          {trip.name}
        </Text>
        <Text style={[styles.coverSub, { fontSize: 11 * k, marginTop: 2 * k }]} numberOfLines={1}>
          {[place !== trip.name ? place.toUpperCase() : null, yearOf(trip.startDate)].filter(Boolean).join('  ·  ')}
        </Text>
      </View>
    </View>
  );
}

function Endpaper({ page }) {
  const styles = useStyles();
  const color = bookColor(page.tint);
  const dots = [];
  for (let y = 14, row = 0; y < PAGE_H; y += 22, row += 1) {
    for (let x = row % 2 ? 14 : 25; x < PAGE_W; x += 22) dots.push(<Circle key={`${x}-${y}`} cx={x} cy={y} r={2.2} fill={color} />);
  }
  return (
    <View style={[styles.fillAbs, { backgroundColor: useTheme().isDark ? '#1C2329' : '#EEF2F4' }]}>
      <Svg width={PAGE_W} height={PAGE_H} opacity={0.35}>{dots}</Svg>
    </View>
  );
}

/** A labelled section with ruled lines, the words written on them. */
function Ruled({ label, lines, top }) {
  const styles = useStyles();
  const rows = [0, 1, 2];
  return (
    <View style={{ position: 'absolute', left: 16, right: 16, top }}>
      <Text style={styles.ruledLabel}>{label}</Text>
      {rows.map((i) => (
        <View key={i} style={styles.ruledRow}>
          <Text style={styles.ruledText} numberOfLines={1}>{lines[i] || ''}</Text>
        </View>
      ))}
    </View>
  );
}

/** A photo cut out and stuck on: a white border, a slight turn, a shadow. */
function CutOut({ uri, left, top, width, height, turn, round }) {
  const styles = useStyles();
  return (
    <View style={[styles.cutOut, { left, top, width, height, borderRadius: round ? width / 2 : 6, transform: [{ rotate: `${turn}deg` }] }]}>
      <Photo uri={uri} style={{ flex: 1, borderRadius: round ? width / 2 : 3 }} />
    </View>
  );
}

/** Inside the front cover: the trip's name, where you went, what you did, who came. */
function TitlePage({ page, coverUri }) {
  const styles = useStyles();
  const { trip } = page;
  const items = useItinerary(trip.id, true);
  const places = mappedStops(trip).map((p) => (p.name || '').split(',')[0].trim()).filter(Boolean);
  const where = places.length ? places : [placeName(trip) || trip.name];
  const did = (items || []).map((it) => it.title).filter(Boolean);
  const crew = (trip.members || []).map((m) => (m.name || '').split(' ')[0]).filter(Boolean);
  // Two per line, so each line stays short enough to read.
  const pairs = (list) => {
    const out = [];
    for (let i = 0; i < list.length && out.length < 3; i += 2) out.push(list.slice(i, i + 2).join(', '));
    return out;
  };
  return (
    <View style={styles.fillAbs}>
      <Paper kind="greige" seed={seedOf(page)} />
      <Text style={styles.titleCaps} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.6}>{trip.name}</Text>
      <Ruled label="WHERE WE WENT" lines={pairs(where)} top={100} />
      <Ruled label="WHAT WE DID" lines={did.length ? did.slice(0, 3) : ['Took it easy']} top={178} />
      <Ruled label={crew.length > 1 ? 'WHO CAME' : 'WHO CAME ALONG'} lines={crew.length ? pairs(crew) : ['Just me']} top={256} />
      {!!coverUri && <CutOut uri={coverUri} round left={166} top={52} width={58} height={58} turn={0} />}
    </View>
  );
}

/** The opening spread's right page: the trip's photos stuck on, the year. */
function CollagePage({ page, coverUri }) {
  const styles = useStyles();
  const { trip } = page;
  const pics = [...(page.photos || [])];
  if (coverUri && !pics.includes(coverUri)) pics.push(coverUri);
  const year = yearOf(trip.startDate);
  const seed = seedOf(page);
  return (
    <View style={styles.fillAbs}>
      <Paper kind="greige" seed={seed} />
      <Text style={[styles.mono, styles.collageYear]}>{year}</Text>
      {pics[0] && <CutOut uri={pics[0]} left={22} top={36} width={150} height={176} turn={-4} />}
      {pics[0] && <Tape left={64} top={26} width={64} turn={-10} color={TAPES[seed % TAPES.length]} />}
      {pics[1] && <CutOut uri={pics[1]} left={112} top={176} width={110} height={128} turn={6} />}
      {pics[2] && <CutOut uri={pics[2]} left={20} top={226} width={92} height={92} turn={-8} round />}
      {pics.length < 3 && (
        <View style={{ position: 'absolute', left: pics.length < 2 ? 120 : 20, top: pics.length < 2 ? 214 : 230, transform: [{ rotate: '-10deg' }] }}>
          <PassportStamp city={(placeName(trip) || trip.name).toUpperCase()} index={page.tint} />
        </View>
      )}
      {pics.length === 0 && <Sticker icon="airplane" color="#3D8BB8" size={64} turn={-12} style={{ position: 'absolute', left: 60, top: 80 }} />}
    </View>
  );
}

const paperOf = (page) => PAPERS[(page.side + page.tint * 3) % PAPERS.length];
const seedOf = (page) => hashOf(`${page.trip.id}:${page.side}`);
const dayLabel = (day) => {
  const d = new Date(day);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`.toUpperCase();
};

function DayPage({ page, coverUri }) {
  const INK = useInk();
  const styles = useStyles();
  const { trip } = page;
  const items = useItinerary(trip.id, true);
  const day = useMemo(() => plannedDays(items)[page.slot], [items, page.slot]);
  const n = (day ? dayNumber(trip, day.day) : null) || page.slot + 1;
  const photos = page.photos || [];
  const names = (day?.items || []).map((it) => it.title).filter(Boolean);
  const paper = paperOf(page);
  const seed = seedOf(page);
  const sub = day ? dayLabel(day.day) : '';
  const icons = ['camera', 'sunny', 'restaurant', 'map', 'compass', 'leaf'];
  const stickerColors = ['#E07A5F', '#3D8BB8', '#81B29A', '#F2B134', '#9C6ADE'];

  if (photos.length > 0) {
    // A photo to the edges across the top, torn; the day on a ticket stub.
    return (
      <View style={styles.fillAbs}>
        <Paper kind={paper} seed={seed} />
        <TornPhoto uri={photos[0]} top={0} height={198} seed={seed} paper={paper} />
        <TicketStub title={`DAY ${n}`} sub={sub} turn={-5} style={{ position: 'absolute', left: 14, top: 176 }} />
        {photos[1] ? (
          <Polaroid uri={photos[1]} width={100} turn={6} tape={TAPES[(seed + 1) % TAPES.length]} style={{ position: 'absolute', right: 12, top: 214 }} />
        ) : (
          <Sticker icon={icons[seed % icons.length]} color={stickerColors[seed % stickerColors.length]} turn={10} style={{ position: 'absolute', right: 22, top: 224 }} />
        )}
        {names.length > 0 ? (
          <HandList names={names.slice(0, photos[1] ? 3 : 4)} style={{ position: 'absolute', left: 16, top: 238, width: photos[1] ? 108 : 160 }} />
        ) : (
          items && <Text style={[styles.handLine, { position: 'absolute', left: 18, top: 244 }]}>A free day</Text>
        )}
      </View>
    );
  }

  // No photo: the day in big handwriting, the stops on tape, a stamp.
  const useCover = !!coverUri && page.slot % 2 === 0;
  return (
    <View style={styles.fillAbs}>
      <Paper kind={paper} seed={seed} />
      <Text style={[styles.bigHand, { position: 'absolute', left: 18, top: 14, width: PAGE_W - 18 - 108 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>Day {n}</Text>
      {!!sub && <Text style={[styles.mono, { position: 'absolute', left: 22, top: 66 }]}>{sub}</Text>}
      {useCover ? (
        <PostageStamp uri={coverUri} turn={6} label={(placeName(trip) || '').toUpperCase()} style={{ position: 'absolute', right: 16, top: 18 }} />
      ) : (
        <Sticker icon={icons[seed % icons.length]} color={stickerColors[seed % stickerColors.length]} size={52} turn={-8} style={{ position: 'absolute', right: 22, top: 24 }} />
      )}
      {/* A dotted path with a little plane, across the page. */}
      <Svg width={PAGE_W} height={60} style={{ position: 'absolute', left: 0, top: 116 }}>
        <Path d={`M16 40 C 70 ${seed % 2 ? 0 : 56}, 140 ${seed % 2 ? 60 : 4}, 206 22`} stroke={INK} strokeOpacity={0.45} strokeWidth={1.6} strokeDasharray="3 5" fill="none" />
      </Svg>
      <Ionicons name="airplane" size={18} color={INK} style={{ position: 'absolute', left: 204, top: 128, transform: [{ rotate: '-20deg' }] }} />
      <View style={styles.tapes}>
        {names.slice(0, 5).map((name, i) => (
          <Text
            key={`${name}-${i}`}
            style={[styles.tapeText, { backgroundColor: TAPES[(i + seed) % TAPES.length], transform: [{ rotate: `${i % 2 ? 2 : -2}deg` }] }]}
            numberOfLines={1}
          >
            {name}
          </Text>
        ))}
        {items && names.length === 0 && <Text style={styles.handLine}>A free day</Text>}
      </View>
      <View style={{ position: 'absolute', right: 10, bottom: 26, transform: [{ rotate: '-10deg' }, { scale: 0.9 }] }}>
        <PassportStamp city={(placeName(trip) || trip.name).toUpperCase()} index={page.tint + page.slot + 1} icon="footsteps-outline" />
      </View>
    </View>
  );
}

function PhotosPage({ page }) {
  const styles = useStyles();
  const photos = page.photos || [];
  const paper = paperOf(page);
  const seed = seedOf(page);
  return (
    <View style={styles.fillAbs}>
      <Paper kind={paper} seed={seed} />
      {!!photos[0] && <TornPhoto uri={photos[0]} top={0} height={176} seed={seed} paper={paper} />}
      {!!photos[1] && <TornPhoto uri={photos[1]} top={186} height={150} edge="top" seed={seed + 7} paper={paper} />}
      <View style={[styles.captionTape, { transform: [{ rotate: '-4deg' }] }]}>
        <Text style={styles.captionText}>{page.slot === 0 ? 'Snapshots' : 'More snapshots'}</Text>
      </View>
    </View>
  );
}

function CrewPage({ page }) {
  const styles = useStyles();
  const { trip } = page;
  const polls = usePolls(trip.id);
  const members = (trip.members || []).slice(0, 4);
  const more = Math.max(0, (trip.memberCount || members.length) - members.length);
  const vote = useMemo(() => {
    const best = (polls || []).filter((p) => p.totalVotes > 0).sort((a, b) => b.totalVotes - a.totalVotes)[0];
    if (!best) return null;
    const lead = best.options?.find((o) => best.leadingOptionIds?.includes(o.id))
      || [...(best.options || [])].sort((a, b) => b.votes - a.votes)[0];
    return lead ? { question: best.question, answer: lead.text } : null;
  }, [polls]);
  const spent = Number(trip.summary?.spent) || 0;
  const people = trip.memberCount || members.length || 1;
  const seed = seedOf(page);
  const turns = [-6, 5, -3, 7, -5];
  return (
    <View style={styles.fillAbs}>
      <Paper kind="kraft" seed={seed} />
      <Text style={[styles.bigHand, { position: 'absolute', left: 18, top: 12, width: PAGE_W - 36 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>The crew</Text>
      <View style={styles.crew}>
        {members.map((m, i) => (
          <View key={m.userId || m.name} style={[styles.member, { transform: [{ rotate: `${turns[i % turns.length]}deg` }] }]}>
            {m.photoUrl ? (
              <Image source={{ uri: m.photoUrl }} style={styles.avatar} contentFit="cover" />
            ) : (
              <View style={[styles.avatar, { backgroundColor: avatarColorFor(m.name) }]}>
                <Text style={styles.initials}>{initialsFor(m.name)}</Text>
              </View>
            )}
            <Text style={styles.memberName} numberOfLines={1}>{(m.name || '').split(' ')[0]}</Text>
          </View>
        ))}
        {more > 0 && (
          <View style={[styles.member, { transform: [{ rotate: '4deg' }] }]}>
            <View style={[styles.avatar, { backgroundColor: '#fff' }]}>
              <Text style={[styles.initials, { color: '#2B3F51' }]}>+{more}</Text>
            </View>
          </View>
        )}
      </View>
      {!!vote && (
        <View style={styles.sticky}>
          <Text style={styles.stickyLabel}>THE BIG VOTE</Text>
          <Text style={styles.stickyQ} numberOfLines={2}>{vote.question}</Text>
          <Text style={styles.stickyA} numberOfLines={1}>✓ {vote.answer}</Text>
        </View>
      )}
      {spent > 0 && <Receipt total={formatMoney(Math.round(spent), trip.currency)} each={people > 1 ? formatMoney(Math.round(spent / people), trip.currency) : null} />}
    </View>
  );
}

/** A till receipt with a torn zigzag bottom. */
function Receipt({ total, each }) {
  const styles = useStyles();
  const w = 104;
  let zig = `M0 0 L${w} 0 L${w} 6`;
  for (let x = w; x > 0; x -= 8) zig += ` L${x - 4} 0 L${x - 8} 6`;
  return (
    <View style={[styles.receipt, { width: w }]}>
      <Text style={styles.receiptHead}>TRIP TOTAL</Text>
      <View style={styles.receiptRule} />
      <Text style={styles.receiptTotal} numberOfLines={1} adjustsFontSizeToFit>{total}</Text>
      {!!each && <Text style={styles.receiptEach} numberOfLines={1}>{each} EACH</Text>}
      <Text style={styles.receiptThanks}>THANK YOU!</Text>
      <Svg width={w} height={7} style={{ position: 'absolute', left: 0, bottom: -6 }}>
        <Path d={zig} fill="#FFFFFF" />
      </Svg>
    </View>
  );
}

/**
 * Points for the route drawing. Cities with a position are drawn where they
 * are (north up); otherwise the planned stops in order, zigzagging down.
 */
function routePoints(trip, items, w, h) {
  const stops = mappedStops(trip);
  if (stops.length >= 2) {
    const midLat = stops.reduce((s, p) => s + p.latitude, 0) / stops.length;
    const k = Math.cos((midLat * Math.PI) / 180);
    const xs = stops.map((p) => p.longitude * k);
    const ys = stops.map((p) => -p.latitude);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const span = Math.max(x1 - x0, y1 - y0) || 1;
    const scale = Math.min(w / (x1 - x0 || span), h / (y1 - y0 || span));
    const ox = (w - (x1 - x0) * scale) / 2;
    const oy = (h - (y1 - y0) * scale) / 2;
    let km = 0;
    for (let i = 1; i < stops.length; i += 1) km += distanceKm(stops[i - 1], stops[i]) || 0;
    return {
      km,
      points: stops.map((p, i) => ({ x: ox + (xs[i] - x0) * scale, y: oy + (ys[i] - y0) * scale, name: (p.name || '').split(',')[0].trim() })),
    };
  }
  const names = (items || []).map((it) => it.title).filter(Boolean).slice(0, 7);
  const step = names.length > 1 ? h / (names.length - 1) : 0;
  return { km: 0, points: names.map((name, i) => ({ x: i % 2 ? w * 0.72 : w * 0.28, y: i * step, name })) };
}

function RoutePage({ page, coverUri }) {
  const INK = useInk();
  const styles = useStyles();
  const { colors: COLORS } = useTheme();
  const { trip } = page;
  const geo = mappedStops(trip).length >= 2;
  const items = useItinerary(trip.id, !geo);
  const ordered = useMemo(() => plannedDays(items).flatMap((d) => d.items), [items]);
  // The map's box, and a margin inside it so the dots and the bows
  // between them never reach its edge (Android clips a drawing there).
  const boxW = PAGE_W - 36;
  const boxH = PAGE_H - 140;
  const M = 22;
  const { points, km } = useMemo(() => {
    const r = routePoints(trip, ordered, boxW - 2 * M, boxH - 2 * M);
    return { km: r.km, points: r.points.map((p) => ({ ...p, x: p.x + M, y: p.y + M })) };
  }, [trip, ordered, boxW, boxH]);
  const d = points.map((p, i) => {
    if (i === 0) return `M${p.x} ${p.y}`;
    const prev = points[i - 1];
    // A gentle bow between stops, alternating sides.
    return `Q${(prev.x + p.x) / 2 + (i % 2 ? 18 : -18)} ${(prev.y + p.y) / 2} ${p.x} ${p.y}`;
  }).join(' ');
  const count = geo ? points.length : (trip.summary?.itineraryItems || points.length);
  return (
    <View style={styles.fillAbs}>
      <Paper kind="grid" seed={seedOf(page)} />
      <Text style={[styles.bigHand, { position: 'absolute', left: 18, top: 12, width: PAGE_W - 18 - 84 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>The route</Text>
      <Text style={[styles.mono, { position: 'absolute', left: 22, top: 62 }]}>
        {count} {geo ? 'PLACES' : 'STOPS'}{km >= 5 ? ` · ${Math.round(km)} KM` : ''}
      </Text>
      <View style={{ position: 'absolute', width: boxW, height: boxH, top: 100, left: 18 }}>
        <Svg width={boxW} height={boxH} style={styles.fillAbs}>
          {points.length > 1 && <Path d={d} fill="none" stroke={COLORS.accent} strokeWidth={2.5} strokeDasharray="4 6" strokeLinecap="round" />}
          {points.map((p, i) => (
            <Circle key={`c${i}`} cx={p.x} cy={p.y} r={i === points.length - 1 ? 8 : 6} fill={i === points.length - 1 ? COLORS.accent : INK} stroke="#fff" strokeWidth={2} />
          ))}
        </Svg>
        {/* Each name on the side of its dot with more room, up to two lines. */}
        {points.map((p, i) => (
          <Text
            key={`t${i}`}
            numberOfLines={2}
            style={[
              styles.routeLabel,
              p.x > boxW / 2
                ? { right: boxW - p.x + 11, textAlign: 'right', maxWidth: Math.max(56, p.x - 4) }
                : { left: p.x + 11, maxWidth: Math.max(56, boxW - p.x - 4) },
              { top: p.y - 10 },
            ]}
          >
            {p.name}
          </Text>
        ))}
      </View>
      {!!coverUri && <PostageStamp uri={coverUri} width={62} height={74} turn={-7} style={{ position: 'absolute', right: 12, top: 12 }} />}
    </View>
  );
}

function TheEnd({ page, coverUri }) {
  const styles = useStyles();
  const { trip, story } = page;
  const line = storyLine(story, trip.name);
  if (coverUri) {
    return (
      <View style={styles.fillAbs}>
        <Photo uri={coverUri} style={styles.fillAbs} />
        <LinearGradient colors={['rgba(10,18,26,0.15)', 'rgba(10,18,26,0.7)']} style={styles.fillAbs} />
        <View style={[styles.fillAbs, styles.center]}>
          <Text style={[styles.bigHand, { fontSize: 60, lineHeight: 64, color: '#fff' }]}>The end</Text>
          <Text style={[styles.mono, { color: 'rgba(255,255,255,0.85)', marginTop: 2 }]}>{`${shortRange(trip)} ${yearOf(trip.startDate)}`.toUpperCase()}</Text>
          {!!line && <Text style={[styles.handLine, styles.endLine, { color: '#fff' }]} numberOfLines={3}>“{line}”</Text>}
        </View>
      </View>
    );
  }
  return (
    <View style={styles.fillAbs}>
      <Paper kind="cream" seed={seedOf(page)} />
      <View style={[styles.fillAbs, styles.center]}>
        <Text style={[styles.bigHand, { fontSize: 56, lineHeight: 60 }]}>The end</Text>
        <Text style={[styles.mono, { marginTop: 2 }]}>{`${shortRange(trip)} ${yearOf(trip.startDate)}`.toUpperCase()}</Text>
        {!!line && <Text style={[styles.handLine, styles.endLine]} numberOfLines={3}>“{line}”</Text>}
        <View style={{ marginTop: 18, transform: [{ rotate: '-8deg' }] }}>
          <PassportStamp city={(placeName(trip) || trip.name).toUpperCase()} index={page.tint} />
        </View>
      </View>
    </View>
  );
}

function BackCover({ page }) {
  const styles = useStyles();
  return (
    <View style={[styles.fillAbs, styles.center, { backgroundColor: bookColor(page.tint) }]}>
      <Text style={styles.backMark}>Wayraa</Text>
    </View>
  );
}

/**
 * One side of a trip's book (see utils/memoryBook), drawn at PAGE_W ×
 * PAGE_H and scaled by `scale`. `coverUri`: the trip's cover photo, for
 * the cover and the pages that reuse it. `single`: shown on its own, not
 * in a spread (no fold along a spine, the number at the foot's right).
 */
function MemoryPage({ page, scale = 1, coverUri, single = false }) {
  const styles = useStyles();
  const left = !single && page.side % 2 === 1;
  const paper = !single && page.type !== 'cover' && page.type !== 'back';
  const cover = page.photo || coverUri || null;
  let body = null;
  switch (page.type) {
    case 'cover': body = <BookFront trip={page.trip} tint={page.tint} photoUri={cover} width={PAGE_W} height={PAGE_H} />; break;
    case 'endpaper': body = <Endpaper page={page} />; break;
    case 'title': body = <TitlePage page={page} coverUri={coverUri} />; break;
    case 'collage': body = <CollagePage page={page} coverUri={coverUri} />; break;
    case 'day': body = <DayPage page={page} coverUri={coverUri} />; break;
    case 'photos': body = <PhotosPage page={page} />; break;
    case 'crew': body = <CrewPage page={page} />; break;
    case 'route': body = <RoutePage page={page} coverUri={coverUri} />; break;
    case 'theend': body = <TheEnd page={page} coverUri={coverUri} />; break;
    case 'back': body = <BackCover page={page} />; break;
    default: body = <Paper kind={paperOf(page)} seed={page.side} />;
  }
  return (
    <View style={{ width: PAGE_W * scale, height: PAGE_H * scale, overflow: 'hidden' }}>
      <View style={[styles.page, { transform: [{ scale }] }]}>
        {body}
        {page.number != null && (
          <Text style={[styles.number, left ? { left: 12 } : { right: 12 }]}>{page.number}</Text>
        )}
        {/* The fold: a soft shadow along the spine. */}
        {paper && (
          <LinearGradient
            colors={['rgba(28,40,51,0.16)', 'rgba(28,40,51,0)']}
            start={{ x: left ? 1 : 0, y: 0 }}
            end={{ x: left ? 0 : 1, y: 0 }}
            style={[styles.fold, left ? { right: 0 } : { left: 0 }]}
            pointerEvents="none"
          />
        )}
      </View>
    </View>
  );
}

export default React.memo(MemoryPage);

const useStyles = themedStyles((THEME, isDark) => {
  // On the paper: ink flips with the theme. On stuck-on things (tickets,
  // stamps, polaroids, sticky notes, the receipt) it stays dark, as they stay light.
  const COLORS = LIGHT;
  const PAGE = isDark ? INK_DARK : INK;
  const pageA = (a) => (isDark ? `rgba(233,226,211,${a})` : `rgba(43,63,81,${a})`);
  const pageB = (a) => (isDark ? `rgba(233,226,211,${a})` : `rgba(42,42,42,${a})`);
  const SUB = isDark ? 'rgba(233,226,211,0.72)' : LIGHT.textSecondary;
  return StyleSheet.create({
  page: {
    width: PAGE_W,
    height: PAGE_H,
    transformOrigin: 'top left',
    overflow: 'hidden',
  },
  fillAbs: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  hinge: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  coverTitle: {
    fontFamily: HAND,
    color: '#fff',
    textShadowColor: 'rgba(0,0,0,0.35)',
    textShadowRadius: 6,
    textShadowOffset: { width: 0, height: 1 },
  },
  coverSub: {
    fontFamily: 'Poppins_600SemiBold',
    color: 'rgba(255,255,255,0.9)',
    letterSpacing: 1,
  },
  backMark: {
    fontFamily: HAND,
    fontSize: 26,
    color: 'rgba(255,255,255,0.7)',
    position: 'absolute',
    bottom: 26,
  },
  bigHand: {
    fontFamily: HAND,
    fontSize: 46,
    lineHeight: 56,
    color: PAGE,
  },
  mono: {
    fontFamily: MONO,
    fontSize: 11,
    letterSpacing: 1,
    color: SUB,
  },
  handLine: {
    fontFamily: HAND_SOFT,
    fontSize: 22,
    lineHeight: 24,
    color: SUB,
  },
  endLine: {
    marginTop: 12,
    textAlign: 'center',
  },
  number: {
    position: 'absolute',
    bottom: 8,
    fontFamily: MONO,
    fontSize: 10,
    color: pageA(0.55),
  },
  fold: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 22,
  },
  tape: {
    position: 'absolute',
    height: 18,
    opacity: 0.95,
  },
  polaroid: {
    backgroundColor: '#fff',
    padding: 6,
    paddingBottom: 20,
    shadowColor: '#1C2833',
    shadowOpacity: 0.22,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 3 },
  },
  stub: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 3,
    shadowColor: '#1C2833',
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
  },
  stubInner: {
    borderWidth: 1,
    borderColor: 'rgba(43,63,81,0.35)',
    borderStyle: 'dashed',
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: 'center',
  },
  stubTitle: {
    fontFamily: MONO,
    fontSize: 20,
    letterSpacing: 2,
    color: INK,
  },
  stubSub: {
    fontFamily: MONO,
    fontSize: 9,
    letterSpacing: 1,
    color: COLORS.textSecondary,
  },
  notch: {
    position: 'absolute',
    top: '50%',
    marginTop: -6,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: 'rgba(43,63,81,0.18)',
  },
  sticker: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#fff',
    shadowColor: '#1C2833',
    shadowOpacity: 0.2,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
  },
  stampShadow: {
    shadowColor: '#1C2833',
    shadowOpacity: 0.2,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
  },
  stampPaper: {
    backgroundColor: '#FFFDF8',
    padding: 6,
    paddingBottom: 4,
  },
  stampLabel: {
    fontFamily: MONO,
    fontSize: 7,
    letterSpacing: 1,
    color: INK,
    textAlign: 'center',
    marginTop: 3,
  },
  handRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  handTick: {
    fontFamily: HAND,
    fontSize: 20,
  },
  handItem: {
    flex: 1,
    fontFamily: HAND_SOFT,
    fontSize: 21,
    lineHeight: 24,
  },
  tapes: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: 184,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tapeText: {
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 2,
    fontFamily: HAND_SOFT,
    fontSize: 19,
    color: COLORS.textPrimary,
    overflow: 'hidden',
  },
  captionTape: {
    position: 'absolute',
    left: 60,
    top: 160,
    paddingHorizontal: 16,
    paddingVertical: 2,
    backgroundColor: TAPES[0],
  },
  captionText: {
    fontFamily: HAND,
    fontSize: 26,
    color: INK,
  },
  crew: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: 74,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  member: {
    alignItems: 'center',
    width: 62,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 3,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initials: {
    fontFamily: 'Poppins_600SemiBold',
    fontSize: 18,
    color: '#fff',
  },
  memberName: {
    fontFamily: HAND,
    fontSize: 18,
    color: PAGE,
    marginTop: 1,
  },
  sticky: {
    position: 'absolute',
    left: 16,
    top: 186,
    width: 118,
    minHeight: 104,
    padding: 10,
    backgroundColor: '#FBE38E',
    transform: [{ rotate: '-4deg' }],
    shadowColor: '#1C2833',
    shadowOpacity: 0.18,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 3 },
  },
  stickyLabel: {
    fontFamily: MONO,
    fontSize: 8,
    letterSpacing: 1,
    color: 'rgba(43,63,81,0.7)',
  },
  stickyQ: {
    fontFamily: HAND,
    fontSize: 19,
    lineHeight: 20,
    color: INK,
    marginTop: 3,
  },
  stickyA: {
    fontFamily: HAND,
    fontSize: 18,
    color: COLORS.accent,
    marginTop: 4,
  },
  receipt: {
    position: 'absolute',
    right: 14,
    top: 214,
    backgroundColor: '#fff',
    paddingHorizontal: 9,
    paddingTop: 9,
    paddingBottom: 10,
    transform: [{ rotate: '5deg' }],
    shadowColor: '#1C2833',
    shadowOpacity: 0.16,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
  },
  receiptHead: {
    fontFamily: MONO,
    fontSize: 8,
    letterSpacing: 1,
    color: INK,
    textAlign: 'center',
  },
  receiptRule: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(43,63,81,0.4)',
    marginVertical: 5,
  },
  receiptTotal: {
    fontFamily: MONO,
    fontSize: 16,
    color: INK,
    textAlign: 'center',
  },
  receiptEach: {
    fontFamily: MONO,
    fontSize: 8,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 2,
  },
  receiptThanks: {
    fontFamily: MONO,
    fontSize: 7,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 6,
  },
  titleCaps: {
    position: 'absolute',
    left: 16,
    right: 70,
    top: 18,
    fontFamily: 'Poppins_500Medium',
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.5,
    color: isDark ? INK_DARK : '#2A2A2A',
    textTransform: 'uppercase',
  },
  ruledLabel: {
    fontFamily: 'Poppins_500Medium',
    fontSize: 9,
    letterSpacing: 0.6,
    color: pageB(0.75),
    marginBottom: 2,
  },
  ruledRow: {
    height: 20,
    borderBottomWidth: 0.8,
    borderBottomColor: pageB(0.28),
    justifyContent: 'flex-end',
  },
  ruledText: {
    fontFamily: HAND_SOFT,
    fontSize: 17,
    lineHeight: 19,
    color: PAGE,
  },
  cutOut: {
    position: 'absolute',
    backgroundColor: '#fff',
    padding: 4,
    shadowColor: '#1C2833',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    shadowOffset: { width: 1, height: 3 },
  },
  collageYear: {
    position: 'absolute',
    right: 14,
    top: 12,
    color: pageB(0.7),
  },
  routeLabel: {
    position: 'absolute',
    fontFamily: HAND_SOFT,
    fontSize: 17,
    lineHeight: 18,
    color: SUB,
  },
});
});
