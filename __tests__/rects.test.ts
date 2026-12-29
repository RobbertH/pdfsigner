import { clampRect, movedRect, resizedRect } from '@/geometry/rects';

const PAGE = { width: 600, height: 800 };

describe('clampRect', () => {
  it('leaves a rect that is on the page alone', () => {
    const rect = { x: 10, y: 20, width: 100, height: 40 };
    expect(clampRect(rect, PAGE.width, PAGE.height)).toEqual(rect);
  });

  it('moves a rect that sticks out back inside', () => {
    expect(clampRect({ x: -30, y: 790, width: 100, height: 40 }, PAGE.width, PAGE.height)).toEqual({
      x: 0,
      y: 760,
      width: 100,
      height: 40,
    });
    expect(clampRect({ x: 580, y: -5, width: 100, height: 40 }, PAGE.width, PAGE.height)).toEqual({
      x: 500,
      y: 0,
      width: 100,
      height: 40,
    });
  });

  it('shrinks a rect that is wider than the page, in proportion', () => {
    expect(clampRect({ x: 50, y: 100, width: 1200, height: 400 }, PAGE.width, PAGE.height)).toEqual({
      x: 0,
      y: 100,
      width: 600,
      height: 200,
    });
  });

  it('shrinks a rect that is taller than the page, in proportion', () => {
    expect(clampRect({ x: 50, y: 100, width: 400, height: 1600 }, PAGE.width, PAGE.height)).toEqual({
      x: 50,
      y: 0,
      width: 200,
      height: 800,
    });
  });

  it('copes with an empty rect', () => {
    const rect = clampRect({ x: 5, y: 5, width: 0, height: 0 }, PAGE.width, PAGE.height);
    expect(rect).toEqual({ x: 5, y: 5, width: 0, height: 0 });
  });
});

describe('movedRect', () => {
  const start = { x: 100, y: 200, width: 100, height: 40 };

  it('moves by the given distance', () => {
    expect(movedRect(start, 20, -10, PAGE.width, PAGE.height)).toEqual({ x: 120, y: 190, width: 100, height: 40 });
  });

  it('stops at the edges of the page', () => {
    expect(movedRect(start, 9999, 9999, PAGE.width, PAGE.height)).toEqual({ x: 500, y: 760, width: 100, height: 40 });
    expect(movedRect(start, -9999, -9999, PAGE.width, PAGE.height)).toEqual({ x: 0, y: 0, width: 100, height: 40 });
  });
});

describe('resizedRect', () => {
  const start = { x: 100, y: 200, width: 100, height: 40 };
  const aspect = 0.4;

  it('grows and shrinks from the top-left corner, in proportion', () => {
    expect(resizedRect(start, 30, aspect, 24, PAGE.width, PAGE.height)).toEqual({ x: 100, y: 200, width: 130, height: 52 });
    expect(resizedRect(start, -50, aspect, 24, PAGE.width, PAGE.height)).toEqual({ x: 100, y: 200, width: 50, height: 20 });
  });

  it('does not shrink below the minimum width', () => {
    const rect = resizedRect(start, -500, aspect, 24, PAGE.width, PAGE.height);
    expect(rect.width).toBe(24);
    expect(rect.height).toBeCloseTo(9.6);
    expect(rect.x).toBe(100);
    expect(rect.y).toBe(200);
  });

  it('stops growing at the right edge of the page without moving', () => {
    expect(resizedRect(start, 5000, aspect, 24, PAGE.width, PAGE.height)).toEqual({ x: 100, y: 200, width: 500, height: 200 });
  });

  it('stops growing at the bottom edge of the page without moving', () => {
    const tall = { x: 100, y: 700, width: 100, height: 40 };
    // 100 points of height are left, which allows a width of 250.
    expect(resizedRect(tall, 5000, aspect, 24, PAGE.width, PAGE.height)).toEqual({ x: 100, y: 700, width: 250, height: 100 });
  });

  it('keeps the minimum size on the page when there is no room for it', () => {
    const cornered = { x: 590, y: 795, width: 10, height: 4 };
    const rect = resizedRect(cornered, 0, aspect, 24, PAGE.width, PAGE.height);
    expect(rect.width).toBe(24);
    expect(rect.x + rect.width).toBeLessThanOrEqual(PAGE.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(PAGE.height);
  });
});
