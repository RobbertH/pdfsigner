import type { PageInfo, Point } from '@/types';

/**
 * Maths for the zoomable document canvas.
 *
 * The document is laid out once in "content" coordinates (dp at zoom 1) and
 * shown through a transform: content point `c` appears at `t + s * c` inside
 * the viewport. Zooming and panning only ever change `s` and `t`, so there is
 * nothing to reconcile when a gesture ends.
 *
 * Everything the gestures call is a worklet (it runs on the UI thread); the
 * same functions are ordinary functions on the JS thread and in tests.
 */

export type ViewTransform = { scale: number; x: number; y: number };

export type Size = { width: number; height: number };

export type DocumentLayout = {
  /** Left edge and width shared by every page, in content units. */
  pageLeft: number;
  pageWidth: number;
  /** Top edge and height of each page, in content units. */
  tops: number[];
  heights: number[];
  contentWidth: number;
  contentHeight: number;
};

export type PageRange = { first: number; last: number };

export type TouchPoint = { id: number; x: number; y: number };

/** Number of touches, their centroid and their mean distance from it. */
export type TouchSummary = { count: number; x: number; y: number; span: number };

/** Sizes of the viewport and of the canvas shown through it. */
export type CanvasBounds = {
  viewportWidth: number;
  viewportHeight: number;
  contentWidth: number;
  contentHeight: number;
};

export type ZoomLimits = {
  min: number;
  max: number;
  /** Fingers closer than this to their centroid pan but do not zoom: the ratio of tiny spans is noise. */
  minSpan: number;
};

export function clamp(value: number, min: number, max: number): number {
  'worklet';
  return Math.min(Math.max(value, min), max);
}

/**
 * Stacks the pages vertically, each fitted to the viewport width.
 *
 * The canvas is never smaller than the viewport, so a short document has blank
 * canvas below it. That keeps zooming exact: the canvas always covers the
 * viewport, so zooming in about any point never runs into an edge.
 */
export function layoutPages(pages: readonly PageInfo[], viewport: Size, gap: number): DocumentLayout {
  const pageWidth = Math.max(0, viewport.width - 2 * gap);
  const tops: number[] = [];
  const heights: number[] = [];
  let y = gap;
  for (const page of pages) {
    const height = page.width > 0 ? (pageWidth * page.height) / page.width : 0;
    tops.push(y);
    heights.push(height);
    y += height + gap;
  }
  return {
    pageLeft: gap,
    pageWidth,
    tops,
    heights,
    contentWidth: viewport.width,
    contentHeight: Math.max(y, viewport.height),
  };
}

/** Lowest translation allowed on one axis: the far content edge meets the far viewport edge. */
export function minTranslation(viewport: number, content: number, scale: number): number {
  'worklet';
  return Math.min(0, viewport - content * scale);
}

/** Keeps the viewport inside the canvas on one axis. */
export function clampTranslation(translation: number, viewport: number, content: number, scale: number): number {
  'worklet';
  return clamp(translation, minTranslation(viewport, content, scale), 0);
}

/**
 * Translation on one axis after the scale is multiplied by `ratio`, such that
 * the content that was under `from` ends up under `to`.
 */
export function translationAfterZoom(translation: number, from: number, to: number, ratio: number): number {
  'worklet';
  return to - (from - translation) * ratio;
}

/**
 * Centroid and spread of the touches on screen. Touches listed in `lifted`
 * are left out: gesture-handler still reports a finger in the event that says
 * it went up.
 */
export function summarizeTouches(touches: readonly TouchPoint[], lifted?: readonly TouchPoint[]): TouchSummary {
  'worklet';
  let count = 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < touches.length; i++) {
    let gone = false;
    if (lifted) {
      for (let j = 0; j < lifted.length; j++) {
        if (lifted[j].id === touches[i].id) gone = true;
      }
    }
    if (gone) continue;
    count += 1;
    sumX += touches[i].x;
    sumY += touches[i].y;
  }
  if (count === 0) return { count: 0, x: 0, y: 0, span: 0 };
  const x = sumX / count;
  const y = sumY / count;
  let distance = 0;
  for (let i = 0; i < touches.length; i++) {
    let gone = false;
    if (lifted) {
      for (let j = 0; j < lifted.length; j++) {
        if (lifted[j].id === touches[i].id) gone = true;
      }
    }
    if (gone) continue;
    distance += Math.hypot(touches[i].x - x, touches[i].y - y);
  }
  return { count, x, y, span: distance / count };
}

/**
 * The transform after the fingers moved from `before` to `now`.
 *
 * The canvas point that was under the middle of the fingers stays under it,
 * and the scale follows how much the fingers spread. Both are kept within
 * bounds, so the result is always a state the view can rest in: nothing is
 * left to correct when the fingers lift.
 *
 * When a finger was added or lifted between the two samples the positions are
 * not comparable; the caller then just takes `now` as the new reference.
 */
export function followTouches(
  view: ViewTransform,
  before: TouchSummary,
  now: TouchSummary,
  bounds: CanvasBounds,
  limits: ZoomLimits,
): ViewTransform {
  'worklet';
  if (now.count === 0 || now.count !== before.count) return view;
  let scale = view.scale;
  if (now.count > 1 && before.span > limits.minSpan && now.span > limits.minSpan) {
    scale = clamp((view.scale * now.span) / before.span, limits.min, limits.max);
  }
  const ratio = scale / view.scale;
  return {
    scale,
    x: clampTranslation(
      translationAfterZoom(view.x, before.x, now.x, ratio),
      bounds.viewportWidth,
      bounds.contentWidth,
      scale,
    ),
    y: clampTranslation(
      translationAfterZoom(view.y, before.y, now.y, ratio),
      bounds.viewportHeight,
      bounds.contentHeight,
      scale,
    ),
  };
}

