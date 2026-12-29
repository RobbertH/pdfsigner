import type { Annotation, InkAnnotation, SignatureAnnotation } from '@/types';
import { groupAnnotationsByPage, inkBounds } from '@/geometry/ink';

const ink = (id: string, page: number, points: { x: number; y: number }[], width = 2): InkAnnotation => ({
  id,
  type: 'ink',
  page,
  tool: 'pen',
  color: '#000',
  opacity: 1,
  width,
  points,
});

const signature = (id: string, page: number, x = 10): SignatureAnnotation => ({
  id,
  type: 'signature',
  page,
  signatureId: 's',
  rect: { x, y: 10, width: 100, height: 40 },
});

describe('groupAnnotationsByPage', () => {
  it('splits annotations by page and kind, keeping their order', () => {
    const a = ink('a', 0, [{ x: 1, y: 1 }]);
    const b = signature('b', 0);
    const c = ink('c', 2, [{ x: 1, y: 1 }]);
    const d = ink('d', 0, [{ x: 2, y: 2 }]);
    const groups = groupAnnotationsByPage([a, b, c, d]);
    expect(groups.get(0)).toEqual({ ink: [a, d], signatures: [b] });
    expect(groups.get(2)).toEqual({ ink: [c], signatures: [] });
    expect(groups.has(1)).toBe(false);
  });

  it('reuses the lists of pages that did not change', () => {
    const a = ink('a', 0, [{ x: 1, y: 1 }]);
    const b = signature('b', 0);
    const c = signature('c', 1);
    const before = groupAnnotationsByPage([a, b, c]);

    // The signature on page 1 moved: page 0 keeps both of its lists, and so
    // does the ink of page 1.
    const moved: Annotation[] = [a, b, signature('c', 1, 50)];
    const after = groupAnnotationsByPage(moved, before);
    expect(after.get(0)!.ink).toBe(before.get(0)!.ink);
    expect(after.get(0)!.signatures).toBe(before.get(0)!.signatures);
    expect(after.get(1)!.ink).toBe(before.get(1)!.ink);
    expect(after.get(1)!.signatures).not.toBe(before.get(1)!.signatures);
    expect(after.get(1)!.signatures[0].rect.x).toBe(50);
  });

  it('notices additions and removals', () => {
    const a = ink('a', 0, [{ x: 1, y: 1 }]);
    const b = ink('b', 0, [{ x: 2, y: 2 }]);
    const before = groupAnnotationsByPage([a]);
    const added = groupAnnotationsByPage([a, b], before);
    expect(added.get(0)!.ink).toEqual([a, b]);
    const removed = groupAnnotationsByPage([b], added);
    expect(removed.get(0)!.ink).toEqual([b]);
    expect(groupAnnotationsByPage([], removed).size).toBe(0);
  });
});

describe('inkBounds', () => {
  it('covers the strokes including their width', () => {
    const bounds = inkBounds(
      [
        ink(
          'a',
          0,
          [
            { x: 100, y: 200 },
            { x: 150, y: 260 },
          ],
          4,
        ),
        ink('b', 0, [{ x: 300, y: 220 }], 10),
      ],
      595,
      842,
    );
    // Half the widest relevant stroke plus one point of margin on each side.
    expect(bounds).toEqual({ x: 97, y: 197, width: 209, height: 66 });
  });

  it('is clamped to the page', () => {
    const bounds = inkBounds(
      [
        ink('a', 0, [
          { x: -50, y: -20 },
          { x: 700, y: 900 },
        ]),
      ],
      595,
      842,
    );
    expect(bounds).toEqual({ x: 0, y: 0, width: 595, height: 842 });
  });

  it('is empty when there is nothing to draw on the page', () => {
    expect(inkBounds([], 595, 842)).toBeNull();
    expect(inkBounds([ink('a', 0, [])], 595, 842)).toBeNull();
    expect(inkBounds([ink('a', 0, [{ x: 2000, y: 2000 }])], 595, 842)).toBeNull();
  });
});
