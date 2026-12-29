import { DeviceEventEmitter } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import TestRenderer, { type ReactTestRenderer } from 'react-test-renderer';
import type { ReactElement } from 'react';

/**
 * Helpers for driving the real gesture callbacks of a mounted component.
 *
 * Events go through the same receiver as on a device, so the callbacks run as
 * the Babel plugin compiled them (as worklets), not as they read in the source.
 */

export type Touch = { id: number; x: number; y: number };

const TOUCH_EVENT = { down: 1, move: 2, up: 3, cancelled: 4 } as const;

export function mount(element: ReactElement): ReactTestRenderer {
  let renderer: ReactTestRenderer | undefined;
  TestRenderer.act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer as ReactTestRenderer;
}

export function unmount(renderer: ReactTestRenderer) {
  TestRenderer.act(() => renderer.unmount());
}

/** Runs `action` and lets React apply the updates it causes. */
export function act(action: () => void) {
  TestRenderer.act(action);
}

function emit(testId: string, event: Record<string, unknown>) {
  const handler = getByGestureTestId(testId);
  // A disabled gesture never reports anything.
  if (handler.config.enabled === false) return;
  act(() => {
    DeviceEventEmitter.emit('onGestureHandlerEvent', { handlerTag: handler.handlerTag, ...event });
  });
}

/** Moves the gesture with the given test id from one state to another. */
export function fireState(testId: string, from: number, to: number, data: Record<string, unknown> = {}) {
  emit(testId, { oldState: from, state: to, ...data });
}

/** An update of an active gesture. */
export function fireUpdate(testId: string, data: Record<string, unknown>) {
  emit(testId, { state: State.ACTIVE, ...data });
}

/** A gesture that begins, becomes active and ends without moving: a tap. */
export function fireTap(testId: string) {
  fireState(testId, State.UNDETERMINED, State.BEGAN);
  fireState(testId, State.BEGAN, State.ACTIVE);
  fireState(testId, State.ACTIVE, State.END);
}

/**
 * Delivers a raw touch event to the gesture with the given test id.
 *
 * As on a device, `touches` of an `up` event still lists the lifted fingers
 * (passed in `changed`), while the reported count leaves them out.
 */
export function fireTouches(
  testId: string,
  type: keyof typeof TOUCH_EVENT,
  touches: Touch[],
  changed: Touch[] = touches,
  state: number = State.BEGAN,
) {
  const payload = (t: Touch) => ({ id: t.id, x: t.x, y: t.y, absoluteX: t.x, absoluteY: t.y });
  emit(testId, {
    state,
    eventType: TOUCH_EVENT[type],
    numberOfTouches: type === 'up' ? touches.length - changed.length : touches.length,
    allTouches: touches.map(payload),
    changedTouches: changed.map(payload),
  });
}
