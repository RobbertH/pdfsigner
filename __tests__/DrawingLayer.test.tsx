import React from 'react';
import { Gesture, State } from 'react-native-gesture-handler';
import type { ReactTestRenderer } from 'react-test-renderer';
import { DrawingLayer, type DrawingLayerHandle } from '@/components/DrawingLayer';
import { layoutPages, type ViewTransform } from '@/geometry/viewport';
import type { InkStyle, PageInfo, Point, Tool } from '@/types';
import { act, fireState, fireTap, fireTouches, fireUpdate, mount, unmount } from './helpers/gestures';

const VIEWPORT = { width: 400, height: 700 };
const GAP = 12;
/** Two pages, each laid out at half a dp per page point. */
const PAGES: PageInfo[] = [
  { width: 752, height: 1000 },
  { width: 752, height: 1000 },
];
const LAYOUT = layoutPages(PAGES, VIEWPORT, GAP);
const PAGE_SCALE = 0.5;
const PEN: InkStyle = { color: '#dc2626', width: 3, opacity: 1 };
const FINGER = [{ id: 0, x: 0, y: 0 }];

type Harness = {
  renderer: ReactTestRenderer;
  layer: React.RefObject<DrawingLayerHandle | null>;
  onStroke: jest.Mock;
  onErase: jest.Mock;
  onSelect: jest.Mock;
  navigating: { value: boolean };
};

let harness: Harness | null = null;
let now = 0;

function render(tool: Tool, view: ViewTransform = { scale: 2, x: -100, y: -50 }): Harness {
  const layer = React.createRef<DrawingLayerHandle>();
  const onStroke = jest.fn();
  const onErase = jest.fn();
  const onSelect = jest.fn();
  const navigating = { value: false };
  const navigation = { oneFinger: Gesture.Pan(), twoFinger: Gesture.Pan() };
  const renderer = mount(
    <DrawingLayer
      ref={layer}
      tool={tool}
      inkStyle={PEN}
      pages={PAGES}
      layout={LAYOUT}
      viewport={VIEWPORT}
      getView={() => view}
      isNavigating={() => navigating.value}
      navigation={navigation}
      onSelect={onSelect}
      onStroke={onStroke}
      onErase={onErase}
    />,
  );
  harness = { renderer, layer, onStroke, onErase, onSelect, navigating };
  return harness;
}

/** A finger going down at a canvas position. */
const down = (x: number, y: number) => {
  fireTouches('canvas-draw', 'down', [{ id: 0, x, y }]);
  fireState('canvas-draw', State.UNDETERMINED, State.BEGAN, { x, y });
};

/** The finger moving on: the first movement is what makes the gesture active. */
const moveTo = (points: [number, number][]) => {
  fireState('canvas-draw', State.BEGAN, State.ACTIVE, { x: points[0][0], y: points[0][1] });
  for (const [x, y] of points) fireUpdate('canvas-draw', { x, y });
};

const lift = () => {
  fireTouches('canvas-draw', 'up', FINGER, FINGER, State.ACTIVE);
  fireState('canvas-draw', State.ACTIVE, State.END);
};

/** A second finger landing somewhere else. */
const secondFinger = () =>
  fireTouches('canvas-draw', 'down', [FINGER[0], { id: 1, x: 300, y: 300 }], [{ id: 1, x: 300, y: 300 }], State.ACTIVE);

const strokePoints = (h: Harness): Point[] => h.onStroke.mock.calls[0][3];

beforeEach(() => {
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});

afterEach(() => {
  if (harness) unmount(harness.renderer);
  harness = null;
  jest.restoreAllMocks();
});

