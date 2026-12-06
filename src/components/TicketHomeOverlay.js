import React, { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  Easing,
  useReducedMotion,
  runOnJS,
} from 'react-native-reanimated';

/*
 * Back from a trip page to My Trips: the page's ticket (a copy, drawn where
 * it was) flies down and shrinks onto that trip's pass in the list, then
 * hands over to it. My Trips keeps that pass hidden until it lands.
 *
 *   flyTicketHome({ tripId, rect, content })     // from the trip page
 *   registerTripPasses({ measure, hide })        // from My Trips
 *
 * If the pass can't be found (scrolled away, list not there), the copy just
 * fades. Mounted once (TicketHomeHost, in App.js), above the screens.
 */

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
// The list is already there under the page: the ticket sets off at once,
// landing while the page slides away.
const POP_WAIT = 16;


let show = null;
let passes = null; // { measure(tripId, cb), hide(tripId | null) }

/** My Trips: how to find a trip's pass on screen, and hide one while a ticket flies to it. */
export function registerTripPasses(api) {
  passes = api;
  return () => { if (passes === api) passes = null; };
}

/** onShown: the copy is on screen (hide the original only then: no gap). */
export function flyTicketHome({ tripId, rect, content, onShown }) {
  if (!show || !rect || !content) return;
  show({ id: Date.now(), tripId, rect, content, onShown });
}

export function TicketHomeHost() {
  const [job, setJob] = useState(null);
  useEffect(() => {
    show = setJob;
    return () => { show = null; };
  }, []);
  if (!job) return null;
  const { id, tripId, rect, content, onShown } = job;
  return <TicketHome key={id} tripId={tripId} rect={rect} content={content} onShown={onShown} onDone={() => setJob(null)} />;
}

function TicketHome({ tripId, rect, content, onShown, onDone }) {
  const { height: H } = useWindowDimensions();
  const reduced = useReducedMotion();
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const sx = useSharedValue(1);
  const sy = useSharedValue(1);
  const fade = useSharedValue(1);

  useEffect(() => {
    passes?.hide(tripId);
    const gone = () => {
      passes?.hide(null);
      onDone();
    };
    const fadeAway = () => {
      passes?.hide(null);
      fade.set(withTiming(0, { duration: 220, easing: EASE_OUT }, (ok) => { if (ok) runOnJS(onDone)(); }));
    };
    const t = setTimeout(() => {
      if (!passes) { fadeAway(); return; }
      passes.measure(tripId, (to) => {
        if (!to || !to.width || to.y > H || to.y + to.height < 0 || reduced) { fadeAway(); return; }
        const spring = { duration: 560, dampingRatio: 0.9 };
        // Only up or down: both pages have the same side margins, and while
        // the list slides back in (iPhone) its sideways position isn't final
        // yet, so going by it would land the copy off to one side.
        dy.set(withSpring(to.y + to.height / 2 - (rect.y + rect.height / 2), spring));
        sy.set(withSpring(to.height / rect.height, spring));
        // Landed: the real pass shows and the copy goes in the same update
        // (one frame), so the two are never on screen together: their
        // shadows would add up into a dark flash.
        setTimeout(gone, 520);
      });
    }, POP_WAIT);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const style = useAnimatedStyle(() => ({
    opacity: fade.get(),
    transform: [
      { translateX: dx.get() },
      { translateY: dy.get() },
      { scaleX: sx.get() },
      { scaleY: sy.get() },
    ],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      onLayout={() => onShown?.()}
      style={[styles.copy, { left: rect.x, top: rect.y, width: rect.width, height: rect.height }, style]}
    >
      {content}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  copy: {
    position: 'absolute',
    zIndex: 900,
    elevation: 900,
  },
});
