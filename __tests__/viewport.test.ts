import {
  clampTranslation,
  followTouches,
  isDeliberate,
  layoutPages,
  minTranslation,
  overlayFactor,
  oversized,
  pageAtPoint,
  pageIndexAt,
  pagesInBand,
  pointsAlong,
  summarizeTouches,
  toContent,
  translationAfterZoom,
  viewWindow,
  visiblePages,
  type CanvasBounds,
  type TouchPoint,
  type ViewTransform,
  type ZoomLimits,
} from '@/geometry/viewport';

const A4 = { width: 595, height: 842 };
const viewport = { width: 400, height: 700 };
const GAP = 12;
const limits: ZoomLimits = { min: 1, max: 5, minSpan: 8 };

const boundsOf = (pageCount: number): CanvasBounds => {
  const layout = layoutPages(Array(pageCount).fill(A4), viewport, GAP);
  return {
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    contentWidth: layout.contentWidth,
    contentHeight: layout.contentHeight,
  };
};

/** Where a canvas point appears in the viewport. */
const onScreen = (view: ViewTransform, c: { x: number; y: number }) => ({
  x: view.x + view.scale * c.x,
  y: view.y + view.scale * c.y,
});

const expectAtRest = (view: ViewTransform, bounds: CanvasBounds) => {
  expect(view.scale).toBeGreaterThanOrEqual(limits.min);
  expect(view.scale).toBeLessThanOrEqual(limits.max);
  expect(view.x).toBe(clampTranslation(view.x, bounds.viewportWidth, bounds.contentWidth, view.scale));
  expect(view.y).toBe(clampTranslation(view.y, bounds.viewportHeight, bounds.contentHeight, view.scale));
};

describe('layoutPages', () => {
  it('fits every page to the viewport width and stacks them with gaps', () => {
    const layout = layoutPages([A4, { width: 842, height: 595 }], viewport, GAP);
    expect(layout.pageLeft).toBe(GAP);
    expect(layout.pageWidth).toBe(376);
    expect(layout.tops[0]).toBe(GAP);
    expect(layout.heights[0]).toBeCloseTo((376 * 842) / 595);
    expect(layout.tops[1]).toBeCloseTo(GAP + layout.heights[0] + GAP);
    expect(layout.heights[1]).toBeCloseTo((376 * 595) / 842);
    expect(layout.contentWidth).toBe(400);
    expect(layout.contentHeight).toBeCloseTo(layout.tops[1] + layout.heights[1] + GAP);
  });

  it('never makes the canvas smaller than the viewport', () => {
    const layout = layoutPages([{ width: 842, height: 595 }], viewport, GAP);
    expect(layout.contentHeight).toBe(viewport.height);
  });

  it('copes with an empty viewport and odd page sizes', () => {
    expect(layoutPages([A4], { width: 0, height: 0 }, GAP).pageWidth).toBe(0);
    expect(layoutPages([{ width: 0, height: 10 }], viewport, GAP).heights[0]).toBe(0);
  });
});

describe('translation limits', () => {
  it('cannot move when the canvas fits', () => {
    expect(minTranslation(400, 400, 1)).toBe(0);
    expect(clampTranslation(-30, 400, 400, 1)).toBe(0);
    expect(clampTranslation(30, 400, 400, 1)).toBe(0);
  });

  it('keeps the viewport inside a larger canvas', () => {
    expect(minTranslation(400, 400, 2)).toBe(-400);
    expect(clampTranslation(-500, 400, 400, 2)).toBe(-400);
    expect(clampTranslation(10, 400, 400, 2)).toBe(0);
    expect(clampTranslation(-123, 400, 400, 2)).toBe(-123);
  });
});

