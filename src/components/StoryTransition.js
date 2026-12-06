import React from 'react';
import { useIsFocused } from '@react-navigation/native';
import { Image } from 'expo-image';
import Animated, { SharedTransition, SharedTransitionBoundary, Easing } from 'react-native-reanimated';

/*
 * A story card's photo grows into the story page's photo (and shrinks back
 * on the way out): Reanimated's shared element transitions, still
 * experimental. They need the ENABLE_SHARED_ELEMENT_TRANSITIONS flag in
 * package.json ("reanimated" → "staticFeatureFlags") and a native build;
 * without the flag Reanimated ignores the tags, so the app opens stories
 * the normal way.
 *
 * Only Community → story uses it. How it works: each screen taking part is
 * wrapped in a ScreenBoundary (active while focused); when the focused one
 * changes, a view tagged with the same name on both screens flies from where
 * it was to where it lands. The tagged photo has to be on the new screen in
 * its first frame, so the story page shows the card's photo while it loads.
 */

/** Off: no tags, no boundaries; stories open with the plain screen slide. */
export const STORY_TRANSITION = true;

/** The name both ends of the flight share (one story's photo). */
export const storyPhotoTag = (journalId) => (STORY_TRANSITION && journalId != null ? `story-photo-${journalId}` : undefined);

/** The flight: iOS's sheet curve, quick to start with a long gentle settle. */
export const storyPhotoTransition = SharedTransition.duration(450).easing(Easing.bezier(0.32, 0.72, 0, 1));

/** expo-image's Image, able to carry a sharedTransitionTag. */
export const AnimatedImage = Animated.createAnimatedComponent(Image);

/** Wrap a screen that takes part: its tagged views count while it's focused. */
export function ScreenBoundary({ children }) {
  const focused = useIsFocused();
  if (!STORY_TRANSITION) return children;
  return <SharedTransitionBoundary isActive={focused}>{children}</SharedTransitionBoundary>;
}
