import { makeToUserSpace, normalizeRotation, displaySize } from '@/geometry/pageTransform';

const box = { x: 0, y: 0, width: 600, height: 800 };

describe('normalizeRotation', () => {
  it('normalises negative and >360 angles', () => {
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(180)).toBe(180);
  });
});

describe('displaySize', () => {
  it('swaps width/height for 90 and 270', () => {
    expect(displaySize({ rotation: 0, cropBox: box })).toEqual({ width: 600, height: 800 });
    expect(displaySize({ rotation: 90, cropBox: box })).toEqual({ width: 800, height: 600 });
    expect(displaySize({ rotation: 270, cropBox: box })).toEqual({ width: 800, height: 600 });
  });
});

describe('makeToUserSpace', () => {
  it('rotation 0: flips y', () => {
    const t = makeToUserSpace({ rotation: 0, cropBox: box });
    expect(t({ x: 0, y: 0 })).toEqual({ x: 0, y: 800 }); // display top-left = user top-left
    expect(t({ x: 600, y: 800 })).toEqual({ x: 600, y: 0 });
    expect(t({ x: 10, y: 20 })).toEqual({ x: 10, y: 780 });
  });

  it('rotation 90 (clockwise): display top-left is user bottom-left', () => {
    const t = makeToUserSpace({ rotation: 90, cropBox: box });
    // displayed size is 800 x 600
    expect(t({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(t({ x: 800, y: 0 })).toEqual({ x: 0, y: 800 }); // display top-right = user top-left
    expect(t({ x: 0, y: 600 })).toEqual({ x: 600, y: 0 }); // display bottom-left = user bottom-right
    expect(t({ x: 800, y: 600 })).toEqual({ x: 600, y: 800 });
  });

  it('rotation 180: display top-left is user bottom-right', () => {
    const t = makeToUserSpace({ rotation: 180, cropBox: box });
    expect(t({ x: 0, y: 0 })).toEqual({ x: 600, y: 0 });
    expect(t({ x: 600, y: 800 })).toEqual({ x: 0, y: 800 });
  });

  it('rotation 270: display top-left is user top-right', () => {
    const t = makeToUserSpace({ rotation: 270, cropBox: box });
    expect(t({ x: 0, y: 0 })).toEqual({ x: 600, y: 800 });
    expect(t({ x: 800, y: 600 })).toEqual({ x: 0, y: 0 }); // display bottom-right = user bottom-left
    expect(t({ x: 800, y: 0 })).toEqual({ x: 600, y: 0 }); // display top-right = user bottom-right
  });

  it('accounts for a crop box offset', () => {
    const t = makeToUserSpace({ rotation: 0, cropBox: { x: 50, y: 30, width: 500, height: 700 } });
    expect(t({ x: 0, y: 0 })).toEqual({ x: 50, y: 730 });
    expect(t({ x: 500, y: 700 })).toEqual({ x: 550, y: 30 });
  });
});