describe('drawing with one finger', () => {
  it('records the stroke in page points, whatever the zoom', () => {
    const h = render('pen');
    // Canvas positions: the page starts at (12, 12) and shows two page points per canvas unit.
    down(112, 62);
    moveTo([
      [122, 62],
      [132, 72],
    ]);
    lift();

    expect(h.onStroke).toHaveBeenCalledTimes(1);
    const [pageIndex, tool, style, points] = h.onStroke.mock.calls[0];
    expect(pageIndex).toBe(0);
    expect(tool).toBe('pen');
    expect(style).toBe(PEN);
    expect(points).toEqual([
      { x: 200, y: 100 },
      { x: 220, y: 100 },
      { x: 240, y: 120 },
    ]);
  });

  it('measures a stroke on the second page from that page', () => {
    const h = render('highlighter');
    const top = LAYOUT.tops[1];
    down(62, top + 10);
    moveTo([[162, top + 10]]);
    lift();
    expect(h.onStroke.mock.calls[0][0]).toBe(1);
    expect(h.onStroke.mock.calls[0][1]).toBe('highlighter');
    expect(strokePoints(h)).toEqual([
      { x: 100, y: 20 },
      { x: 300, y: 20 },
    ]);
  });

  it('drops samples closer together than one dp on screen', () => {
    const h = render('pen');
    down(112, 62);
    // 0.2 canvas units are 0.4 dp at this zoom.
    moveTo([
      [112.2, 62],
      [112.4, 62],
      [140, 62],
    ]);
    lift();
    expect(strokePoints(h)).toEqual([
      { x: 200, y: 100 },
      { x: 256, y: 100 },
    ]);
  });

  it('makes a dot for a tap', () => {
    const h = render('pen');
    down(112, 62);
    // A tap never becomes active: the finger goes up and the gesture fails.
    fireTouches('canvas-draw', 'up', [{ id: 0, x: 112, y: 62 }]);
    fireState('canvas-draw', State.BEGAN, State.FAILED);
    expect(h.onStroke).toHaveBeenCalledTimes(1);
    expect(strokePoints(h)).toEqual([{ x: 200, y: 100 }]);
  });

  it('draws nothing when the touch is taken away', () => {
    const h = render('pen');
    down(112, 62);
    moveTo([[150, 90]]);
    fireTouches('canvas-draw', 'cancelled', FINGER, FINGER, State.ACTIVE);
    fireState('canvas-draw', State.ACTIVE, State.CANCELLED);
    expect(h.onStroke).not.toHaveBeenCalled();
  });

  it('draws nothing between the pages', () => {
    const h = render('pen');
    down(112, LAYOUT.tops[1] - 5);
    moveTo([[150, LAYOUT.tops[1] + 40]]);
    lift();
    expect(h.onStroke).not.toHaveBeenCalled();
  });

  it('clears the selection', () => {
    const h = render('pen');
    down(112, 62);
    expect(h.onSelect).toHaveBeenCalledWith(null);
  });
});

describe('a second finger joining to move the page', () => {
  it('leaves no mark when the first finger had only just landed', () => {
    const h = render('pen');
    down(112, 62);
    moveTo([[115, 62]]);
    now += 40;
    secondFinger();
    // Both fingers move on and lift; none of it is drawing.
    fireUpdate('canvas-draw', { x: 180, y: 120 });
    fireState('canvas-draw', State.ACTIVE, State.CANCELLED);
    expect(h.onStroke).not.toHaveBeenCalled();
  });

  it('leaves no mark when the page starts to move', () => {
    const h = render('pen');
    down(112, 62);
    moveTo([[115, 62]]);
    now += 40;
    act(() => h.layer.current?.interrupt());
    lift();
    expect(h.onStroke).not.toHaveBeenCalled();
  });

  it('keeps a stroke that was clearly meant', () => {
    const h = render('pen');
    down(112, 62);
    moveTo([
      [122, 62],
      [132, 72],
    ]);
    now += 400;
    secondFinger();
    expect(h.onStroke).toHaveBeenCalledTimes(1);
    expect(strokePoints(h)).toHaveLength(3);
    // What follows belongs to the two-finger gesture.
    fireUpdate('canvas-draw', { x: 200, y: 200 });
    fireState('canvas-draw', State.ACTIVE, State.CANCELLED);
    expect(h.onStroke).toHaveBeenCalledTimes(1);
  });

  it('does not let a finger that lands during it draw', () => {
    const h = render('pen');
    h.navigating.value = true;
    down(112, 62);
    moveTo([[150, 90]]);
    lift();
    expect(h.onStroke).not.toHaveBeenCalled();
  });

  it('lets the next stroke through once all fingers are up', () => {
    const h = render('pen');
    down(112, 62);
    secondFinger();
    fireTouches('canvas-draw', 'up', [FINGER[0], { id: 1, x: 300, y: 300 }], [{ id: 1, x: 300, y: 300 }], State.ACTIVE);
    fireTouches('canvas-draw', 'up', FINGER, FINGER, State.ACTIVE);
    fireState('canvas-draw', State.BEGAN, State.FAILED);
    expect(h.onStroke).not.toHaveBeenCalled();

    down(112, 62);
    moveTo([[150, 62]]);
    lift();
    expect(h.onStroke).toHaveBeenCalledTimes(1);
  });
});

describe('the eraser', () => {
  it('reaches the same distance on screen at any zoom', () => {
    const h = render('eraser');
    down(112, 62);
    // 12 dp on screen are 6 canvas units at zoom 2, which are 12 page points here.
    expect(h.onErase).toHaveBeenCalledWith(0, { x: 200, y: 100 }, 12);
  });

  it('tests the whole path of a fast rub', () => {
    const h = render('eraser');
    down(112, 62);
    h.onErase.mockClear();
    moveTo([[142, 62]]);
    // 30 canvas units in steps of at most 6: five samples, ending under the finger.
    expect(h.onErase).toHaveBeenCalledTimes(5);
    expect(h.onErase.mock.calls.map((call) => call[1].x)).toEqual([212, 224, 236, 248, 260]);
    lift();
    expect(h.onStroke).not.toHaveBeenCalled();
  });
});

describe('with the hand tool', () => {
  it('a tap on the page clears the selection', () => {
    const h = render('hand');
    fireTap('canvas-tap');
    expect(h.onSelect).toHaveBeenCalledWith(null);
    expect(h.onStroke).not.toHaveBeenCalled();
  });
});