/**
 * Index of the page whose band contains content `y`. A band is a page plus
 * the gap below it; positions above the first page belong to the first page.
 * Returns -1 for an empty document.
 */
export function pageIndexAt(tops: readonly number[], y: number): number {
  'worklet';
  let low = 0;
  let high = tops.length - 1;
  if (high < 0) return -1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (tops[middle] <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * Pages that intersect the content band from `top` to `bottom`. `first` is
 * greater than `last` when the band only covers gaps or blank canvas.
 */
export function pagesInBand(
  tops: readonly number[],
  heights: readonly number[],
  top: number,
  bottom: number,
): PageRange {
  'worklet';
  const count = tops.length;
  if (count === 0) return { first: 0, last: -1 };
  let first = pageIndexAt(tops, top);
  if (top >= tops[first] + heights[first]) first += 1;
  let last = pageIndexAt(tops, bottom);
  if (bottom <= tops[last]) last -= 1;
  return { first, last };
}

export type ViewWindow = {
  /** Pages to keep mounted: what is visible plus a margin. */
  first: number;
  last: number;
  /** The page under the vertical middle of the viewport. */
  current: number;
};

/**
 * Which pages should exist as views for the given vertical position.
 * `margin` is how many viewport heights of content to keep ready on each side.
 */
export function viewWindow(
  tops: readonly number[],
  heights: readonly number[],
  translationY: number,
  scale: number,
  viewportHeight: number,
  margin: number,
): ViewWindow {
  'worklet';
  const count = tops.length;
  if (count === 0 || scale <= 0) return { first: 0, last: -1, current: 0 };
  const top = -translationY / scale;
  const height = viewportHeight / scale;
  const band = pagesInBand(tops, heights, top - margin * height, top + height + margin * height);
  // One extra page on each side, so the next page is never missing when the
  // margin is small in content terms (zoomed in).
  const first = clamp(band.first - 1, 0, count - 1);
  const last = clamp(band.last + 1, first, count - 1);
  return { first, last, current: pageIndexAt(tops, top + height / 2) };
}

/** Pages actually on screen, or `first > last` when none is. */
export function visiblePages(layout: DocumentLayout, view: ViewTransform, viewportHeight: number): PageRange {
  if (view.scale <= 0) return { first: 0, last: -1 };
  const top = -view.y / view.scale;
  return pagesInBand(layout.tops, layout.heights, top, top + viewportHeight / view.scale);
}

/** Index of the page that contains the content point, or -1 when it is on a gap. */
export function pageAtPoint(layout: DocumentLayout, x: number, y: number): number {
  const index = pageIndexAt(layout.tops, y);
  if (index < 0) return -1;
  if (y < layout.tops[index] || y > layout.tops[index] + layout.heights[index]) return -1;
  if (x < layout.pageLeft || x > layout.pageLeft + layout.pageWidth) return -1;
  return index;
}

/** Content point shown at a viewport position. */
export function toContent(view: ViewTransform, x: number, y: number): Point {
  return { x: (x - view.x) / view.scale, y: (y - view.y) / view.scale };
}

/**
 * Style for a view that is laid out `factor` times larger than the box it
 * should occupy and scaled back down. Bitmap-backed views (SVG) rasterise at
 * their layout size, so this is how they stay sharp under a zoomed ancestor.
 * The caller positions the view at the top-left corner of the box.
 */
export function oversized(width: number, height: number, factor: number) {
  return {
    width: width * factor,
    height: height * factor,
    transform: [
      { translateX: (-width * (factor - 1)) / 2 },
      { translateY: (-height * (factor - 1)) / 2 },
      { scale: 1 / factor },
    ],
  };
}

/**
 * How much larger than its box an overlay may be rasterised to look sharp at
 * `wanted` zoom without its bitmap exceeding `maxPixels`. May be below 1 for
 * boxes that are too large even at their natural size.
 */
export function overlayFactor(
  wanted: number,
  width: number,
  height: number,
  pixelRatio: number,
  maxPixels: number,
): number {
  const pixels = width * height * pixelRatio * pixelRatio;
  if (!(pixels > 0)) return 1;
  const limit = Math.sqrt(maxPixels / pixels);
  return Math.max(0.1, Math.min(Math.max(wanted, 1), limit));
}

/**
 * Points from `from` (exclusive) to `to` (inclusive), no further apart than
 * `step`. Touch samples of a fast swipe are far apart; the eraser tests these
 * instead so it cannot jump over a stroke.
 */
export function pointsAlong(from: Point, to: Point, step: number, maxPoints = 32): Point[] {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const count = step > 0 ? Math.min(maxPoints, Math.max(1, Math.ceil(distance / step))) : 1;
  const points: Point[] = [];
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    points.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
  }
  return points;
}

/**
 * Whether a one-finger stroke or drag that a second finger cut short was meant.
 *
 * The first finger of a pinch always lands a moment before the second. What it
 * did in that moment must not leave a mark or nudge anything, so only movement
 * that lasted a while and covered some distance on screen (dp) is kept.
 */
export function isDeliberate(durationMs: number, travel: number): boolean {
  return durationMs >= 150 && travel >= 16;
}
