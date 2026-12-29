import React, { useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, State } from 'react-native-gesture-handler';
import Svg, { Path } from 'react-native-svg';
import type { InkStyle, InkTool, PageInfo, Point, Rect, Tool } from '@/types';
import { strokeToSvgPath, thinPoints } from '@/geometry/strokes';
import {
  isDeliberate,
  oversized,
  pageAtPoint,
  pointsAlong,
  type DocumentLayout,
  type Size,
  type ViewTransform,
} from '@/geometry/viewport';
import type { NavigationGestures } from './canvasGestures';

type Props = {
  tool: Tool;
  inkStyle: InkStyle;
  pages: readonly PageInfo[];
  layout: DocumentLayout;
  viewport: Size;
  /** Current zoom and position of the canvas; read once when a stroke starts. */
  getView: () => ViewTransform;
  /** True while two fingers are moving the canvas. */
  isNavigating: () => boolean;
  /** The canvas gestures. They must keep working while a finger draws. */
  navigation: NavigationGestures;
  onSelect: (id: string | null) => void;
  onStroke: (pageIndex: number, tool: InkTool, style: InkStyle, points: Point[]) => void;
  onErase: (pageIndex: number, point: Point, radius: number) => void;
};

export type DrawingLayerHandle = {
  /** Ends the stroke in progress because the fingers started moving the canvas. */
  interrupt: () => void;
};

/** Eraser reach and stroke thinning are fixed on screen, whatever the zoom. */
const ERASER_RADIUS_DP = 12;
const THIN_DISTANCE_DP = 1;
const TAP_SLOP_DP = 12;

type InkStroke = {
  kind: 'ink';
  tool: InkTool;
  style: InkStyle;
  pageIndex: number;
  /** Canvas units per page point, and the page's position on the canvas. */
  pageScale: number;
  pageLeft: number;
  pageTop: number;
  zoom: number;
  /** In page points. */
  points: Point[];
  /** Part of the page that was on screen when the stroke began (canvas units). */
  region: Rect;
  startedAt: number;
  /** How far the finger has moved, in canvas units, and where it was last. */
  travel: number;
  last: Point;
};

type EraseStroke = { kind: 'erase'; zoom: number; last: Point };

type Stroke = InkStroke | EraseStroke;

/** What the finger on the surface is doing. */
type Session = {
  stroke: Stroke | null;
  /** More than one finger is down: that is navigation, not drawing. */
  multiTouch: boolean;
  /** The finger went up (as opposed to the touch being taken away). */
  lifted: boolean;
};

/**
 * The stroke being drawn. It is rasterised at screen resolution over just the
 * visible part of the page, so it is sharp at any zoom and costs the same to
 * redraw however far in the user is.
 */
