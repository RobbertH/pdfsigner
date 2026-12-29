import type { GestureType } from 'react-native-gesture-handler';

/**
 * The gestures of the document canvas itself. Layers on the canvas use them to
 * say how their own gestures relate to scrolling and zooming.
 */
export type NavigationGestures = {
  /** One finger scrolling the document (hand tool only). */
  oneFinger: GestureType;
  /** Two fingers scrolling and zooming, in every tool. */
  twoFinger: GestureType;
};

/**
 * Holds the function that ends the signature drag or resize in progress, if
 * there is one, so that the canvas can end it when two fingers take over.
 */
export type ActiveDrag = { current: (() => void) | null };
