import type { Point, Rect } from '@/types';

/** A drawable segment; both the SVG and the PDF builders consume these. */
export type PathSegment =
  | { kind: 'move'; to: Point }
  | { kind: 'line'; to: Point }
  | { kind: 'quad'; control: Point; to: Point };

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Converts a polyline into a smooth path using quadratic curves through the
 * midpoints of consecutive points (the classic "smooth freehand" technique).
 */
export function strokeToSegments(points: Point[]): PathSegment[] {
  if (points.length === 0) return [];
  const segments: PathSegment[] = [{ kind: 'move', to: points[0] }];
  if (points.length === 1) {
    // A dot: draw an almost-zero-length line so round caps produce a circle.
    segments.push({ kind: 'line', to: { x: points[0].x + 0.01, y: points[0].y } });
    return segments;
  }
  if (points.length === 2) {
    segments.push({ kind: 'line', to: points[1] });
    return segments;
  }
  for (let i = 1; i < points.length - 1; i++) {
    segments.push({ kind: 'quad', control: points[i], to: midpoint(points[i], points[i + 1]) });
  }
  segments.push({ kind: 'line', to: points[points.length - 1] });
  return segments;
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();

/** Builds an SVG path `d` attribute from a stroke. */
export function strokeToSvgPath(points: Point[], transform?: (p: Point) => Point): string {
  const t = transform ?? ((p: Point) => p);
  return strokeToSegments(points)
    .map((segment) => {
      switch (segment.kind) {
        case 'move': {
          const p = t(segment.to);
          return `M${fmt(p.x)} ${fmt(p.y)}`;
        }
        case 'line': {
          const p = t(segment.to);
          return `L${fmt(p.x)} ${fmt(p.y)}`;
        }
        case 'quad': {
          const c = t(segment.control);
          const p = t(segment.to);
          return `Q${fmt(c.x)} ${fmt(c.y)} ${fmt(p.x)} ${fmt(p.y)}`;
        }
      }
    })
    .join(' ');
}

/**
 * Drops points that are closer than `minDistance` to the previously kept point.
 * Touch events arrive very densely; thinning keeps the annotation data small
 * without visibly changing the stroke.
 */
export function thinPoints(points: Point[], minDistance = 1.5): Point[] {
  if (points.length <= 2) return points;
  const result: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const last = result[result.length - 1];
    if (Math.hypot(points[i].x - last.x, points[i].y - last.y) >= minDistance) {
      result.push(points[i]);
    }
  }
  result.push(points[points.length - 1]);
  return result;
}

export function boundingBox(points: Point[], padding = 0): Rect {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    x: minX - padding,
    y: minY - padding,
    width: maxX - minX + padding * 2,
    height: maxY - minY + padding * 2,
  };
}

/** Distance from `p` to the segment `a`-`b`. */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  let t = 0;
  if (lengthSquared > 0) {
    t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared;
    t = Math.max(0, Math.min(1, t));
  }
  const cx = a.x + t * dx;
  const cy = a.y + t * dy;
  return Math.hypot(p.x - cx, p.y - cy);
}

/** Distance from `p` to a polyline. */
export function distanceToPolyline(p: Point, points: Point[]): number {
  if (points.length === 0) return Infinity;
  if (points.length === 1) return Math.hypot(p.x - points[0].x, p.y - points[0].y);
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const d = distanceToSegment(p, points[i], points[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

export function rectContains(rect: Rect, p: Point): boolean {
  return p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;
}
