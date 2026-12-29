import React from 'react';
import { Gesture, State } from 'react-native-gesture-handler';
import { makeMutable } from 'react-native-reanimated';
import type { ReactTestRenderer } from 'react-test-renderer';
import { SignatureSticker } from '@/components/SignatureSticker';
import type { ActiveDrag } from '@/components/canvasGestures';
import type { Rect, SavedSignature, SignatureAnnotation } from '@/types';
import { act, fireState, fireTap, fireUpdate, mount, unmount } from './helpers/gestures';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

const signature: SavedSignature = {
  id: 'sig',
  name: 'Test',
  createdAt: 0,
  color: '#000',
  width: 300,
  height: 120,
  strokes: [{ width: 4, points: [{ x: 10, y: 60 }, { x: 290, y: 60 }] }],
};

const START: Rect = { x: 100, y: 200, width: 100, height: 40 };
const PAGE = { width: 600, height: 800 };
/** Half a dp per page point, shown at three times zoom: 1.5 dp on screen per page point. */
const PAGE_SCALE = 0.5;
const ZOOM = 3;

type Harness = {
  renderer: ReactTestRenderer;
  onChange: jest.Mock;
  onSelect: jest.Mock;
  onDelete: jest.Mock;
  activeDrag: ActiveDrag;
  locked: { value: boolean };
  /** The rect of the last change, and whether it was final. */
  last: () => { rect: Rect; commit: boolean };
};

let harness: Harness | null = null;
let now = 0;

function render(selected = true): Harness {
  const annotation: SignatureAnnotation = { id: 'a1', type: 'signature', page: 0, signatureId: 'sig', rect: START };
  const onChange = jest.fn();
  const onSelect = jest.fn();
  const onDelete = jest.fn();
  const activeDrag: ActiveDrag = { current: null };
  const locked = { value: false };
  const navigation = { oneFinger: Gesture.Pan(), twoFinger: Gesture.Pan() };
  const renderer = mount(
    <SignatureSticker
      annotation={annotation}
      signature={signature}
      scale={PAGE_SCALE}
      pageWidth={PAGE.width}
      pageHeight={PAGE.height}
      selected={selected}
      zoom={makeMutable(ZOOM)}
      detail={1}
      navigation={navigation}
      activeDrag={activeDrag}
      isLocked={() => locked.value}
      onSelect={onSelect}
      onChange={onChange}
      onDelete={onDelete}
    />,
  );
  harness = {
    renderer,
    onChange,
    onSelect,
    onDelete,
    activeDrag,
    locked,
    last: () => {
      const call = onChange.mock.calls[onChange.mock.calls.length - 1];
      return { rect: call[1], commit: call[2] };
    },
  };
  return harness;
}

/** A pan that activates and then reports the given finger travel on screen; the finger stays down. */
const startDrag = (testId: string, steps: [number, number][]) => {
  fireState(testId, State.UNDETERMINED, State.BEGAN, { translationX: 0, translationY: 0 });
  fireState(testId, State.BEGAN, State.ACTIVE, { translationX: 0, translationY: 0 });
  for (const [translationX, translationY] of steps) fireUpdate(testId, { translationX, translationY });
};

/** The same, from start to finish. */
const drag = (testId: string, steps: [number, number][], end: number = State.END) => {
  startDrag(testId, steps);
  fireState(testId, State.ACTIVE, end);
};

beforeEach(() => {
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});

afterEach(() => {
  if (harness) unmount(harness.renderer);
  harness = null;
  jest.restoreAllMocks();
});