describe('translationAfterZoom', () => {
  it('keeps the canvas point under the focal point', () => {
    const view = { scale: 1.5, x: -40, y: -900 };
    const focal = { x: 130, y: 420 };
    const point = toContent(view, focal.x, focal.y);
    const ratio = 1.7;
    const next = {
      scale: view.scale * ratio,
      x: translationAfterZoom(view.x, focal.x, focal.x, ratio),
      y: translationAfterZoom(view.y, focal.y, focal.y, ratio),
    };
    expect(onScreen(next, point).x).toBeCloseTo(focal.x, 9);
    expect(onScreen(next, point).y).toBeCloseTo(focal.y, 9);
  });

  it('moves that point along with the focal point', () => {
    const view = { scale: 2, x: -100, y: -300 };
    const point = toContent(view, 200, 350);
    const next = {
      scale: view.scale * 0.8,
      x: translationAfterZoom(view.x, 200, 230, 0.8),
      y: translationAfterZoom(view.y, 350, 310, 0.8),
    };
    expect(onScreen(next, point).x).toBeCloseTo(230, 9);
    expect(onScreen(next, point).y).toBeCloseTo(310, 9);
  });
});

describe('summarizeTouches', () => {
  const touches: TouchPoint[] = [
    { id: 0, x: 100, y: 100 },
    { id: 1, x: 200, y: 100 },
    { id: 2, x: 150, y: 400 },
  ];

  it('returns the centroid and the mean distance from it', () => {
    const summary = summarizeTouches(touches.slice(0, 2));
    expect(summary).toEqual({ count: 2, x: 150, y: 100, span: 50 });
  });

  it('leaves out touches that were lifted', () => {
    const summary = summarizeTouches(touches, [touches[2]]);
    expect(summary).toEqual({ count: 2, x: 150, y: 100, span: 50 });
  });

  it('handles one touch and none', () => {
    expect(summarizeTouches([touches[0]])).toEqual({ count: 1, x: 100, y: 100, span: 0 });
    expect(summarizeTouches([])).toEqual({ count: 0, x: 0, y: 0, span: 0 });
    expect(summarizeTouches([touches[0]], [touches[0]])).toEqual({ count: 0, x: 0, y: 0, span: 0 });
  });
});

