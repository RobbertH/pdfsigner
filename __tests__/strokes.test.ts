import {
  strokeToSegments,
  strokeToSvgPath,
  thinPoints,
  boundingBox,
  distanceToPolyline,
  rectContains,
} from '@/geometry/strokes';

describe('strokeToSegments', () => {
  it('turns a single point into a dot', () => {
    const segments = strokeToSegments([{ x: 1, y: 1 }]);
    expect(segments[0]).toEqual({ kind: 'move', to: { x: 1, y: 1 } });
    expect(segments[1].kind).toBe('line');
  });

  it('uses quadratic curves through midpoints', () => {
    const segments = strokeToSegments([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
    expect(segments).toEqual([
      { kind: 'move', to: { x: 0, y: 0 } },
      { kind: 'quad', control: { x: 10, y: 0 }, to: { x: 10, y: 5 } },
      { kind: 'line', to: { x: 10, y: 10 } },
    ]);
  });
});

describe('strokeToSvgPath', () => {
  it('produces a valid path and applies a transform', () => {
    const d = strokeToSvgPath(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      (p) => ({ x: p.x * 2, y: p.y * 2 }),
    );
    expect(d).toBe('M0 0 Q20 0 20 10 L20 20');
  });
});

describe('thinPoints', () => {
  it('removes points that are too close but keeps the ends', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 1, y: 0 },
      { x: 5, y: 0 },
      { x: 5.2, y: 0 },
    ];
    expect(thinPoints(points, 1.5)).toEqual([
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 5.2, y: 0 },
    ]);
  });
});

describe('geometry helpers', () => {
  it('computes a padded bounding box', () => {
    expect(boundingBox([{ x: 1, y: 2 }, { x: 5, y: 8 }], 1)).toEqual({ x: 0, y: 1, width: 6, height: 8 });
  });

  it('computes the distance to a polyline', () => {
    const line = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(distanceToPolyline({ x: 5, y: 3 }, line)).toBe(3);
    expect(distanceToPolyline({ x: 15, y: 0 }, line)).toBe(5);
  });

  it('tests rect containment', () => {
    expect(rectContains({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5 })).toBe(true);
    expect(rectContains({ x: 0, y: 0, width: 10, height: 10 }, { x: 11, y: 5 })).toBe(false);
  });
});
