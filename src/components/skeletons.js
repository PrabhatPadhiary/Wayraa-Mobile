import React, { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { SIZES, TRIP_HERO_HEIGHT } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import Skeleton from './Skeleton';
import { PASS_HEIGHT } from './TripBoardingPass';

/**
 * Ready-made loading placeholders shaped like the real content they stand in
 * for, so the page doesn't jump when the data arrives. Each group is exposed
 * to screen readers as one "loading" item rather than many empty boxes.
 */

// Loads that finish this fast never show a placeholder (no flicker).
const SHOW_AFTER_MS = 200;

function Group({ label, style, children }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!shown) return <View style={style} />;
  return (
    <View
      style={style}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      {children}
    </View>
  );
}

/** Explore: the featured next-trip card (190px tall, same margins). */
export function NextTripCardSkeleton() {
  const styles = useStyles();
  return (
    <Group label="Loading your trip" style={styles.nextTrip}>
      <Skeleton width="100%" height={190} radius={SIZES.radius_lg} />
    </Group>
  );
}

/** A horizontal row of photo tiles (Recently Explored / favourites / Near You). */
export function TileRowSkeleton({ count = 3, width = 150, height = 190, label = 'Loading places' }) {
  const styles = useStyles();
  return (
    <Group label={label} style={styles.tileRow}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} width={width} height={height} radius={SIZES.radius_lg} />
      ))}
    </Group>
  );
}

/** Explore: the Near You row (wider, shorter cards). */
export function NearbyRowSkeleton() {
  return <TileRowSkeleton count={2} width={240} height={200} label="Loading places near you" />;
}

/** Explore: community journal cards (200px wide, photo plus two text lines). */
export function JournalRowSkeleton({ count = 2 }) {
  const styles = useStyles();
  return (
    <Group label="Loading journals" style={styles.tileRow}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.journalCard}>
          <Skeleton width="100%" height={120} radius={0} />
          <View style={styles.journalBody}>
            <Skeleton width="85%" height={14} />
            <Skeleton width="55%" height={11} style={styles.gapTop} />
          </View>
        </View>
      ))}
    </Group>
  );
}

/** My Trips: boarding passes, the same size and spacing as the real ones. */
export function TripListSkeleton({ count = 3 }) {
  const styles = useStyles();
  return (
    <Group label="Loading your trips" style={styles.list}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} width="100%" height={PASS_HEIGHT} radius={20} style={styles.passGap} />
      ))}
    </Group>
  );
}

/** Two-column place cards (Favorites, Category Results, Destination results). */
export function GridSkeleton({ count = 6, gap = SIZES.spacing_base, label = 'Loading places' }) {
  const styles = useStyles();
  const rows = Math.ceil(count / 2);
  return (
    <Group label={label} style={styles.list}>
      {Array.from({ length: rows }, (_, row) => (
        <View key={row} style={[styles.gridRow, { gap, marginBottom: gap }]}>
          {[0, 1].map((col) => (
            <View key={col} style={styles.gridCard}>
              <Skeleton width="100%" height={120} radius={0} />
              <View style={styles.gridBody}>
                <Skeleton width="80%" height={14} />
                <Skeleton width="60%" height={10} style={styles.gapTopSmall} />
                <Skeleton width="40%" height={10} style={styles.gapTopSmall} />
              </View>
            </View>
          ))}
        </View>
      ))}
    </Group>
  );
}

