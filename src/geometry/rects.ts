import type { Rect } from '@/types';

/**
 * Placement rectangles of signatures, in page points.
 */

/** Shrinks `rect`, keeping its proportions, until it fits the page, then moves it inside. */
export function clampRect(rect: Rect, pageWidth: number, pageHeight: number): Rect {
  const fit = Math.min(1, pageWidth / Math.max(rect.width, 0.0001), pageHeight / Math.max(rect.height, 0.0001));
  const width = rect.width * fit;
  const height = rect.height * fit;
  return {
    x: Math.max(0, Math.min(pageWidth - width, rect.x)),
    y: Math.max(0, Math.min(pageHeight - height, rect.y)),
    width,
    height,
  };
}

/** `start` moved by a distance in page points, kept on the page. */
export function movedRect(start: Rect, dx: number, dy: number, pageWidth: number, pageHeight: number): Rect {
  return clampRect({ ...start, x: start.x + dx, y: start.y + dy }, pageWidth, pageHeight);
}

/**
 * `start` with its right edge dragged `dx` page points, as the resize handle
 * does: the top-left corner stays where it is, the height follows from
 * `aspect` (height / width), and the result stops at `minWidth` and at the
 * edges of the page.
 */
export function resizedRect(
  start: Rect,
  dx: number,
  aspect: number,
  minWidth: number,
  pageWidth: number,
  pageHeight: number,
): Rect {
  const room = Math.min(pageWidth - start.x, (pageHeight - start.y) / Math.max(aspect, 0.0001));
  const width = Math.max(minWidth, Math.min(start.width + dx, room));
  return clampRect({ x: start.x, y: start.y, width, height: width * aspect }, pageWidth, pageHeight);
}
