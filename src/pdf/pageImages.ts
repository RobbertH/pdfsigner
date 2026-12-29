import type { PageInfo } from '@/types';

/**
 * Types and limits for page bitmaps. This module has no native imports, so the
 * viewer components (and tests) can use it without loading the renderer.
 */

/** A rendered page bitmap on disk. */
export type PageImage = { uri: string; width: number; height: number };

export type PageImageRequest = {
  promise: Promise<PageImage>;
  /** Gives up on the result. A render that has not started yet is dropped. */
  cancel: () => void;
};

/** What the viewer needs from an open document: page sizes and bitmaps on demand. */
export interface PageImageSource {
  readonly pages: readonly PageInfo[];
  /** Higher `priority` renders first; among equals the newest request wins. */
  requestPageImage(pageIndex: number, pixelWidth: number, priority?: number): PageImageRequest;
}

export const MIN_RENDER_WIDTH = 64;
/** Longest side of a page bitmap: what every GPU the app runs on accepts as one texture. */
export const MAX_RENDER_WIDTH = 4096;
export const MAX_RENDER_HEIGHT = 4096;

/**
 * Upper bound for one page bitmap (48 MB decoded). The sides alone are not
 * enough of a limit: a square page at full size would exceed what a phone can
 * spare for a single image.
 */
export const MAX_RENDER_PIXELS = 12_000_000;

/** Widths are rounded up to a multiple of this, so small zoom changes reuse a render. */
const RENDER_WIDTH_STEP = 256;

/** Widest bitmap allowed for a page of this shape. */
export function maxRenderWidth(page: PageInfo): number {
  const heightPerWidth = page.width > 0 && page.height > 0 ? page.height / page.width : 1;
  const byArea = Math.floor(Math.sqrt(MAX_RENDER_PIXELS / heightPerWidth));
  const byHeight = Math.floor(MAX_RENDER_HEIGHT / heightPerWidth);
  return Math.max(MIN_RENDER_WIDTH, Math.min(MAX_RENDER_WIDTH, byArea, byHeight));
}

/** Bitmap width to render a page at so it is sharp when shown `displayPixels` wide. */
export function renderWidthFor(page: PageInfo, displayPixels: number): number {
  const stepped = Math.ceil(displayPixels / RENDER_WIDTH_STEP) * RENDER_WIDTH_STEP;
  return Math.max(MIN_RENDER_WIDTH, Math.min(stepped, maxRenderWidth(page)));
}