function DraftStroke({ stroke }: { stroke: InkStroke }) {
  const { region, pageScale, style } = stroke;
  if (!(region.width > 0) || !(region.height > 0)) return null;
  const box = oversized(region.width, region.height, stroke.zoom);
  const viewBox = [
    (region.x - stroke.pageLeft) / pageScale,
    (region.y - stroke.pageTop) / pageScale,
    region.width / pageScale,
    region.height / pageScale,
  ].join(' ');
  return (
    <Svg
      pointerEvents="none"
      width={box.width}
      height={box.height}
      viewBox={viewBox}
      style={[styles.overlay, { left: region.x, top: region.y }, box]}
    >
      <Path
        d={strokeToSvgPath(stroke.points)}
        stroke={style.color}
        strokeWidth={style.width}
        strokeOpacity={style.opacity}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/**
 * The touch surface of the document, sized to the whole canvas and placed
 * under the signatures. With the hand tool a tap clears the selection; with an
 * ink tool one finger draws or erases. Because it sits inside the zoomed
 * canvas, touch positions arrive in canvas coordinates whatever the zoom.
 */
export const DrawingLayer = React.forwardRef<DrawingLayerHandle, Props>(function DrawingLayer(props, ref) {
  const { tool, layout, navigation } = props;
  // `length` only exists to make each update a new state value: the points
  // array itself is appended to in place.
  const [draft, setDraft] = useState<{ stroke: InkStroke; length: number } | null>(null);

  // Everything the gestures need, readable without recreating the handlers.
  const latest = useRef(props);
  latest.current = props;

  // It lives in a ref rather than in variables shared by the callbacks below:
  // gesture callbacks are compiled to worklets, and a worklet works on its own
  // copy of every outer variable it reads.
  const session = useRef<Session>({ stroke: null, multiTouch: false, lifted: false });

  const handlers = useMemo(() => {
    const commit = (stroke: InkStroke) => {
      const minDistance = THIN_DISTANCE_DP / (stroke.pageScale * stroke.zoom);
      latest.current.onStroke(stroke.pageIndex, stroke.tool, stroke.style, thinPoints(stroke.points, minDistance));
    };

    const eraseAt = (x: number, y: number, zoom: number) => {
      const { layout: l, pages, onErase } = latest.current;
      const pageIndex = pageAtPoint(l, x, y);
      if (pageIndex < 0) return;
      const pageScale = l.pageWidth / pages[pageIndex].width;
      onErase(
        pageIndex,
        { x: (x - l.pageLeft) / pageScale, y: (y - l.tops[pageIndex]) / pageScale },
        ERASER_RADIUS_DP / (pageScale * zoom),
      );
    };

    const begin = (x: number, y: number) => {
      const p = latest.current;
      const s = session.current;
      p.onSelect(null);
      s.stroke = null;
      s.lifted = false;
      if (s.multiTouch || p.isNavigating() || p.tool === 'hand') return;

      const view = p.getView();
      if (p.tool === 'eraser') {
        s.stroke = { kind: 'erase', zoom: view.scale, last: { x, y } };
        eraseAt(x, y, view.scale);
        return;
      }

      const pageIndex = pageAtPoint(p.layout, x, y);
      if (pageIndex < 0) return;
      const pageScale = p.layout.pageWidth / p.pages[pageIndex].width;
      const pageLeft = p.layout.pageLeft;
      const pageTop = p.layout.tops[pageIndex];
      // The part of this page that is on screen right now.
      const left = Math.max(pageLeft, -view.x / view.scale);
      const top = Math.max(pageTop, -view.y / view.scale);
      const right = Math.min(pageLeft + p.layout.pageWidth, (p.viewport.width - view.x) / view.scale);
      const bottom = Math.min(pageTop + p.layout.heights[pageIndex], (p.viewport.height - view.y) / view.scale);

      const stroke: InkStroke = {
        kind: 'ink',
        tool: p.tool,
        style: p.inkStyle,
        pageIndex,
        pageScale,
        pageLeft,
        pageTop,
        zoom: view.scale,
        points: [{ x: (x - pageLeft) / pageScale, y: (y - pageTop) / pageScale }],
        region: { x: left, y: top, width: right - left, height: bottom - top },
        startedAt: Date.now(),
        travel: 0,
        last: { x, y },
      };
      s.stroke = stroke;
      setDraft({ stroke, length: 1 });
    };

    const move = (x: number, y: number) => {
      const stroke = session.current.stroke;
      if (!stroke) return;
      if (stroke.kind === 'erase') {
        // Test the whole path since the last sample, not just where the finger is now.
        for (const point of pointsAlong(stroke.last, { x, y }, ERASER_RADIUS_DP / stroke.zoom)) {
          eraseAt(point.x, point.y, stroke.zoom);
        }
        stroke.last = { x, y };
        return;
      }
      stroke.travel += Math.hypot(x - stroke.last.x, y - stroke.last.y);
      stroke.last = { x, y };
      stroke.points.push({ x: (x - stroke.pageLeft) / stroke.pageScale, y: (y - stroke.pageTop) / stroke.pageScale });
      setDraft({ stroke, length: stroke.points.length });
    };

    const finish = (state: number) => {
      const s = session.current;
      const stroke = s.stroke;
      s.stroke = null;
      s.multiTouch = false;
      setDraft(null);
      if (!stroke || stroke.kind !== 'ink') return;
      // END is a stroke. FAILED after the finger went up is a tap that never
      // moved, which makes a dot. Anything else means the touch was taken away.
      if (state === State.END || (state === State.FAILED && s.lifted)) commit(stroke);
    };

    // Two fingers took over to move the page. What the first finger of a pinch
    // drew before the second one landed is dropped; a real stroke is kept.
    const interrupt = () => {
      const s = session.current;
      const stroke = s.stroke;
      s.stroke = null;
      setDraft(null);
      if (!stroke || stroke.kind !== 'ink') return;
      if (isDeliberate(Date.now() - stroke.startedAt, stroke.travel * stroke.zoom)) commit(stroke);
    };

    const touchesDown = (count: number) => {
      if (count < 2) return;
      session.current.multiTouch = true;
      interrupt();
    };

    const touchesUp = (remaining: number) => {
      if (remaining > 0) return;
      session.current.lifted = true;
      session.current.multiTouch = false;
    };

    const touchesCancelled = () => {
      session.current.multiTouch = false;
    };

    const deselect = () => latest.current.onSelect(null);

    // The callbacks below only pass the event on to the functions above.

    const draw = Gesture.Pan()
      .withTestId('canvas-draw')
      .runOnJS(true)
      .minDistance(0)
      .maxPointers(1)
      .simultaneousWithExternalGesture(navigation.oneFinger, navigation.twoFinger)
      .onTouchesDown((event) => touchesDown(event.numberOfTouches))
      .onTouchesUp((event) => touchesUp(event.numberOfTouches))
      .onTouchesCancelled(() => touchesCancelled())
      .onBegin((event) => begin(event.x, event.y))
      .onUpdate((event) => move(event.x, event.y))
      .onFinalize((event) => finish(event.state));

    const tap = Gesture.Tap()
      .withTestId('canvas-tap')
      .runOnJS(true)
      .maxDistance(TAP_SLOP_DP)
      .onEnd((_event, success) => {
        if (success) deselect();
      });

    return { draw, tap, interrupt };
  }, [navigation]);

  useImperativeHandle(ref, () => ({ interrupt: handlers.interrupt }), [handlers]);

  const surface = { width: layout.contentWidth, height: layout.contentHeight };

  return (
    <>
      {/* Keyed so that changing tools mounts a fresh detector instead of swapping handlers in place. */}
      {tool === 'hand' ? (
        <GestureDetector key="tap" gesture={handlers.tap}>
          <View style={[styles.overlay, surface]} />
        </GestureDetector>
      ) : (
        <GestureDetector key="draw" gesture={handlers.draw}>
          <View style={[styles.overlay, surface]} />
        </GestureDetector>
      )}
      {draft && <DraftStroke stroke={draft.stroke} />}
    </>
  );
});

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
});