/** Trip Detail: hero photo plus the sheet (badge, title, meta, tiles, places). */
export function TripDetailSkeleton() {
  const styles = useStyles();
  return (
    <Group label="Loading trip" style={styles.fill}>
      <Skeleton width="100%" height={TRIP_HERO_HEIGHT} radius={0} />
      <View style={styles.sheet}>
        <Skeleton width={84} height={24} radius={SIZES.radius_full} />
        <Skeleton width="70%" height={30} style={styles.gapTop} />
        <Skeleton width="45%" height={14} style={styles.gapTop} />
        <Skeleton width="55%" height={14} style={styles.gapTopSmall} />

        <View style={styles.statsRow}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.statTile}>
              <Skeleton width="100%" height={72} radius={SIZES.radius_md} />
            </View>
          ))}
        </View>

        <Skeleton width="40%" height={22} style={styles.sectionGap} />
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.placeRow}>
            <Skeleton width={64} height={64} radius={SIZES.radius_sm} />
            <View style={styles.placeText}>
              <Skeleton width="70%" height={14} />
              <Skeleton width="50%" height={11} style={styles.gapTopSmall} />
            </View>
          </View>
        ))}
      </View>
    </Group>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  checklistHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_base,
    paddingTop: SIZES.spacing_sm,
    paddingBottom: SIZES.spacing_lg,
  },
  checklistHeroText: {
    flex: 1,
    gap: SIZES.spacing_sm,
  },
  checklistTabs: {
    flexDirection: 'row',
    gap: SIZES.spacing_xl,
    paddingVertical: SIZES.spacing_md,
    marginBottom: SIZES.spacing_lg,
  },
  checklistCats: {
    flexDirection: 'row',
    gap: SIZES.spacing_md,
    overflow: 'hidden',
    marginBottom: SIZES.spacing_lg,
  },
  fill: {
    flex: 1,
  },
  gapTop: {
    marginTop: SIZES.spacing_sm,
  },
  gapTopSmall: {
    marginTop: 6,
  },
  sectionGap: {
    marginTop: SIZES.spacing_xl,
    marginBottom: SIZES.spacing_md,
  },

  nextTrip: {
    marginHorizontal: SIZES.spacing_lg,
  },
  tileRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: SIZES.spacing_lg,
    overflow: 'hidden',
  },

  journalCard: {
    width: 200,
    borderRadius: SIZES.radius_md,
    overflow: 'hidden',
    backgroundColor: COLORS.cardBackground,
  },
  journalBody: {
    padding: SIZES.spacing_md,
  },

  list: {
    paddingHorizontal: SIZES.spacing_base,
  },
  passGap: {
    marginBottom: SIZES.spacing_md,
  },

  gridRow: {
    flexDirection: 'row',
  },
  gridCard: {
    flex: 1,
    borderRadius: SIZES.radius_lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    backgroundColor: COLORS.surface,
  },
  gridBody: {
    padding: SIZES.spacing_md,
  },

  sheet: {
    marginTop: -SIZES.spacing_lg,
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: SIZES.radius_xl,
    borderTopRightRadius: SIZES.radius_xl,
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_lg,
  },
  statsRow: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
    marginTop: SIZES.spacing_lg,
  },
  statTile: {
    flex: 1,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    marginBottom: SIZES.spacing_md,
  },
  placeText: {
    flex: 1,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius_xl,
    padding: SIZES.spacing_base,
    marginBottom: SIZES.spacing_md,
    borderWidth: 1,
    borderColor: isDark ? '#1F2B36' : '#E9EDF1',
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
  },
  headTitle: { flex: 1 },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SIZES.spacing_base,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: SIZES.spacing_sm + 2,
  },
  rowText: { flex: 1 },
  gapMd: { marginTop: SIZES.spacing_md },
  gapXs: { marginTop: SIZES.spacing_xs },
  gapBottom: { marginBottom: SIZES.spacing_md },
  itinerary: { padding: SIZES.spacing_base },
  chipsRow: {
    flexDirection: 'row',
    gap: SIZES.spacing_sm,
    marginBottom: SIZES.spacing_md,
  },
  slotCard: { paddingVertical: SIZES.spacing_md },
  journalBody: { padding: SIZES.spacing_lg },
}));

// ── Trip tabs and lists ─────────────────────────────────────────────────────

/** A white card like the trip tabs' (Budget, Checklist). */
function Card({ children, style }) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

/** Card heading: round icon + title (+ a button on the right). */
function CardHead({ button = false, icon = true }) {
  const styles = useStyles();
  return (
    <View style={styles.headRow}>
      {icon && <Skeleton width={32} height={32} radius={16} />}
      <Skeleton width="38%" height={16} style={styles.headTitle} />
      {button && <Skeleton width={74} height={32} radius={16} />}
    </View>
  );
}