describe('followTouches', () => {
  const bounds = boundsOf(5);

  it('keeps the content under each finger while two fingers spread and move', () => {
    // Start somewhere in the middle of the document, slightly zoomed.
    let view: ViewTransform = { scale: 1.2, x: -30, y: -800 };
    const start: TouchPoint[] = [
      { id: 0, x: 160, y: 300 },
      { id: 1, x: 240, y: 380 },
    ];
    const grabbed = start.map((t) => toContent(view, t.x, t.y));
    const centre = { x: 200, y: 340 };

    let before = summarizeTouches(start);
    for (let step = 1; step <= 60; step++) {
      // The fingers spread to 2.5 times their distance while their middle drifts.
      const spread = 1 + (1.5 * step) / 60;
      const drift = { x: (20 * step) / 60, y: (-45 * step) / 60 };
      const touches = start.map((t) => ({
        id: t.id,
        x: centre.x + drift.x + (t.x - centre.x) * spread,
        y: centre.y + drift.y + (t.y - centre.y) * spread,
      }));
      const now = summarizeTouches(touches);
      view = followTouches(view, before, now, bounds, limits);
      before = now;

      // Every intermediate state is one the view could stay in.
      expectAtRest(view, bounds);
      touches.forEach((touch, i) => {
        expect(onScreen(view, grabbed[i]).x).toBeCloseTo(touch.x, 6);
        expect(onScreen(view, grabbed[i]).y).toBeCloseTo(touch.y, 6);
      });
    }
    expect(view.scale).toBeCloseTo(1.2 * 2.5, 9);
  });

  it('works when zooming from fully zoomed out, where the canvas only just fits', () => {
    // The case that needs the canvas to cover the viewport: one short page.
    const shortBounds = boundsOf(1);
    let view: ViewTransform = { scale: 1, x: 0, y: 0 };
    const centre = { x: 250, y: 500 };
    const grabbed = toContent(view, centre.x, centre.y);
    let before = summarizeTouches([
      { id: 0, x: centre.x - 30, y: centre.y },
      { id: 1, x: centre.x + 30, y: centre.y },
    ]);
    for (let half = 31; half <= 90; half++) {
      const now = summarizeTouches([
        { id: 0, x: centre.x - half, y: centre.y },
        { id: 1, x: centre.x + half, y: centre.y },
      ]);
      view = followTouches(view, before, now, shortBounds, limits);
      before = now;
      expect(onScreen(view, grabbed).x).toBeCloseTo(centre.x, 6);
      expect(onScreen(view, grabbed).y).toBeCloseTo(centre.y, 6);
    }
    expect(view.scale).toBeCloseTo(3, 9);
  });

  it('stops at the zoom limits and responds at once when the fingers reverse', () => {
    let view: ViewTransform = { scale: 4.5, x: -700, y: -3000 };
    const at = (half: number) =>
      summarizeTouches([
        { id: 0, x: 200 - half, y: 350 },
        { id: 1, x: 200 + half, y: 350 },
      ]);
    view = followTouches(view, at(50), at(100), bounds, limits);
    expect(view.scale).toBe(5);
    // Pinching back in from past the limit zooms out immediately.
    view = followTouches(view, at(100), at(90), bounds, limits);
    expect(view.scale).toBeCloseTo(4.5, 9);

    view = followTouches({ scale: 1.05, x: 0, y: -100 }, at(100), at(50), bounds, limits);
    expect(view.scale).toBe(1);
    expectAtRest(view, bounds);
  });

  it('pans with one finger and does not zoom', () => {
    const view: ViewTransform = { scale: 2, x: -100, y: -500 };
    const next = followTouches(
      view,
      summarizeTouches([{ id: 0, x: 100, y: 100 }]),
      summarizeTouches([{ id: 0, x: 130, y: 60 }]),
      bounds,
      limits,
    );
    expect(next).toEqual({ scale: 2, x: -70, y: -540 });
  });

  it('stays at the edge of the canvas', () => {
    const view: ViewTransform = { scale: 1, x: 0, y: 0 };
    const next = followTouches(
      view,
      summarizeTouches([{ id: 0, x: 100, y: 100 }]),
      summarizeTouches([{ id: 0, x: 160, y: 190 }]),
      bounds,
      limits,
    );
    expect(next).toEqual(view);
  });

  it('does not move when a finger was added or lifted between samples', () => {
    const view: ViewTransform = { scale: 2, x: -100, y: -500 };
    const two = summarizeTouches([
      { id: 0, x: 100, y: 100 },
      { id: 1, x: 300, y: 300 },
    ]);
    const one = summarizeTouches([{ id: 0, x: 100, y: 100 }]);
    expect(followTouches(view, two, one, bounds, limits)).toBe(view);
    expect(followTouches(view, one, two, bounds, limits)).toBe(view);
    expect(followTouches(view, two, summarizeTouches([]), bounds, limits)).toBe(view);
  });

  it('ignores the spread of fingers that are too close together to measure', () => {
    const view: ViewTransform = { scale: 2, x: -100, y: -500 };
    const at = (half: number) =>
      summarizeTouches([
        { id: 0, x: 200 - half, y: 350 },
        { id: 1, x: 200 + half, y: 350 },
      ]);
    expect(followTouches(view, at(2), at(6), bounds, limits).scale).toBe(2);
  });

  it('continues without a jump after a finger lifts', () => {
    // Two fingers zoom, one lifts, the other keeps dragging.
    let view: ViewTransform = { scale: 1, x: 0, y: -400 };
    const a = { id: 0, x: 120, y: 300 };
    const b = { id: 1, x: 280, y: 300 };
    let before = summarizeTouches([a, b]);
    let now = summarizeTouches([
      { ...a, x: 80 },
      { ...b, x: 320 },
    ]);
    view = followTouches(view, before, now, bounds, limits);
    const afterZoom = view;

    // The touch-up event still lists both fingers; only `a` remains.
    const remaining = { ...a, x: 80 };
    before = summarizeTouches([remaining, { ...b, x: 320 }], [{ ...b, x: 320 }]);
    expect(before).toEqual({ count: 1, x: 80, y: 300, span: 0 });
    // No movement yet: the view must not have changed.
    now = summarizeTouches([remaining]);
    view = followTouches(view, before, now, bounds, limits);
    expect(view).toEqual(afterZoom);

    now = summarizeTouches([{ ...remaining, y: 280 }]);
    view = followTouches(view, before, now, bounds, limits);
    expect(view).toEqual({ scale: afterZoom.scale, x: afterZoom.x, y: afterZoom.y - 20 });
  });
});

