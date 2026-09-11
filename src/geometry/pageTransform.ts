import type { Point } from '@/types';

/**
 * Maps "page points" (display orientation, top-left origin, y down — see
 * src/types.ts) to PDF user space (unrotated crop box, bottom-left origin,
 * y up), which is what pdf-lib draws in.
 *
 * `/Rotate` in a PDF means "rotate this page clockwise by N degrees when
 * displaying". The renderer (CoreGraphics / PdfRenderer) already applies it,
 * so when writing back we have to undo it.
 */
export type PageGeometry = {
  /** Normalised rotation: 0, 90, 180 or 270. */
  rotation: number;
  /** Crop box in user space. */
  cropBox: { x: number; y: number; width: number; height: number };
};

export function normalizeRotation(angle: number): number {
  const r = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  return r;
}

/** Displayed size (rotation applied) for a page geometry. */
export function displaySize(geometry: PageGeometry): { width: number; height: number } {
  const { cropBox, rotation } = geometry;
  if (rotation === 90 || rotation === 270) {
    return { width: cropBox.height, height: cropBox.width };
  }
  return { width: cropBox.width, height: cropBox.height };
}

/** Returns a function converting display page points into PDF user-space points. */
export function makeToUserSpace(geometry: PageGeometry): (p: Point) => Point {
  const { cropBox } = geometry;
  const rotation = normalizeRotation(geometry.rotation);
  const { width: W, height: H } = displaySize({ ...geometry, rotation });

  switch (rotation) {
    case 90:
      // Display top-left is the user-space bottom-left corner.
      return (p) => ({ x: cropBox.x + p.y, y: cropBox.y + p.x });
    case 180:
      return (p) => ({ x: cropBox.x + (W - p.x), y: cropBox.y + p.y });
    case 270:
      return (p) => ({ x: cropBox.x + (H - p.y), y: cropBox.y + (W - p.x) });
    default:
      return (p) => ({ x: cropBox.x + p.x, y: cropBox.y + (H - p.y) });
  }
}
