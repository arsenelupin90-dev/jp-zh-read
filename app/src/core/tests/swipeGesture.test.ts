import type { GestureResponderEvent, PanResponderGestureState } from 'react-native';

jest.mock('react-native', () => ({
  PanResponder: {
    create: (config: Record<string, unknown>) => ({
      panHandlers: config,
      _config: config,
    }),
  },
}));

import {
  classifySwipe,
  createFullScreenSwipeController,
  SwipeDirection,
} from '../../ui/gestures/swipeGesture';

function makeEvent(pageX: number, pageY: number): GestureResponderEvent {
  return { nativeEvent: { pageX, pageY } } as unknown as GestureResponderEvent;
}

function makeGesture(dx: number, dy: number): PanResponderGestureState {
  return { dx, dy } as unknown as PanResponderGestureState;
}

function getHandlers(controller: ReturnType<typeof createFullScreenSwipeController>) {
  return controller.panResponder.panHandlers as unknown as {
    onStartShouldSetPanResponder: () => boolean;
    onStartShouldSetPanResponderCapture: () => boolean;
    onMoveShouldSetPanResponder: (
      e: GestureResponderEvent,
      g: PanResponderGestureState
    ) => boolean;
    onMoveShouldSetPanResponderCapture: (
      e: GestureResponderEvent,
      g: PanResponderGestureState
    ) => boolean;
    onPanResponderGrant: (
      e: GestureResponderEvent,
      g: PanResponderGestureState
    ) => void;
    onPanResponderTerminationRequest: () => boolean;
    onPanResponderRelease: (
      e: GestureResponderEvent,
      g: PanResponderGestureState
    ) => void;
    onPanResponderTerminate: (
      e: GestureResponderEvent,
      g: PanResponderGestureState
    ) => void;
  };
}

describe('classifySwipe', () => {
  test('classifies all four cardinal directions', () => {
    expect(classifySwipe(-50, 4)).toBe('left');
    expect(classifySwipe(50, -3)).toBe('right');
    expect(classifySwipe(2, -60)).toBe('up');
    expect(classifySwipe(-4, 60)).toBe('down');
  });

  test('ignores taps and sub-threshold drags', () => {
    expect(classifySwipe(0, 0)).toBeNull();
    expect(classifySwipe(15, 3)).toBeNull();
    expect(classifySwipe(-33, 0)).toBeNull();
    expect(classifySwipe(0, 37)).toBeNull();
  });

  test('rejects ambiguous diagonal drags', () => {
    expect(classifySwipe(45, 45)).toBeNull();
    expect(classifySwipe(-40, 38)).toBeNull();
    expect(classifySwipe(39, -39)).toBeNull();
  });
});

