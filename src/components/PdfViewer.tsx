import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, PixelRatio, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { Annotation, InkAnnotation, InkStyle, InkTool, Point, Rect, SavedSignature, Tool } from '@/types';
import { groupAnnotationsByPage, type PageAnnotations } from '@/geometry/ink';
import {
  clamp,
  clampTranslation,
  followTouches,
  layoutPages,
  minTranslation,
  pageIndexAt,
  summarizeTouches,
  viewWindow,
  visiblePages,
  type PageRange,
  type Size,
  type TouchSummary,
  type ViewTransform,
  type ZoomLimits,
} from '@/geometry/viewport';
import { renderWidthFor, type PageImageSource } from '@/pdf/pageImages';
import { MAX_ZOOM, MIN_ZOOM, PAGE_GAP, colors } from '@/theme';
import type { NavigationGestures } from './canvasGestures';
import { DrawingLayer, type DrawingLayerHandle } from './DrawingLayer';
import { PdfPageView } from './PdfPageView';
import { SignatureSticker } from './SignatureSticker';

type Props = {
  source: PageImageSource;
  annotations: readonly Annotation[];
  signatures: Record<string, SavedSignature>;
  tool: Tool;
  inkStyle: InkStyle;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onStroke: (pageIndex: number, tool: InkTool, style: InkStyle, points: Point[]) => void;
  /** `point` and `radius` are in page points. */
  onErase: (pageIndex: number, point: Point, radius: number) => void;
  onSignatureChange: (id: string, rect: Rect, commit: boolean) => void;
  onSignatureDelete: (id: string) => void;
  onVisiblePageChange: (pageIndex: number) => void;
};

/** Where something new should be placed so that it appears in view. */
export type Placement = {
  pageIndex: number;
  /** Middle of the visible part of that page, in page points. */
  center: Point;
  zoom: number;
};

export type PdfViewerHandle = {
  scrollToPage: (pageIndex: number) => void;
  currentPage: () => number;
  placement: () => Placement;
};

/** Everything the gestures need to know about the layout, mirrored to the UI thread. */
type Geometry = {
  viewportWidth: number;
  viewportHeight: number;
  contentWidth: number;
  contentHeight: number;
  pageWidth: number;
  tops: number[];
  heights: number[];
};

type PageWindow = { first: number; last: number; current: number };

/** The zoom and visible pages the viewer last came to rest at. */
type Detail = { zoom: number; first: number; last: number };

const NO_GEOMETRY: Geometry = {
  viewportWidth: 0,
  viewportHeight: 0,
  contentWidth: 0,
  contentHeight: 0,
  pageWidth: 0,
  tops: [],
  heights: [],
};
const NO_TOUCHES: TouchSummary = { count: 0, x: 0, y: 0, span: 0 };
const NO_INK: InkAnnotation[] = [];

/** Viewport heights of pages kept mounted above and below what is visible. */
const WINDOW_MARGIN = 1;
/** One-finger travel before the page starts to follow (dp). */
const PAN_SLOP = 8;
const ZOOM_LIMITS: ZoomLimits = { min: MIN_ZOOM, max: MAX_ZOOM, minSpan: 8 };
const MIN_FLING_VELOCITY = 50;
/** How long the view must be at rest before pages are re-rendered for the new zoom. */
const SETTLE_DELAY_MS = 150;
const INDICATOR_WIDTH = 3;
const INDICATOR_INSET = 4;
const INDICATOR_MIN_LENGTH = 36;

/**
 * The document canvas: all pages stacked vertically, moved and zoomed with a
 * single transform.
 *
 * The pages are laid out once at zoom 1. Scrolling and zooming only change
 * three numbers on the UI thread (scale and translation), which are kept
 * within bounds on every frame. Whatever is on screen while the fingers are
 * down is therefore already the final state: letting go changes nothing.
 * Sharper page bitmaps for the new zoom are swapped in afterwards.
 *
 * Gestures:
 * - two fingers pan and zoom, following the fingers exactly, in every tool
 *   and wherever they land;
 * - one finger pans with the hand tool (or moves the selected signature it
 *   lands on), and draws or erases otherwise. A stroke or signature drag in
 *   progress ends when a second finger joins.
 */
