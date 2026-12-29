import React from 'react';
import { State } from 'react-native-gesture-handler';
import type { ReactTestRenderer } from 'react-test-renderer';
import { DrawingLayer } from '@/components/DrawingLayer';
import { PdfViewer, type PdfViewerHandle } from '@/components/PdfViewer';
import type { ViewTransform } from '@/geometry/viewport';
import type { PageImageSource } from '@/pdf/pageImages';
import type { InkStyle, Tool } from '@/types';
import { act, fireState, fireTouches, fireUpdate, mount, unmount, type Touch } from './helpers/gestures';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

const VIEWPORT = { width: 400, height: 700 };
/** Pages are laid out 376 dp wide: one dp per page point. */
const PAGE = { width: 376, height: 600 };
const INK: InkStyle = { color: '#000', width: 2, opacity: 1 };

const source: PageImageSource = {
  pages: [PAGE, PAGE, PAGE, PAGE],
  // Page images never arrive: these tests are about movement only.
  requestPageImage: () => ({ promise: new Promise(() => {}), cancel: () => {} }),
};

type Harness = { renderer: ReactTestRenderer; viewer: React.RefObject<PdfViewerHandle | null> };

let harness: Harness | null = null;

function render(tool: Tool): Harness {
  const viewer = React.createRef<PdfViewerHandle>();
  const noop = () => {};
  const renderer = mount(
    <PdfViewer
      ref={viewer}
      source={source}
      annotations={[]}
      signatures={{}}
      tool={tool}
      inkStyle={INK}
      selectedId={null}
      onSelect={noop}
      onStroke={noop}
      onErase={noop}
      onSignatureChange={noop}
      onSignatureDelete={noop}
      onVisiblePageChange={noop}
    />,
  );
  const frame = renderer.root.findAll((node) => typeof node.props.onLayout === 'function')[0];
  act(() => frame.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, ...VIEWPORT } } }));
  harness = { renderer, viewer };
  return harness;
}

/** Scale and translation of the canvas, as the viewer hands them to its drawing layer. */
function view(h: Harness): ViewTransform {
  return h.renderer.root.findByType(DrawingLayer).props.getView();
}

/** The canvas point shown at a screen position. */
const under = (v: ViewTransform, x: number, y: number) => ({
  x: (x - v.x) / v.scale,
  y: (y - v.y) / v.scale,
});

/** Two fingers land, `a` a moment before `b`. */
function twoFingersDown(a: Touch, b: Touch) {
  fireTouches('canvas-zoom', 'down', [a]);
  fireTouches('canvas-zoom', 'down', [a, b], [b]);
  fireState('canvas-zoom', State.UNDETERMINED, State.BEGAN);
  fireState('canvas-zoom', State.BEGAN, State.ACTIVE);
}

const twoFingersMove = (a: Touch, b: Touch) => fireTouches('canvas-zoom', 'move', [a, b], [a, b], State.ACTIVE);

function twoFingersUp(a: Touch, b: Touch) {
  fireTouches('canvas-zoom', 'up', [a, b], [b], State.ACTIVE);
  fireTouches('canvas-zoom', 'up', [a], [a], State.ACTIVE);
  fireState('canvas-zoom', State.ACTIVE, State.END);
}

/** A pinch around (200, 300) from 80 dp apart to 200 dp apart, drifting down by 40 dp. */
function pinchOut() {
  twoFingersDown({ id: 0, x: 160, y: 300 }, { id: 1, x: 240, y: 300 });
  for (let step = 1; step <= 10; step++) {
    const half = 40 + step * 6;
    twoFingersMove({ id: 0, x: 200 - half, y: 300 + step * 4 }, { id: 1, x: 200 + half, y: 300 + step * 4 });
  }
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  if (harness) unmount(harness.renderer);
  harness = null;
  jest.useRealTimers();
});

describe.each<Tool>(['hand', 'pen', 'highlighter', 'eraser'])('two fingers with the %s tool', (tool) => {
  it('zoom the page around the fingers', () => {
    const h = render(tool);
    const before = view(h);
    expect(before).toEqual({ scale: 1, x: 0, y: 0 });
    const grabbed = under(before, 200, 300);

    pinchOut();

    const after = view(h);
    expect(after.scale).toBeCloseTo(2.5, 10);
    // The point that was under the middle of the fingers is still under it.
    const now = under(after, 200, 340);
    expect(now.x).toBeCloseTo(grabbed.x, 9);
    expect(now.y).toBeCloseTo(grabbed.y, 9);
  });

  it('leave the page exactly where it is when they lift', () => {
    const h = render(tool);
    pinchOut();
    const held = view(h);

    twoFingersUp({ id: 0, x: 100, y: 340 }, { id: 1, x: 300, y: 340 });
    expect(view(h)).toEqual(held);

    // Nothing happens later either: no snap, no settling animation.
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(view(h)).toEqual(held);
  });
});