describe('createFullScreenSwipeController', () => {
  test('never steals taps on start, captures moves in both bubble and capture phases', () => {
    const onSwipe = jest.fn();
    const ctrl = createFullScreenSwipeController({ onSwipe });
    const h = getHandlers(ctrl);

    expect(h.onStartShouldSetPanResponder()).toBe(false);
    expect(h.onStartShouldSetPanResponderCapture()).toBe(false);
    expect(h.onPanResponderTerminationRequest()).toBe(false);

    expect(h.onMoveShouldSetPanResponder(makeEvent(10, 10), makeGesture(2, 1))).toBe(false);
    expect(h.onMoveShouldSetPanResponderCapture(makeEvent(10, 10), makeGesture(2, 1))).toBe(false);

    expect(h.onMoveShouldSetPanResponder(makeEvent(50, 10), makeGesture(40, 2))).toBe(true);
    expect(h.onMoveShouldSetPanResponderCapture(makeEvent(50, 10), makeGesture(40, 2))).toBe(true);
  });

  test('dual-track raw delta recovers when PanResponder resets g.dx to 5', () => {
    const calls: Array<{ dir: SwipeDirection; dx: number; dy: number }> = [];
    const ctrl = createFullScreenSwipeController({
      onSwipe: (dir, dx, dy) => calls.push({ dir, dx, dy }),
    });
    const h = getHandlers(ctrl);

    ctrl.touchHandlers.onTouchStart(makeEvent(100, 200));
    ctrl.touchHandlers.onTouchMove(makeEvent(170, 205));
    h.onPanResponderGrant(makeEvent(120, 201), makeGesture(5, 0));
    h.onPanResponderRelease(makeEvent(170, 205), makeGesture(5, 0));

    expect(calls).toEqual([{ dir: 'right', dx: 70, dy: 5 }]);
    expect(ctrl.wasSwipeHandled()).toBe(true);
  });

  test('single-fire guard ensures release + backup touchEnd fires only once', () => {
    const onSwipe = jest.fn();
    const ctrl = createFullScreenSwipeController({ onSwipe });
    const h = getHandlers(ctrl);

    ctrl.touchHandlers.onTouchStart(makeEvent(200, 300));
    ctrl.touchHandlers.onTouchMove(makeEvent(120, 302));
    h.onPanResponderGrant(makeEvent(180, 300), makeGesture(-20, 0));
    h.onPanResponderRelease(makeEvent(120, 302), makeGesture(-80, 2));
    ctrl.touchHandlers.onTouchEnd(makeEvent(120, 302));

    expect(onSwipe).toHaveBeenCalledTimes(1);
    expect(onSwipe).toHaveBeenCalledWith('left', -80, 2);
  });

  test('recovers swipe on onPanResponderTerminate with raw distance', () => {
    const onSwipe = jest.fn();
    const ctrl = createFullScreenSwipeController({ onSwipe });
    const h = getHandlers(ctrl);

    ctrl.touchHandlers.onTouchStart(makeEvent(150, 400));
    ctrl.touchHandlers.onTouchMove(makeEvent(152, 320));
    h.onPanResponderGrant(makeEvent(150, 380), makeGesture(0, -10));
    h.onPanResponderTerminate(makeEvent(152, 320), makeGesture(2, -5));

    expect(onSwipe).toHaveBeenCalledTimes(1);
    expect(onSwipe).toHaveBeenCalledWith('up', 2, -80);
  });

  test('backup onTouchEnd fires swipe when PanResponder never granted', () => {
    const onSwipe = jest.fn();
    const ctrl = createFullScreenSwipeController({ onSwipe });

    ctrl.touchHandlers.onTouchStart(makeEvent(100, 100));
    ctrl.touchHandlers.onTouchMove(makeEvent(104, 185));
    ctrl.touchHandlers.onTouchEnd(makeEvent(104, 185));

    expect(onSwipe).toHaveBeenCalledTimes(1);
    expect(onSwipe).toHaveBeenCalledWith('down', 4, 85);
    expect(ctrl.wasSwipeHandled()).toBe(true);
  });

  test('backup onTouchEnd respects shouldCapture so legitimate scrolling is not hijacked', () => {
    const onSwipe = jest.fn();
    const ctrl = createFullScreenSwipeController({
      shouldCapture: (dx, dy) => Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.15,
      onSwipe,
    });

    ctrl.touchHandlers.onTouchStart(makeEvent(100, 300));
    ctrl.touchHandlers.onTouchMove(makeEvent(102, 180));
    ctrl.touchHandlers.onTouchEnd(makeEvent(102, 180));

    expect(onSwipe).not.toHaveBeenCalled();
    expect(ctrl.wasSwipeHandled()).toBe(false);
  });

  test('supports getter config to avoid stale closures and clears wasSwipeHandled on next touch', () => {
    let target = 'first';
    const seen: string[] = [];
    const ctrl = createFullScreenSwipeController(() => ({
      onSwipe: (dir) => seen.push(`${target}:${dir}`),
    }));

    ctrl.touchHandlers.onTouchStart(makeEvent(100, 100));
    ctrl.touchHandlers.onTouchMove(makeEvent(160, 100));
    ctrl.touchHandlers.onTouchEnd(makeEvent(160, 100));
    expect(ctrl.wasSwipeHandled()).toBe(true);

    target = 'second';
    ctrl.touchHandlers.onTouchStart(makeEvent(100, 100));
    expect(ctrl.wasSwipeHandled()).toBe(false);
    ctrl.touchHandlers.onTouchMove(makeEvent(40, 100));
    ctrl.touchHandlers.onTouchEnd(makeEvent(40, 100));

    expect(seen).toEqual(['first:right', 'second:left']);
  });
});
