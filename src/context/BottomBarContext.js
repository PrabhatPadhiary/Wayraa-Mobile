import React, { createContext, useContext, useState, useCallback, useMemo, useRef } from 'react';

/**
 * BottomBarContext — shared state for the single persistent app tab bar.
 *
 * Screens (e.g. DestinationDetailScreen) can:
 *   - toggle `collapsed` as the user scrolls, so the tab bar animates from a
 *     full bar into a Home-only circle;
 *   - register a `cta` ({ label, icon, onPress }) that appears beside the
 *     circle when collapsed;
 *   - register `tabs` (the trip screen's section tabs) that appear beside the
 *     circle instead. Tabs keep the bar collapsed while registered;
 *   - set `hidden` to slide the whole bar down off screen (Home hides it
 *     while you scroll down and brings it back when you scroll up);
 *   - claimBar(owner, { cta, away }) / releaseBar(owner): collapse with a CTA on
 *     behalf of one screen (owner = its route key). releaseBar only clears it
 *     if that screen still owns it, so a screen going into the background
 *     can't wipe the bar the next screen has just set up. `away: true` keeps
 *     the bar off screen instead (whatever the scroll does), e.g. while
 *     choosing places with nothing chosen yet: nothing to show until there is.
 *     `ctaOnly: true` drops the Home circle and lets the CTA take the whole
 *     bar (choosing places: the back arrow is the way out, not the tabs).
 *
 * `tabs` is owned: { owner, items: [{ key, label, icon, iconFamily? }], activeKey, onChange }.
 * `iconFamily: 'feather'` draws a Feather line icon; otherwise Ionicons
 * (filled when active, `-outline` when not).
 * `clearTabs(owner)` only clears tabs registered by that owner, so a screen
 * that is leaving can't wipe tabs the next screen has already registered.
 *
 * When no screen registers anything, the tab bar just renders normally.
 */
const BottomBarContext = createContext(null);

export function BottomBarProvider({ children }) {
  const [collapsed, setCollapsed] = useState(false);
  const [cta, setCta] = useState(null); // { label, icon, onPress } | null
  const [tabs, setTabs] = useState(null);
  // Hidden by a scroll: one value for the whole app. Screens just say what
  // they want; saying it again changes nothing (no re-render per scroll).
  const [hidden, setHiddenState] = useState(false);
  const hiddenNow = useRef(false);
  const setHidden = useCallback((next) => {
    const v = !!next;
    if (hiddenNow.current === v) return;
    hiddenNow.current = v;
    setHiddenState(v);
  }, []);
  // Kept off screen by the screen that owns the bar (claimBar `away`).
  const [away, setAway] = useState(false);
  // The CTA alone, full width, no Home circle (claimBar `ctaOnly`).
  const [ctaOnly, setCtaOnly] = useState(false);

  // Screens call this on unmount / blur to clear their collapse + CTA.
  const owner = useRef(null);
  const reset = useCallback(() => {
    owner.current = null;
    setCollapsed(false);
    setCta(null);
    setHidden(false);
    setAway(false);
    setCtaOnly(false);
  }, [setHidden]);

  const claimBar = useCallback((who, { cta: nextCta = null, away: nextAway = false, ctaOnly: nextCtaOnly = false } = {}) => {
    owner.current = who;
    setCollapsed(true);
    setCta(nextCta);
    setAway(nextAway);
    setCtaOnly(nextCtaOnly);
  }, []);

  const releaseBar = useCallback((who) => {
    if (owner.current !== who) return;
    owner.current = null;
    setCollapsed(false);
    setCta(null);
    setAway(false);
    setCtaOnly(false);
  }, []);

  // Scrolling, as a signal (no state: nothing re-renders per scroll). The
  // tab bar listens to close its opened menu back to the circle + button.
  const scrollListeners = useRef(new Set());
  const notifyScroll = useCallback(() => {
    scrollListeners.current.forEach((fn) => fn());
  }, []);
  const onScrollActivity = useCallback((fn) => {
    scrollListeners.current.add(fn);
    return () => scrollListeners.current.delete(fn);
  }, []);

  const clearTabs = useCallback((owner) => {
    setTabs((current) => (current && current.owner === owner ? null : current));
  }, []);

  const value = useMemo(
    () => ({
      collapsed, setCollapsed, cta, setCta, tabs, setTabs, clearTabs,
      hidden: hidden || away, ctaOnly, setHidden, reset, claimBar, releaseBar,
      notifyScroll, onScrollActivity,
    }),
    [collapsed, cta, tabs, hidden, away, ctaOnly, setHidden, reset, clearTabs, claimBar, releaseBar, notifyScroll, onScrollActivity]
  );

  return <BottomBarContext.Provider value={value}>{children}</BottomBarContext.Provider>;
}

export function useBottomBar() {
  const ctx = useContext(BottomBarContext);
  if (!ctx) {
    // Safe no-op fallback so components don't crash if used outside a provider.
    return {
      collapsed: false,
      setCollapsed: () => {},
      cta: null,
      setCta: () => {},
      tabs: null,
      setTabs: () => {},
      clearTabs: () => {},
      hidden: false,
      setHidden: () => {},
      reset: () => {},
      claimBar: () => {},
      releaseBar: () => {},
      notifyScroll: () => {},
      onScrollActivity: () => () => {},
    };
  }
  return ctx;
}

export default BottomBarContext;