describe('finding pages', () => {
  const layout = layoutPages(Array(4).fill(A4), viewport, GAP);
  const { tops, heights } = layout;

  it('finds the page band a position falls in', () => {
    expect(pageIndexAt([], 10)).toBe(-1);
    expect(pageIndexAt(tops, -50)).toBe(0);
    expect(pageIndexAt(tops, 0)).toBe(0);
    expect(pageIndexAt(tops, tops[1] - 1)).toBe(0);
    expect(pageIndexAt(tops, tops[1])).toBe(1);
    expect(pageIndexAt(tops, tops[3] + 5)).toBe(3);
    expect(pageIndexAt(tops, 1e9)).toBe(3);
  });

  it('lists the pages that intersect a band', () => {
    expect(pagesInBand([], [], 0, 100)).toEqual({ first: 0, last: -1 });
    expect(pagesInBand(tops, heights, 0, 100)).toEqual({ first: 0, last: 0 });
    expect(pagesInBand(tops, heights, tops[1] + 10, tops[2] + 10)).toEqual({ first: 1, last: 2 });
    // Only the gap between two pages.
    const gapTop = tops[0] + heights[0];
    const empty = pagesInBand(tops, heights, gapTop + 1, gapTop + 5);
    expect(empty.first).toBeGreaterThan(empty.last);
    // Touching a page edge does not count.
    expect(pagesInBand(tops, heights, 0, tops[0]).last).toBeLessThan(0);
  });

  it('reports the pages on screen', () => {
    expect(visiblePages(layout, { scale: 1, x: 0, y: 0 }, viewport.height)).toEqual({ first: 0, last: 1 });
    const zoomedIntoThird = { scale: 3, x: -300, y: -(tops[2] + 100) * 3 };
    expect(visiblePages(layout, zoomedIntoThird, viewport.height)).toEqual({ first: 2, last: 2 });
  });

  it('keeps a margin of pages mounted around what is visible', () => {
    expect(viewWindow([], [], 0, 1, 700, 1)).toEqual({ first: 0, last: -1, current: 0 });
    expect(viewWindow(tops, heights, 0, 1, 700, 1)).toEqual({ first: 0, last: 3, current: 0 });
    // Zoomed in on the middle of page 3: the margin (one viewport of content,
    // which is less at a higher zoom) stays inside the page, and one
    // neighbour on each side is kept as well.
    const window = viewWindow(tops, heights, -(tops[2] + 250) * 4, 4, 700, 1);
    expect(window).toEqual({ first: 1, last: 3, current: 2 });
    // Near the top of that page the margin reaches into page 2.
    expect(viewWindow(tops, heights, -(tops[2] + 100) * 4, 4, 700, 1)).toEqual({ first: 0, last: 3, current: 2 });
    // Before the first layout there is nothing to show yet.
    expect(viewWindow(tops, heights, 0, 0, 700, 1).last).toBe(-1);
  });

  it('maps a canvas point to the page under it', () => {
    expect(pageAtPoint(layout, 100, tops[1] + 10)).toBe(1);
    expect(pageAtPoint(layout, 100, tops[1] - 2)).toBe(-1);
    expect(pageAtPoint(layout, 5, tops[1] + 10)).toBe(-1);
    expect(pageAtPoint(layout, 395, tops[1] + 10)).toBe(-1);
    expect(pageAtPoint(layout, 100, 1e9)).toBe(-1);
    expect(pageAtPoint(layoutPages([], viewport, GAP), 100, 100)).toBe(-1);
  });
});

