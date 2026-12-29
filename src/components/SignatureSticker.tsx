import React, { useEffect, useMemo, useRef } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import type { Rect, SavedSignature, SignatureAnnotation } from '@/types';
import { movedRect, resizedRect } from '@/geometry/rects';
import { isDeliberate, overlayFactor } from '@/geometry/viewport';
import { colors } from '@/theme';
import type { ActiveDrag, NavigationGestures } from './canvasGestures';
import { SignatureGlyph } from './SignatureGlyph';

type Props = {
  annotation: SignatureAnnotation;
  signature: SavedSignature;
  /** Canvas units (dp at zoom 1) per page point. */
  scale: number;
  pageWidth: number;
  pageHeight: number;
  selected: boolean;
  /** Live zoom of the canvas this sticker sits on. */
  zoom: SharedValue<number>;
  /** Zoom the glyph should be sharp at (the zoom the viewer came to rest at). */
  detail: number;
  /** The canvas gestures, which a drag here has to share the screen with. */
  navigation: NavigationGestures;
  /** Where a drag in progress leaves the means to end it. */
  activeDrag: ActiveDrag;
  /** True while two fingers are moving the canvas. */
  isLocked: () => boolean;
  onSelect: (id: string) => void;
  onChange: (id: string, rect: Rect, commit: boolean) => void;
  onDelete: (id: string) => void;
};

/** The signature being moved, or resized by its corner handle. */
type Drag = {
  active: boolean;
  resizing: boolean;
  start: Rect;
  current: Rect;
  /** Screen dp per page point when the drag began. */
  screenPerPoint: number;
  startedAt: number;
  /** The farthest the finger got from where it went down, in screen dp. */
  travel: number;
};

const MIN_WIDTH_PT = 24;
const KNOB_SIZE = 28;
/** The knobs accept touches a little beyond what is drawn. */
const KNOB_TOUCH_SIZE = 44;
const EDGE_WIDTH = 1.5;
/** Upper bound for a signature's bitmap (16 MB). */
const GLYPH_MAX_PIXELS = 4_000_000;

type ChromeProps = {
  zoom: SharedValue<number>;
  resize: GestureType;
  remove: GestureType;
  onDelete: () => void;
};

/**
 * Outline, delete button and resize handle of the selected signature. They
 * live on the zoomed canvas but are scaled back by the live zoom, so they keep
 * the same size on screen however far in the user is.
 */
function SelectionChrome({ zoom, resize, remove, onDelete }: ChromeProps) {
  const knob = useAnimatedStyle(() => ({ transform: [{ scale: 1 / zoom.value }] }));
  const horizontal = useAnimatedStyle(() => ({ transform: [{ scaleY: 1 / zoom.value }] }));
  const vertical = useAnimatedStyle(() => ({ transform: [{ scaleX: 1 / zoom.value }] }));

  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.edge, styles.edgeTop, horizontal]} />
      <Animated.View pointerEvents="none" style={[styles.edge, styles.edgeBottom, horizontal]} />
      <Animated.View pointerEvents="none" style={[styles.edge, styles.edgeLeft, vertical]} />
      <Animated.View pointerEvents="none" style={[styles.edge, styles.edgeRight, vertical]} />
      <GestureDetector gesture={remove}>
        <Animated.View
          style={[styles.knobTouch, styles.deleteKnob, knob]}
          accessible
          accessibilityRole="button"
          accessibilityLabel="Remove signature"
          accessibilityActions={[{ name: 'activate' }]}
          onAccessibilityAction={onDelete}
        >
          <View style={[styles.knob, styles.deleteColor]}>
            <Ionicons name="close" size={16} color="#fff" />
          </View>
        </Animated.View>
      </GestureDetector>
      <GestureDetector gesture={resize}>
        <Animated.View style={[styles.knobTouch, styles.resizeKnob, knob]} accessibilityLabel="Resize signature">
          <View style={[styles.knob, styles.resizeColor]}>
            <Ionicons name="resize" size={14} color="#fff" />
          </View>
        </Animated.View>
      </GestureDetector>
    </>
  );
}