/** A list row: thumbnail (square or round) and two lines of text. */
function Row({ thumb = 48, round = false, trailing = false }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Skeleton width={thumb} height={thumb} radius={round ? thumb / 2 : SIZES.radius_sm} />
      <View style={styles.rowText}>
        <Skeleton width="70%" height={14} />
        <Skeleton width="45%" height={10} style={styles.gapTopSmall} />
      </View>
      {trailing && <Skeleton width={56} height={14} />}
    </View>
  );
}

/** Budget tab: summary (amount, bar, three stats), where it's going, expenses. */
export function BudgetSkeleton() {
  const styles = useStyles();
  return (
    <Group label="Loading budget">
      <Card>
        <CardHead button icon={false} />
        <Skeleton width="55%" height={28} style={styles.gapMd} />
        <Skeleton width="100%" height={8} radius={4} style={styles.gapMd} />
        <Skeleton width="70%" height={12} style={styles.gapXs} />
      </Card>
      <Card>
        <Skeleton width="42%" height={16} />
        <Skeleton width="100%" height={10} radius={5} style={styles.gapMd} />
        {[0, 1, 2].map((i) => <Row key={i} thumb={30} round trailing />)}
      </Card>
      <Card>
        <CardHead icon={false} />
        {[0, 1, 2].map((i) => <Row key={i} thumb={40} round trailing />)}
      </Card>
    </Group>
  );
}

/** Checklist tab: the add box, then a card of to-dos (tick circle + text). */
export function ChecklistSkeleton({ count = 5 }) {
  const styles = useStyles();
  // Ring + count, the tabs, category cards, then the list.
  return (
    <Group label="Loading checklist">
      <View style={styles.checklistHero}>
        <Skeleton width={64} height={64} radius={32} />
        <View style={styles.checklistHeroText}>
          <Skeleton width="55%" height={22} />
          <Skeleton width="80%" height={12} />
        </View>
      </View>
      <View style={styles.checklistTabs}>
        {[36, 40, 40].map((w, i) => <Skeleton key={i} width={w} height={14} />)}
      </View>
      <Skeleton width={110} height={16} style={styles.gapBottom} />
      <View style={styles.checklistCats}>
        {[0, 1, 2].map((i) => <Skeleton key={i} width={136} height={104} radius={SIZES.radius_lg} />)}
      </View>
      <Card>
        <Skeleton width="25%" height={16} />
        {Array.from({ length: count }, (_, i) => <Row key={i} thumb={22} round />)}
      </Card>
    </Group>
  );
}

/** Itinerary sheet: day chips, then morning / afternoon / evening with stops. */
export function ItinerarySkeleton() {
  const styles = useStyles();
  return (
    <Group label="Loading your plan" style={styles.itinerary}>
      <View style={styles.chipsRow}>
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} width={78} height={34} radius={17} />)}
      </View>
      {[0, 1, 2].map((slot) => (
        <Card key={slot} style={styles.slotCard}>
          <Skeleton width="34%" height={14} />
          <Row thumb={40} round />
        </Card>
      ))}
    </Group>
  );
}

/** Plain lists of rows (people, stories, trips to pick): thumbnail + two lines. */
export function RowListSkeleton({ count = 5, thumb = 56, round = false, label = 'Loading' }) {
  const styles = useStyles();
  return (
    <Group label={label} style={styles.list}>
      {Array.from({ length: count }, (_, i) => <Row key={i} thumb={thumb} round={round} />)}
    </Group>
  );
}

/** Opening a journal: cover photo, title, author line and paragraphs. */
/** @param {React.ReactNode} [cover]  shown in place of the cover placeholder (the photo you tapped) */
export function JournalDetailSkeleton({ cover } = {}) {
  const styles = useStyles();
  return (
    <Group label="Opening the story">
      {cover || <Skeleton width="100%" height={TRIP_HERO_HEIGHT} radius={0} />}
      <View style={styles.journalBody}>
        <Skeleton width="80%" height={26} />
        <View style={[styles.row, styles.gapMd]}>
          <Skeleton width={36} height={36} radius={18} />
          <Skeleton width="40%" height={12} style={styles.headTitle} />
        </View>
        {[100, 96, 92, 60].map((w, i) => (
          <Skeleton key={i} width={`${w}%`} height={12} style={styles.gapMd} />
        ))}
      </View>
    </Group>
  );
}