describe('moving a selected signature', () => {
  it('follows the finger exactly at any zoom', () => {
    const h = render();
    drag('signature-move', [
      [15, 6],
      [30, -15],
    ]);
    // 30 dp right and 15 dp up on screen are 20 and 10 page points at 1.5 dp per point.
    expect(h.last()).toEqual({ rect: { x: 120, y: 190, width: 100, height: 40 }, commit: true });
    // Every step on the way was reported as provisional.
    expect(h.onChange.mock.calls.slice(0, -1).every((call) => call[2] === false)).toBe(true);
    expect(h.onChange.mock.calls.some((call) => call[1].x === 110 && call[1].y === 204)).toBe(true);
  });

  it('keeps the signature on the page', () => {
    const h = render();
    drag('signature-move', [[-4000, 4000]]);
    expect(h.last().rect).toEqual({ x: 0, y: PAGE.height - 40, width: 100, height: 40 });
  });

  it('is not possible while the signature is not selected', () => {
    const h = render(false);
    drag('signature-move', [[30, 30]]);
    expect(h.onChange).not.toHaveBeenCalled();
  });

  it('is ignored when it starts while two fingers are moving the page', () => {
    const h = render();
    h.locked.value = true;
    drag('signature-move', [[30, 30]]);
    expect(h.onChange).not.toHaveBeenCalled();
    expect(h.activeDrag.current).toBeNull();
  });
});

describe('the resize handle', () => {
  it('resizes by the distance dragged, in proportion, from the top-left corner', () => {
    const h = render();
    drag('signature-resize', [[45, 300]]);
    // 45 dp on screen are 30 page points; the height follows the signature's 300:120 shape.
    expect(h.last()).toEqual({ rect: { x: 100, y: 200, width: 130, height: 52 }, commit: true });
  });

  it('stops at the edge of the page and at a minimum size', () => {
    const h = render();
    drag('signature-resize', [[6000, 0]]);
    expect(h.last().rect).toEqual({ x: 100, y: 200, width: 500, height: 200 });
    h.onChange.mockClear();
    drag('signature-resize', [[-6000, 0]]);
    expect(h.last().rect.width).toBe(24);
    expect(h.last().rect.height).toBeCloseTo(9.6);
  });
});

describe('a second finger joining to move the page', () => {
  it('puts the signature back when the drag had only just begun', () => {
    const h = render();
    startDrag('signature-move', [[6, 0]]);
    expect(h.last()).toEqual({ rect: { x: 104, y: 200, width: 100, height: 40 }, commit: false });
    expect(h.activeDrag.current).not.toBeNull();

    now += 40;
    act(() => h.activeDrag.current?.());
    expect(h.last()).toEqual({ rect: START, commit: true });
    expect(h.activeDrag.current).toBeNull();

    // The first finger is still down and keeps moving: that no longer drags.
    h.onChange.mockClear();
    fireUpdate('signature-move', { translationX: 40, translationY: 40 });
    fireState('signature-move', State.ACTIVE, State.END);
    expect(h.onChange).not.toHaveBeenCalled();
  });

  it('keeps a drag that was clearly meant', () => {
    const h = render();
    startDrag('signature-move', [
      [15, 0],
      [30, 0],
    ]);
    now += 400;
    act(() => h.activeDrag.current?.());
    expect(h.last()).toEqual({ rect: { x: 120, y: 200, width: 100, height: 40 }, commit: true });
  });

  it('treats the touch being taken away the same way', () => {
    const h = render();
    drag('signature-move', [[6, 0]], State.CANCELLED);
    expect(h.last()).toEqual({ rect: START, commit: true });
    expect(h.activeDrag.current).toBeNull();
  });
});

describe('taps', () => {
  it('select the signature', () => {
    const h = render(false);
    fireTap('signature-tap');
    expect(h.onSelect).toHaveBeenCalledWith('a1');
  });

  it('on the delete knob remove it', () => {
    const h = render();
    fireTap('signature-remove');
    expect(h.onDelete).toHaveBeenCalledWith('a1');
  });

  it('that fail do nothing', () => {
    const h = render(false);
    fireState('signature-tap', State.UNDETERMINED, State.BEGAN);
    fireState('signature-tap', State.BEGAN, State.FAILED);
    expect(h.onSelect).not.toHaveBeenCalled();
  });
});