describe('two fingers', () => {
  it('do nothing before the gesture is theirs', () => {
    const h = render('hand');
    // Touches arrive, but the recogniser has not activated (another gesture holds it back).
    fireTouches('canvas-zoom', 'down', [{ id: 0, x: 160, y: 300 }]);
    fireTouches('canvas-zoom', 'down', [{ id: 0, x: 160, y: 300 }, { id: 1, x: 240, y: 300 }], [{ id: 1, x: 240, y: 300 }]);
    fireTouches('canvas-zoom', 'move', [{ id: 0, x: 100, y: 300 }, { id: 1, x: 300, y: 300 }]);
    expect(view(h)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('do not jump when the gesture becomes theirs after the fingers have moved', () => {
    const h = render('hand');
    fireTouches('canvas-zoom', 'down', [{ id: 0, x: 160, y: 300 }]);
    fireTouches('canvas-zoom', 'down', [{ id: 0, x: 160, y: 300 }, { id: 1, x: 240, y: 300 }], [{ id: 1, x: 240, y: 300 }]);
    fireTouches('canvas-zoom', 'move', [{ id: 0, x: 120, y: 300 }, { id: 1, x: 280, y: 300 }]);
    fireState('canvas-zoom', State.UNDETERMINED, State.BEGAN);
    fireState('canvas-zoom', State.BEGAN, State.ACTIVE);
    expect(view(h).scale).toBe(1);
    // From here on the page follows: 160 dp apart to 240 dp apart.
    twoFingersMove({ id: 0, x: 80, y: 300 }, { id: 1, x: 320, y: 300 });
    expect(view(h).scale).toBeCloseTo(1.5, 10);
  });

  it('keep the page still when one of them lifts, and let the other pan', () => {
    const h = render('hand');
    pinchOut();
    const held = view(h);
    const a = { id: 0, x: 100, y: 340 };
    const b = { id: 1, x: 300, y: 340 };

    fireTouches('canvas-zoom', 'up', [a, b], [b], State.ACTIVE);
    expect(view(h)).toEqual(held);

    fireTouches('canvas-zoom', 'move', [{ id: 0, x: 90, y: 310 }], [{ id: 0, x: 90, y: 310 }], State.ACTIVE);
    const panned = view(h);
    expect(panned.scale).toBe(held.scale);
    expect(panned.x).toBeCloseTo(held.x - 10, 9);
    expect(panned.y).toBeCloseTo(held.y - 30, 9);
  });

  it('stop at the zoom limits without drifting', () => {
    const h = render('hand');
    twoFingersDown({ id: 0, x: 100, y: 300 }, { id: 1, x: 300, y: 300 });
    // Pinching in from zoom 1: the page cannot get smaller, and must not slide.
    for (let step = 1; step <= 8; step++) {
      twoFingersMove({ id: 0, x: 100 + step * 10, y: 300 }, { id: 1, x: 300 - step * 10, y: 300 });
    }
    expect(view(h)).toEqual({ scale: 1, x: 0, y: 0 });
    // Reversing responds at once rather than first undoing the overshoot.
    twoFingersMove({ id: 0, x: 160, y: 300 }, { id: 1, x: 240, y: 300 });
    expect(view(h).scale).toBeCloseTo(2, 10);
  });
});

describe('one finger', () => {
  const pan = (dy: number) => {
    fireState('canvas-pan', State.UNDETERMINED, State.BEGAN, { translationX: 0, translationY: 0 });
    fireState('canvas-pan', State.BEGAN, State.ACTIVE, { translationX: 0, translationY: 0 });
    fireUpdate('canvas-pan', { translationX: 0, translationY: dy / 2, velocityX: 0, velocityY: 0 });
    fireUpdate('canvas-pan', { translationX: 0, translationY: dy, velocityX: 0, velocityY: 0 });
    fireState('canvas-pan', State.ACTIVE, State.END, { translationX: 0, translationY: dy, velocityX: 0, velocityY: 0 });
  };

  it('scrolls the document with the hand tool', () => {
    const h = render('hand');
    pan(-120);
    expect(view(h)).toEqual({ scale: 1, x: 0, y: -120 });
  });

  it('cannot scroll past the top', () => {
    const h = render('hand');
    pan(200);
    expect(view(h)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it.each<Tool>(['pen', 'highlighter', 'eraser'])('does not scroll with the %s tool', (tool) => {
    const h = render(tool);
    pan(-120);
    expect(view(h)).toEqual({ scale: 1, x: 0, y: 0 });
  });
});