describe('overlays', () => {
  it('lays a view out larger and scales it back into its box', () => {
    const box = oversized(100, 40, 3);
    expect(box.width).toBe(300);
    expect(box.height).toBe(120);
    // Scaled about its centre by 1/3 and shifted, its corners land on the box.
    const scaleOf = (box.transform[2] as { scale: number }).scale;
    const shiftX = (box.transform[0] as { translateX: number }).translateX;
    const shiftY = (box.transform[1] as { translateY: number }).translateY;
    const corner = (x: number, y: number) => ({
      x: box.width / 2 + shiftX + (x - box.width / 2) * scaleOf,
      y: box.height / 2 + shiftY + (y - box.height / 2) * scaleOf,
    });
    expect(corner(0, 0).x).toBeCloseTo(0);
    expect(corner(0, 0).y).toBeCloseTo(0);
    expect(corner(300, 120).x).toBeCloseTo(100);
    expect(corner(300, 120).y).toBeCloseTo(40);
  });

  it('is the identity at factor 1', () => {
    const box = oversized(100, 40, 1);
    expect(box.width).toBe(100);
    expect((box.transform[0] as { translateX: number }).translateX).toBeCloseTo(0);
    expect((box.transform[2] as { scale: number }).scale).toBe(1);
  });

  it('limits the factor to a pixel budget', () => {
    // 100 x 100 dp at 3x density is 90,000 px; 16x that fits in 4 MP.
    expect(overlayFactor(4, 100, 100, 3, 4_000_000)).toBe(4);
    expect(overlayFactor(0.5, 100, 100, 3, 4_000_000)).toBe(1);
    // A full page: 376 x 532 dp at 3x is 1.8 MP, so 4 MP allows about 1.49x.
    expect(overlayFactor(5, 376, 532, 3, 4_000_000)).toBeCloseTo(Math.sqrt(4_000_000 / (376 * 532 * 9)));
    // Too large even at its natural size.
    expect(overlayFactor(1, 4000, 4000, 3, 4_000_000)).toBeLessThan(1);
    expect(overlayFactor(3, 0, 0, 3, 4_000_000)).toBe(1);
  });
});

describe('pointsAlong', () => {
  it('fills the gap between two samples', () => {
    const points = pointsAlong({ x: 0, y: 0 }, { x: 30, y: 0 }, 10);
    expect(points).toEqual([
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 30, y: 0 },
    ]);
  });

  it('always ends on the target and never returns the start', () => {
    expect(pointsAlong({ x: 5, y: 5 }, { x: 5, y: 5 }, 10)).toEqual([{ x: 5, y: 5 }]);
    expect(pointsAlong({ x: 0, y: 0 }, { x: 3, y: 4 }, 10)).toEqual([{ x: 3, y: 4 }]);
  });

  it('limits the number of points', () => {
    const points = pointsAlong({ x: 0, y: 0 }, { x: 10_000, y: 0 }, 1, 8);
    expect(points).toHaveLength(8);
    expect(points[7]).toEqual({ x: 10_000, y: 0 });
  });
});

describe('isDeliberate', () => {
  it('needs both some time and some distance', () => {
    expect(isDeliberate(400, 40)).toBe(true);
    expect(isDeliberate(150, 16)).toBe(true);
  });

  it('rejects what the first finger of a pinch does before the second lands', () => {
    // Quick, however far it got.
    expect(isDeliberate(60, 40)).toBe(false);
    // Resting in place, however long.
    expect(isDeliberate(2000, 3)).toBe(false);
    expect(isDeliberate(0, 0)).toBe(false);
  });
});