/**
 * A placed signature. A tap selects it; once selected, one finger moves it and
 * the corner handle resizes it, always in proportion. Two fingers keep moving
 * and zooming the page, also when they land on the signature.
 */
export function SignatureSticker(props: Props) {
  const { annotation, signature, scale, selected, zoom, detail, navigation } = props;
  const { rect } = annotation;

  // Gestures are created once per selection state and read the props through
  // this ref, so a re-render mid-drag never recreates the handlers.
  const latest = useRef(props);
  latest.current = props;

  // The drag in progress. It lives in a ref rather than in variables shared by
  // the callbacks below: gesture callbacks are compiled to worklets, and a
  // worklet works on its own copy of every outer variable it reads.
  const drag = useRef<Drag>({
    active: false,
    resizing: false,
    start: rect,
    current: rect,
    screenPerPoint: 1,
    startedAt: 0,
    travel: 0,
  });

  const gesture = useMemo(() => {
    /** Ends the drag in progress, leaving the signature at `final`. */
    const settle = (final: Rect) => {
      const p = latest.current;
      drag.current.active = false;
      p.activeDrag.current = null;
      p.onChange(p.annotation.id, final, true);
    };

    // Two fingers took over to move the page, or the touch was taken away.
    // The first finger of a pinch may have nudged the signature before the
    // second one landed; that is put back.
    const interrupt = () => {
      const d = drag.current;
      if (!d.active) return;
      settle(isDeliberate(Date.now() - d.startedAt, d.travel) ? d.current : d.start);
    };

    const begin = (resizing: boolean) => {
      const p = latest.current;
      const d = drag.current;
      // A finger landing here while two others move the page is not a drag.
      if (p.isLocked()) return;
      // Any drag still on record is over, even if its end was never reported.
      p.activeDrag.current?.();
      d.active = true;
      d.resizing = resizing;
      d.start = p.annotation.rect;
      d.current = d.start;
      // Finger travel is measured on screen; dividing by the page scale and
      // the canvas zoom gives page points. The zoom cannot change during the
      // drag: zooming ends it.
      d.screenPerPoint = Math.max(p.scale * p.zoom.value, 0.0001);
      d.startedAt = Date.now();
      d.travel = 0;
      p.activeDrag.current = interrupt;
    };

    const update = (resizing: boolean, translationX: number, translationY: number) => {
      const p = latest.current;
      const d = drag.current;
      if (!d.active || d.resizing !== resizing) return;
      d.travel = Math.max(d.travel, Math.hypot(translationX, translationY));
      const dx = translationX / d.screenPerPoint;
      const dy = translationY / d.screenPerPoint;
      d.current = resizing
        ? resizedRect(
            d.start,
            dx,
            p.signature.height / Math.max(p.signature.width, 1),
            MIN_WIDTH_PT,
            p.pageWidth,
            p.pageHeight,
          )
        : movedRect(d.start, dx, dy, p.pageWidth, p.pageHeight);
      p.onChange(p.annotation.id, d.current, false);
    };

    const finish = (resizing: boolean, success: boolean) => {
      const d = drag.current;
      if (!d.active || d.resizing !== resizing) return;
      if (success) settle(d.current);
      else interrupt();
    };

    const select = () => latest.current.onSelect(latest.current.annotation.id);
    const removeSelf = () => latest.current.onDelete(latest.current.annotation.id);

    // The callbacks below only pass the event on to the functions above.

    const tap = Gesture.Tap()
      .withTestId('signature-tap')
      .runOnJS(true)
      .onEnd((_event, success) => {
        if (success) select();
      });

    const remove = Gesture.Tap()
      .withTestId('signature-remove')
      .runOnJS(true)
      .onEnd((_event, success) => {
        if (success) removeSelf();
      });

    // One finger on the selected signature moves it, so the page must not
    // scroll with that finger. A second finger still gets to move the page,
    // which ends the drag (see `interrupt`).
    const pan = Gesture.Pan()
      .withTestId('signature-move')
      .runOnJS(true)
      .enabled(selected)
      .minDistance(2)
      .maxPointers(1)
      .blocksExternalGesture(navigation.oneFinger)
      .simultaneousWithExternalGesture(navigation.twoFinger)
      .onStart(() => begin(false))
      .onUpdate((event) => update(false, event.translationX, event.translationY))
      .onEnd((_event, success) => finish(false, success));

    const handle = Gesture.Pan()
      .withTestId('signature-resize')
      .runOnJS(true)
      .minDistance(1)
      .maxPointers(1)
      .blocksExternalGesture(navigation.oneFinger)
      .simultaneousWithExternalGesture(navigation.twoFinger)
      .onStart(() => begin(true))
      .onUpdate((event) => update(true, event.translationX, event.translationY))
      .onEnd((_event, success) => finish(true, success));

    return { body: Gesture.Race(tap, pan), handle, remove };
  }, [selected, navigation]);

  // A signature that goes away mid-drag (undo, for one) leaves nothing behind.
  useEffect(
    () => () => {
      if (!drag.current.active) return;
      drag.current.active = false;
      latest.current.activeDrag.current = null;
    },
    [],
  );

  const left = rect.x * scale;
  const top = rect.y * scale;
  const width = rect.width * scale;
  const height = rect.height * scale;
  const resolution = overlayFactor(detail, width, height, PixelRatio.get(), GLYPH_MAX_PIXELS);

  return (
    <View style={[styles.container, { left, top, width, height }]} pointerEvents="box-none">
      <GestureDetector gesture={gesture.body}>
        <View style={[styles.body, selected && styles.bodySelected]}>
          <SignatureGlyph signature={signature} width={width} height={height} resolution={resolution} />
        </View>
      </GestureDetector>
      {selected && (
        <SelectionChrome
          zoom={zoom}
          resize={gesture.handle}
          remove={gesture.remove}
          onDelete={() => props.onDelete(annotation.id)}
        />
      )}
    </View>
  );
}

