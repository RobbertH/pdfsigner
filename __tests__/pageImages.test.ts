import {
  MAX_RENDER_HEIGHT,
  MAX_RENDER_PIXELS,
  MAX_RENDER_WIDTH,
  MIN_RENDER_WIDTH,
  maxRenderWidth,
  renderWidthFor,
} from '@/pdf/pageImages';

const A4 = { width: 595, height: 842 };

describe('maxRenderWidth', () => {
  it('keeps a page bitmap within the pixel budget and the largest texture', () => {
    const shapes = [
      A4,
      { width: 842, height: 595 },
      { width: 612, height: 792 },
      { width: 600, height: 600 },
      { width: 200, height: 4000 },
      { width: 4000, height: 200 },
    ];
    for (const page of shapes) {
      const width = maxRenderWidth(page);
      const height = (width * page.height) / page.width;
      expect(width * height).toBeLessThanOrEqual(MAX_RENDER_PIXELS);
      expect(width).toBeLessThanOrEqual(MAX_RENDER_WIDTH);
      expect(height).toBeLessThanOrEqual(MAX_RENDER_HEIGHT);
    }
  });

  it('still allows an ordinary page about three times a phone screen', () => {
    expect(maxRenderWidth(A4)).toBeGreaterThan(2800);
    expect(maxRenderWidth({ width: 600, height: 600 })).toBe(3464);
  });

  it('caps wide pages by width', () => {
    expect(maxRenderWidth({ width: 4000, height: 500 })).toBe(MAX_RENDER_WIDTH);
  });

  it('allows less width for tall pages', () => {
    expect(maxRenderWidth({ width: 200, height: 4000 })).toBeLessThan(maxRenderWidth(A4));
    expect(maxRenderWidth({ width: 1, height: 1_000_000 })).toBe(MIN_RENDER_WIDTH);
  });

  it('survives pages without a size', () => {
    expect(maxRenderWidth({ width: 0, height: 0 })).toBeGreaterThanOrEqual(MIN_RENDER_WIDTH);
  });
});

describe('renderWidthFor', () => {
  it('rounds up to a step so nearby zoom levels share a bitmap', () => {
    expect(renderWidthFor(A4, 1080)).toBe(1280);
    expect(renderWidthFor(A4, 1100)).toBe(1280);
    expect(renderWidthFor(A4, 1280)).toBe(1280);
    expect(renderWidthFor(A4, 1281)).toBe(1536);
  });

  it('never asks for more than the page allows, or less than the minimum', () => {
    expect(renderWidthFor(A4, 100_000)).toBe(maxRenderWidth(A4));
    expect(renderWidthFor(A4, 0)).toBe(MIN_RENDER_WIDTH);
  });
});
