import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useBottomBar } from '../context/BottomBarContext';

const TOP_ZONE = 80;     // always show the bar this close to the top
const END_ZONE = 40;     // ...and this close to the end (nothing left to read)
const HIDE_AFTER = 50;   // a deliberate scroll down before it hides
const SHOW_AFTER = 10;   // a small scroll up brings it back
const SHORT_SLACK = 4;   // a page this close to fitting counts as not scrolling

/**
 * The tab bar slides away while you scroll down and comes back when you
 * scroll up a little, near the top, at the end of the page, or on a page too
 * short to scroll. Only your own scrolling counts (a finger dragging, or the
 * glide after a flick): scrolls the app does itself (restoring where you
 * were, jumping to a notification's spot) never hide it.
 *
 *   const onBarScroll = useHideTabBarOnScroll();
 *   <FlatList onScroll={onBarScroll} {...onBarScroll.drag} scrollEventThrottle={16} … />
 *
 * `onBarScroll.drag` holds the drag / momentum / content-size handlers that
 * tell it when you're scrolling. A list with its own handlers of those names
 * calls ours from them (e.g. `onMomentumScrollEnd={(e) => { onBarScroll.drag.onMomentumScrollEnd(e); check(); }}`).
 *
 * `resetKey`: when it changes (e.g. the screen switches section), the bar comes back.
 * `pinned`: while true the bar stays up whatever the scroll (e.g. while it
 * holds "Add 3 places": the action and the count shouldn't slide away).
 * `enabled: false`: the bar never hides here (scrolling still closes an
 * opened menu on the bar).
 */
export default function useHideTabBarOnScroll(resetKey, { pinned = false, enabled = true } = {}) {
  const { setHidden, notifyScroll } = useBottomBar();
  const lastY = useRef(null);     // null: the next event only sets where we are
  const travel = useRef(0);       // distance moved one way (+ down, - up)
  const dragging = useRef(false); // your finger, or the glide after it
  const endTimer = useRef(null);
  const viewH = useRef(0);
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const restart = useCallback(() => {
    lastY.current = null;
    travel.current = 0;
    setHidden(false);
  }, [setHidden]);

  // A new section starts with the bar showing.
  useEffect(() => { restart(); }, [resetKey, restart]);

  // Pinned or switched off: bring it back now, and keep it.
  useEffect(() => { if (pinned || !enabled) setHidden(false); }, [pinned, enabled, setHidden]);

  // Bring it back when leaving the screen (and start afresh next time).
  useFocusEffect(useCallback(() => () => { clearTimeout(endTimer.current); restart(); }, [restart]));
  useEffect(() => () => clearTimeout(endTimer.current), []);

  const onScroll = useCallback((e) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const y = contentOffset.y;
    viewH.current = layoutMeasurement.height;
    const maxY = contentSize.height - layoutMeasurement.height;

    if (!enabledRef.current) {
      if (lastY.current != null && Math.abs(y - lastY.current) > 12) notifyScroll();
      lastY.current = y;
      return;
    }
    // Nothing to scroll: the bar has no reason to be away.
    if (maxY <= SHORT_SLACK) { setHidden(false); lastY.current = y; return; }
    // Not you (the app scrolled), pinned, or the first event after a reset:
    // just note where the page is.
    if (!dragging.current || pinnedRef.current || lastY.current == null) {
      lastY.current = y;
      travel.current = 0;
      if (y < TOP_ZONE) setHidden(false);
      return;
    }
    // The bounce past either edge isn't a direction.
    if (y < 0 || y > maxY) return;

    const dy = y - lastY.current;
    lastY.current = y;
    if (!dy) return;
    notifyScroll(); // a real scroll closes an opened menu on the bar

    if (y < TOP_ZONE || y >= maxY - END_ZONE) {
      travel.current = 0;
      setHidden(false);
      return;
    }
    // Keep counting while it goes the same way; start again when it turns.
    travel.current = Math.sign(dy) === Math.sign(travel.current) ? travel.current + dy : dy;
    if (travel.current > HIDE_AFTER) setHidden(true);
    else if (travel.current < -SHOW_AFTER) setHidden(false);
  }, [setHidden, notifyScroll]);

  const drag = useMemo(() => ({
    onScrollBeginDrag: (e) => {
      clearTimeout(endTimer.current);
      dragging.current = true;
      lastY.current = e?.nativeEvent?.contentOffset?.y ?? null;
      travel.current = 0;
    },
    // A flick glides on (momentum begins and keeps it counting); a plain
    // lift-off stops here.
    onScrollEndDrag: () => {
      clearTimeout(endTimer.current);
      endTimer.current = setTimeout(() => { dragging.current = false; }, 120);
    },
    onMomentumScrollBegin: () => {
      clearTimeout(endTimer.current);
      dragging.current = true;
    },
    onMomentumScrollEnd: () => {
      clearTimeout(endTimer.current);
      dragging.current = false;
    },
    // The page got shorter (a filter, a section folded) and can't scroll any
    // more: there'd be no way to scroll the bar back, so bring it back.
    onContentSizeChange: (_w, h) => {
      if (viewH.current && h <= viewH.current + SHORT_SLACK) setHidden(false);
    },
  }), [setHidden]);

  // The scroll handler, carrying the rest: <List onScroll={fn} {...fn.drag} />.
  return useMemo(() => Object.assign((e) => onScroll(e), { drag }), [onScroll, drag]);
}