export const PdfViewer = React.forwardRef<PdfViewerHandle, Props>(function PdfViewer(
  {
    source,
    annotations,
    signatures,
    tool,
    inkStyle,
    selectedId,
    onSelect,
    onStroke,
    onErase,
    onSignatureChange,
    onSignatureDelete,
    onVisiblePageChange,
  },
  ref,
) {
  const pages = source.pages;
  const pixelRatio = PixelRatio.get();

  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const layout = useMemo(() => layoutPages(pages, viewport, PAGE_GAP), [pages, viewport]);
  const [pageWindow, setPageWindow] = useState<PageWindow>({ first: 0, last: -1, current: 0 });
  const [detail, setDetail] = useState<Detail>({ zoom: 1, first: 0, last: -1 });

  // A canvas point `c` is shown at `translation + scale * c` in the viewport.
  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const geometry = useSharedValue<Geometry>(NO_GEOMETRY);
  /** One finger pans (hand tool) rather than draws. */
  const oneFingerPans = useSharedValue(tool === 'hand');
  /** The two-finger gesture is in control. */
  const twoActive = useSharedValue(false);
  /** Where the fingers were at the previous touch event. */
  const anchor = useSharedValue<TouchSummary>(NO_TOUCHES);
  const flingId = useSharedValue(0);
  const flingAxes = useSharedValue(0);
  const indicatorOpacity = useSharedValue(0);

  const drawing = useRef<DrawingLayerHandle>(null);
  /** Ends the signature drag in progress, when there is one. */
  const activeDrag = useRef<(() => void) | null>(null);
  const navigating = useRef(false);
  const currentPage = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ layout, viewport, pages, onVisiblePageChange });
  latest.current = { layout, viewport, pages, onVisiblePageChange };

  useEffect(() => {
    oneFingerPans.value = tool === 'hand';
  }, [tool, oneFingerPans]);

  useEffect(() => {
    geometry.value = {
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      contentWidth: layout.contentWidth,
      contentHeight: layout.contentHeight,
      pageWidth: layout.pageWidth,
      tops: layout.tops,
      heights: layout.heights,
    };
  }, [layout, viewport, geometry]);

  const readView = useCallback((): ViewTransform => ({ scale: scale.value, x: tx.value, y: ty.value }), [scale, tx, ty]);

  // Once the view has come to rest, note the zoom and which pages are on
  // screen. Those pages are then re-rendered at that zoom; nothing moves.
  const settle = useCallback(() => {
    const { layout: l, viewport: v } = latest.current;
    if (v.width <= 0 || v.height <= 0) return;
    const view = readView();
    const visible = visiblePages(l, view, v.height);
    setDetail((d) =>
      d.zoom === view.scale && d.first === visible.first && d.last === visible.last
        ? d
        : { zoom: view.scale, first: visible.first, last: visible.last },
    );
  }, [readView]);

  const cancelSettle = useCallback(() => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = null;
  }, []);

  const requestSettle = useCallback(() => {
    cancelSettle();
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      settle();
    }, SETTLE_DELAY_MS);
  }, [cancelSettle, settle]);

  useEffect(() => cancelSettle, [cancelSettle]);

  // The first layout, a rotation or a toolbar changing height.
  useEffect(() => {
    requestSettle();
  }, [layout, viewport, requestSettle]);

  // Two fingers are down: whatever one finger was doing until now is over.
  const navigationStarted = useCallback(() => {
    navigating.current = true;
    cancelSettle();
    drawing.current?.interrupt();
    activeDrag.current?.();
  }, [cancelSettle]);

  const navigationEnded = useCallback(() => {
    navigating.current = false;
    requestSettle();
  }, [requestSettle]);

  const isNavigating = useCallback(() => navigating.current, []);

  const windowChanged = useCallback((first: number, last: number, current: number) => {
    setPageWindow((w) => (w.first === first && w.last === last && w.current === current ? w : { first, last, current }));
    if (current !== currentPage.current) {
      currentPage.current = current;
      latest.current.onVisiblePageChange(current);
    }
  }, []);

  // Keep the same part of the document in view when the layout changes.
  useAnimatedReaction(
    () => geometry.value,
    (g, previous) => {
      if (!previous || previous === g) return;
      flingId.value += 1;
      flingAxes.value = 0;
      cancelAnimation(tx);
      cancelAnimation(ty);
      const ratio = previous.pageWidth > 0 && g.pageWidth > 0 ? g.pageWidth / previous.pageWidth : 1;
      tx.value = clampTranslation(tx.value * ratio, g.viewportWidth, g.contentWidth, scale.value);
      ty.value = clampTranslation(ty.value * ratio, g.viewportHeight, g.contentHeight, scale.value);
    },
  );

  // Which pages need to exist as views, and which one the user is looking at.
  useAnimatedReaction(
    () => {
      const g = geometry.value;
      return viewWindow(g.tops, g.heights, ty.value, scale.value, g.viewportHeight, WINDOW_MARGIN);
    },
    (next, previous) => {
      if (
        previous &&
        next.first === previous.first &&
        next.last === previous.last &&
        next.current === previous.current
      ) {
        return;
      }
      scheduleOnRN(windowChanged, next.first, next.last, next.current);
    },
  );

  // Show the scroll indicator while the document moves, then fade it out.
  useAnimatedReaction(
    () => ty.value,
    (y, previous) => {
      if (previous === null || y === previous) return;
      indicatorOpacity.value = 1;
      indicatorOpacity.value = withDelay(
        700,
        withTiming(0, { duration: 250, reduceMotion: ReduceMotion.Never }),
        ReduceMotion.Never,
      );
    },
  );

  const navigation = useMemo(() => {
    const stopMomentum = () => {
      'worklet';
      flingId.value += 1;
      flingAxes.value = 0;
      cancelAnimation(tx);
      cancelAnimation(ty);
    };

    const fling = (velocityX: number, velocityY: number) => {
      'worklet';
      const g = geometry.value;
      const id = flingId.value + 1;
      flingId.value = id;
      flingAxes.value = 0;
      const finished = () => {
        'worklet';
        // A newer touch or fling has taken over.
        if (flingId.value !== id) return;
        flingAxes.value -= 1;
        if (flingAxes.value <= 0) scheduleOnRN(requestSettle);
      };
      const minX = minTranslation(g.viewportWidth, g.contentWidth, scale.value);
      const minY = minTranslation(g.viewportHeight, g.contentHeight, scale.value);
      // Momentum scrolling is not decoration, so it ignores "reduce motion",
      // like the system's own scroll views.
      if (minX < 0 && Math.abs(velocityX) > MIN_FLING_VELOCITY) {
        flingAxes.value += 1;
        tx.value = withDecay({ velocity: velocityX, clamp: [minX, 0], reduceMotion: ReduceMotion.Never }, finished);
      }
      if (minY < 0 && Math.abs(velocityY) > MIN_FLING_VELOCITY) {
        flingAxes.value += 1;
        ty.value = withDecay({ velocity: velocityY, clamp: [minY, 0], reduceMotion: ReduceMotion.Never }, finished);
      }
    };

    // One finger: pan, with momentum. Only acts with the hand tool; with an
    // ink tool the drawing layer uses the finger instead.
    const panOne = Gesture.Pan()
      .withTestId('canvas-pan')
      .maxPointers(1)
      .minDistance(PAN_SLOP)
      .onChange((event) => {
        if (!oneFingerPans.value || twoActive.value) return;
        const g = geometry.value;
        tx.value = clampTranslation(tx.value + event.changeX, g.viewportWidth, g.contentWidth, scale.value);
        ty.value = clampTranslation(ty.value + event.changeY, g.viewportHeight, g.contentHeight, scale.value);
      })
      .onEnd((event, success) => {
        if (!success || !oneFingerPans.value || twoActive.value) return;
        fling(event.velocityX, event.velocityY);
      })
      .onFinalize(() => {
        if (flingAxes.value === 0) scheduleOnRN(requestSettle);
      });

    // Two fingers: pan and zoom together, in every tool.
    //
    // This is driven by the raw touch positions rather than by a pinch
    // recogniser. Each touch event moves the canvas so that the point that was
    // under the middle of the fingers is under it again, scaled by how much the
    // fingers spread since the previous event. There is no threshold to cross
    // first and no accumulated state to reconcile afterwards, and a finger
    // being added or lifted only moves the reference point.
    const panTwo = Gesture.Pan()
      .withTestId('canvas-zoom')
      .minPointers(2)
      .minDistance(0)
      .onTouchesDown((event) => {
        stopMomentum();
        anchor.value = summarizeTouches(event.allTouches);
      })
      .onTouchesMove((event) => {
        const before = anchor.value;
        const now = summarizeTouches(event.allTouches);
        anchor.value = now;
        if (!twoActive.value) return;
        const next = followTouches(
          { scale: scale.value, x: tx.value, y: ty.value },
          before,
          now,
          geometry.value,
          ZOOM_LIMITS,
        );
        scale.value = next.scale;
        tx.value = next.x;
        ty.value = next.y;
      })
      .onTouchesUp((event) => {
        // The lifted finger is still listed; continue from the ones that remain.
        anchor.value = summarizeTouches(event.allTouches, event.changedTouches);
      })
      .onTouchesCancelled(() => {
        anchor.value = NO_TOUCHES;
      })
      .onStart(() => {
        twoActive.value = true;
        scheduleOnRN(navigationStarted);
      })
      .onFinalize(() => {
        twoActive.value = false;
        scheduleOnRN(navigationEnded);
      });

    const handlers: NavigationGestures = { oneFinger: panOne, twoFinger: panTwo };
    return { gesture: Gesture.Simultaneous(panOne, panTwo), handlers };
  }, [
    scale,
    tx,
    ty,
    geometry,
    oneFingerPans,
    twoActive,
    anchor,
    flingId,
    flingAxes,
    requestSettle,
    navigationStarted,
    navigationEnded,
  ]);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  const indicatorStyle = useAnimatedStyle(() => {
    const g = geometry.value;
    const total = g.contentHeight * scale.value;
    const track = g.viewportHeight - 2 * INDICATOR_INSET;
    if (track <= INDICATOR_MIN_LENGTH || total <= g.viewportHeight + 1) {
      return { opacity: 0, height: 0, transform: [{ translateY: 0 }] };
    }
    const length = Math.max(INDICATOR_MIN_LENGTH, (track * g.viewportHeight) / total);
    const progress = clamp(-ty.value / (total - g.viewportHeight), 0, 1);
    return {
      opacity: indicatorOpacity.value,
      height: length,
      transform: [{ translateY: INDICATOR_INSET + progress * (track - length) }],
    };
  });

  useImperativeHandle(
    ref,
    () => ({
      currentPage: () => currentPage.current,
      scrollToPage: (pageIndex: number) => {
        const { layout: l, viewport: v } = latest.current;
        if (pageIndex < 0 || pageIndex >= l.tops.length) return;
        const zoom = scale.value;
        const target = clampTranslation(-(l.tops[pageIndex] - PAGE_GAP) * zoom, v.height, l.contentHeight, zoom);
        cancelAnimation(tx);
        ty.value = withTiming(target, { duration: 250 }, (finished) => {
          if (finished) scheduleOnRN(requestSettle);
        });
      },
      placement: () => {
        const { layout: l, viewport: v, pages: all } = latest.current;
        const view = readView();
        const left = -view.x / view.scale;
        const top = -view.y / view.scale;
        const right = left + v.width / view.scale;
        const bottom = top + v.height / view.scale;

        // The page under the middle of the screen, or the next one when the
        // middle falls in the gap below a page that has scrolled out of view.
        let pageIndex = Math.max(0, pageIndexAt(l.tops, (top + bottom) / 2));
        if (pageIndex + 1 < all.length && l.tops[pageIndex] + l.heights[pageIndex] <= top) pageIndex += 1;

        const page = all[pageIndex];
        const pageScale = l.pageWidth / page.width;
        const visibleLeft = Math.max(left, l.pageLeft);
        const visibleRight = Math.min(right, l.pageLeft + l.pageWidth);
        const visibleTop = Math.max(top, l.tops[pageIndex]);
        const visibleBottom = Math.min(bottom, l.tops[pageIndex] + l.heights[pageIndex]);
        const center =
          visibleRight > visibleLeft && visibleBottom > visibleTop
            ? {
                x: ((visibleLeft + visibleRight) / 2 - l.pageLeft) / pageScale,
                y: ((visibleTop + visibleBottom) / 2 - l.tops[pageIndex]) / pageScale,
              }
            : { x: page.width / 2, y: page.height / 2 };
        return { pageIndex, center, zoom: view.scale };
      },
    }),
    [scale, tx, ty, readView, requestSettle],
  );

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setViewport((v) => (v.width === width && v.height === height ? v : { width, height }));
  }, []);

  // Per-page annotation lists that keep their identity while a page's own
  // annotations are unchanged, so only the page being edited re-renders.
  const previousGroups = useRef<Map<number, PageAnnotations>>(new Map());
  const groups = useMemo(() => {
    const next = groupAnnotationsByPage(annotations, previousGroups.current);
    previousGroups.current = next;
    return next;
  }, [annotations]);

  const ready = viewport.width > 0 && viewport.height > 0 && layout.pageWidth > 0;
  const mounted: PageRange = ready
    ? { first: Math.max(0, pageWindow.first), last: Math.min(pages.length - 1, pageWindow.last) }
    : { first: 0, last: -1 };

  const pageViews: React.ReactNode[] = [];
  const stickerLayers: React.ReactNode[] = [];
  for (let index = mounted.first; index <= mounted.last; index++) {
    const page = pages[index];
    const group = groups.get(index);
    const visible = index >= detail.first && index <= detail.last;
    const baseWidth = renderWidthFor(page, layout.pageWidth * pixelRatio);

    pageViews.push(
      <PdfPageView
        key={index}
        pageIndex={index}
        page={page}
        left={layout.pageLeft}
        top={layout.tops[index]}
        width={layout.pageWidth}
        height={layout.heights[index]}
        source={source}
        baseWidth={baseWidth}
        targetWidth={visible ? renderWidthFor(page, layout.pageWidth * detail.zoom * pixelRatio) : baseWidth}
        priority={-Math.abs(index - pageWindow.current)}
        ink={group?.ink ?? NO_INK}
        inkDetail={visible ? detail.zoom : 1}
      />,
    );

    if (group && group.signatures.length > 0) {
      const pageScale = layout.pageWidth / page.width;
      stickerLayers.push(
        <View
          key={index}
          collapsable={false}
          // Signatures are only handled with the hand tool; pens and the
          // eraser work straight through them.
          pointerEvents={tool === 'hand' ? 'box-none' : 'none'}
          style={[
            styles.layer,
            { left: layout.pageLeft, top: layout.tops[index], width: layout.pageWidth, height: layout.heights[index] },
          ]}
        >
          {group.signatures.map((annotation) => {
            const signature = signatures[annotation.signatureId];
            if (!signature) return null;
            return (
              <SignatureSticker
                key={annotation.id}
                annotation={annotation}
                signature={signature}
                scale={pageScale}
                pageWidth={page.width}
                pageHeight={page.height}
                selected={selectedId === annotation.id}
                zoom={scale}
                detail={visible ? detail.zoom : 1}
                navigation={navigation.handlers}
                activeDrag={activeDrag}
                isLocked={isNavigating}
                onSelect={onSelect}
                onChange={onSignatureChange}
                onDelete={onSignatureDelete}
              />
            );
          })}
        </View>,
      );
    }
  }

  return (
    <GestureDetector gesture={navigation.gesture}>
      <View style={styles.viewport} onLayout={onLayout} collapsable={false}>
        {ready && (
          <Animated.View style={[styles.content, contentStyle]}>
            {/* A real view of its own, so that the pages' elevation cannot lift them above the signatures. */}
            <View
              collapsable={false}
              pointerEvents="none"
              style={[styles.layer, { width: layout.contentWidth, height: layout.contentHeight }]}
            >
              {pageViews}
            </View>
            <DrawingLayer
              ref={drawing}
              tool={tool}
              inkStyle={inkStyle}
              pages={pages}
              layout={layout}
              viewport={viewport}
              getView={readView}
              isNavigating={isNavigating}
              navigation={navigation.handlers}
              onSelect={onSelect}
              onStroke={onStroke}
              onErase={onErase}
            />
            {stickerLayers}
          </Animated.View>
        )}
        <Animated.View pointerEvents="none" style={[styles.indicator, indicatorStyle]} />
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  viewport: {
    flex: 1,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  // Zero-sized, so the transform's origin is the canvas origin. The layers
  // inside overflow it.
  content: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  },
  layer: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  indicator: {
    position: 'absolute',
    top: 0,
    right: 2,
    width: INDICATOR_WIDTH,
    borderRadius: INDICATOR_WIDTH / 2,
    backgroundColor: 'rgba(17, 24, 39, 0.45)',
  },
});
