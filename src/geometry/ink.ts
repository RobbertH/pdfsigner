import type { Annotation, InkAnnotation, Rect, SignatureAnnotation } from '@/types';
import { boundingBox } from './strokes';

export type PageAnnotations = { ink: InkAnnotation[]; signatures: SignatureAnnotation[] };

const sameItems = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((item, i) => item === b[i]);

/**
 * Splits annotations per page. Arrays that did not change since `previous`
 * are reused, so a page only re-renders when one of its own annotations
 * changed (dragging a signature on page 3 must not redraw the ink on page 1).
 */
export function groupAnnotationsByPage(
  annotations: readonly Annotation[],
  previous?: ReadonlyMap<number, PageAnnotations>,
): Map<number, PageAnnotations> {
  const groups = new Map<number, PageAnnotations>();
  for (const annotation of annotations) {
    let group = groups.get(annotation.page);
    if (!group) {
      group = { ink: [], signatures: [] };
      groups.set(annotation.page, group);
    }
    if (annotation.type === 'ink') group.ink.push(annotation);
    else group.signatures.push(annotation);
  }
  if (previous) {
    for (const [page, group] of groups) {
      const before = previous.get(page);
      if (!before) continue;
      if (sameItems(before.ink, group.ink)) group.ink = before.ink;
      if (sameItems(before.signatures, group.signatures)) group.signatures = before.signatures;
    }
  }
  return groups;
}

/**
 * The part of the page (in page points) that the strokes can paint on, or
 * null when nothing would be visible. Drawing only this box keeps the ink
 * overlay's bitmap small, which is what lets it be rendered at zoom resolution.
 */
export function inkBounds(strokes: readonly InkAnnotation[], pageWidth: number, pageHeight: number): Rect | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    // Half the line width, plus a point for antialiasing.
    const box = boundingBox(stroke.points, stroke.width / 2 + 1);
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  left = Math.max(left, 0);
  top = Math.max(top, 0);
  right = Math.min(right, pageWidth);
  bottom = Math.min(bottom, pageHeight);
  if (!(right > left) || !(bottom > top)) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}