const shadow = {
  shadowColor: '#000',
  shadowOpacity: 0.2,
  shadowRadius: 2,
  shadowOffset: { width: 0, height: 1 },
  elevation: 3,
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
  },
  body: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
  },
  bodySelected: {
    backgroundColor: 'rgba(37, 99, 235, 0.06)',
  },
  edge: {
    position: 'absolute',
    backgroundColor: colors.selection,
  },
  edgeTop: { left: 0, right: 0, top: -EDGE_WIDTH / 2, height: EDGE_WIDTH },
  edgeBottom: { left: 0, right: 0, bottom: -EDGE_WIDTH / 2, height: EDGE_WIDTH },
  edgeLeft: { top: 0, bottom: 0, left: -EDGE_WIDTH / 2, width: EDGE_WIDTH },
  edgeRight: { top: 0, bottom: 0, right: -EDGE_WIDTH / 2, width: EDGE_WIDTH },
  // Centred on a corner of the signature; the visible knob sits in its middle.
  knobTouch: {
    position: 'absolute',
    width: KNOB_TOUCH_SIZE,
    height: KNOB_TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteKnob: {
    top: -KNOB_TOUCH_SIZE / 2,
    right: -KNOB_TOUCH_SIZE / 2,
  },
  resizeKnob: {
    bottom: -KNOB_TOUCH_SIZE / 2,
    right: -KNOB_TOUCH_SIZE / 2,
  },
  knob: {
    width: KNOB_SIZE,
    height: KNOB_SIZE,
    borderRadius: KNOB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow,
  },
  deleteColor: {
    backgroundColor: colors.danger,
  },
  resizeColor: {
    backgroundColor: colors.selection,
  },
});
