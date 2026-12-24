import {
  GestureResponderEvent,
  PanResponder,
  PanResponderGestureState,
  PanResponderInstance,
} from 'react-native';

export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

export interface SwipeTouchHandlers {
  onTouchStart: (event: GestureResponderEvent) => void;
  onTouchMove: (event: GestureResponderEvent) => void;
  onTouchEnd: (event: GestureResponderEvent) => void;
  onTouchCancel: (event: GestureResponderEvent) => void;
}

export interface SwipeControllerConfig {
  enabled?: boolean;
  hThreshold?: number;
  vThreshold?: number;
  dominanceRatio?: number;
  shouldCapture?: (
    dx: number,
    dy: number,
    event: GestureResponderEvent,
    gestureState: PanResponderGestureState
  ) => boolean;
  onSwipe: (direction: SwipeDirection, dx: number, dy: number) => void;
  onTouchStart?: (event: GestureResponderEvent) => void;
  onGestureEnd?: () => void;
}

export interface FullScreenSwipeController {
  panResponder: PanResponderInstance;
  touchHandlers: SwipeTouchHandlers;
  wasSwipeHandled: () => boolean;
}

const SWIPE_HANDLED_TTL_MS = 350;

export function classifySwipe(
  dx: number,
  dy: number,
  hThreshold = 34,
  vThreshold = 38,
  dominanceRatio = 1.1
): SwipeDirection | null {
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  if (absDx >= hThreshold && absDx >= absDy * dominanceRatio) {
    return dx < 0 ? 'left' : 'right';
  }
  if (absDy >= vThreshold && absDy >= absDx * dominanceRatio) {
    return dy < 0 ? 'up' : 'down';
  }
  return null;
}

function defaultShouldCapture(dx: number, dy: number): boolean {
  return Math.abs(dx) > 12 || Math.abs(dy) > 12;
}

function extractCoords(
  event?: GestureResponderEvent
): { x: number; y: number } | null {
  const ne = event?.nativeEvent;
  if (!ne) return null;
  if (typeof ne.pageX === 'number' && typeof ne.pageY === 'number') {
    return { x: ne.pageX, y: ne.pageY };
  }
  return null;
}

export function createFullScreenSwipeController(
  configOrGetter: SwipeControllerConfig | (() => SwipeControllerConfig)
): FullScreenSwipeController {
  const getConfig =
    typeof configOrGetter === 'function'
      ? configOrGetter
      : () => configOrGetter;

  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let hasStart = false;
  let handled = false;
  let granted = false;
  let swipeHandled = false;
  let swipeHandledAt = 0;

  const updateRawCoords = (event?: GestureResponderEvent) => {
    const pt = extractCoords(event);
    if (!pt) return;
    if (!hasStart) {
      startX = pt.x;
      startY = pt.y;
      hasStart = true;
    }
    lastX = pt.x;
    lastY = pt.y;
  };

  const resolveDelta = (
    gdx: number,
    gdy: number
  ): { dx: number; dy: number } => {
    const rawDx = hasStart ? lastX - startX : 0;
    const rawDy = hasStart ? lastY - startY : 0;
    return {
      dx: Math.abs(rawDx) > Math.abs(gdx) ? rawDx : gdx,
      dy: Math.abs(rawDy) > Math.abs(gdy) ? rawDy : gdy,
    };
  };

  const checkShouldCapture = (
    event: GestureResponderEvent,
    gestureState: PanResponderGestureState
  ): boolean => {
    const cfg = getConfig();
    if (cfg.enabled === false) return false;
    updateRawCoords(event);
    const { dx, dy } = resolveDelta(gestureState.dx, gestureState.dy);
    if (cfg.shouldCapture) {
      return cfg.shouldCapture(dx, dy, event, gestureState);
    }
    return defaultShouldCapture(dx, dy);
  };

  const finishSwipe = (
    gdx: number,
    gdy: number,
    event?: GestureResponderEvent,
    fromBackup = false
  ) => {
    if (event) {
      updateRawCoords(event);
    }
    if (handled) return;

    const cfg = getConfig();
    const { dx, dy } = resolveDelta(gdx, gdy);

    if (fromBackup && !granted) {
      if (cfg.enabled === false) {
        hasStart = false;
        cfg.onGestureEnd?.();
        return;
      }
      const dummyGestureState = {
        dx,
        dy,
        vx: 0,
        vy: 0,
        x0: startX,
        y0: startY,
        moveX: lastX,
        moveY: lastY,
        numberActiveTouches: 0,
        stateID: 0,
        _accountsForMovesUpTo: 0,
      } as PanResponderGestureState;
      const passesCapture = cfg.shouldCapture
        ? cfg.shouldCapture(dx, dy, event as GestureResponderEvent, dummyGestureState)
        : defaultShouldCapture(dx, dy);
      if (!passesCapture) {
        hasStart = false;
        cfg.onGestureEnd?.();
        return;
      }
    }

    handled = true;
    hasStart = false;
    granted = false;

    if (cfg.enabled === false) {
      cfg.onGestureEnd?.();
      return;
    }

    const direction = classifySwipe(
      dx,
      dy,
      cfg.hThreshold,
      cfg.vThreshold,
      cfg.dominanceRatio
    );
    cfg.onGestureEnd?.();

    if (direction) {
      swipeHandled = true;
      swipeHandledAt = Date.now();
      cfg.onSwipe(direction, dx, dy);
    }
  };

  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onStartShouldSetPanResponderCapture: () => false,
    onMoveShouldSetPanResponder: checkShouldCapture,
    onMoveShouldSetPanResponderCapture: checkShouldCapture,
    onPanResponderGrant: () => {
      handled = false;
      granted = true;
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (event, gestureState) => {
      finishSwipe(gestureState.dx, gestureState.dy, event, false);
    },
    onPanResponderTerminate: (event, gestureState) => {
      finishSwipe(gestureState.dx, gestureState.dy, event, false);
    },
  });

  const touchHandlers: SwipeTouchHandlers = {
    onTouchStart: (event) => {
      handled = false;
      granted = false;
      swipeHandled = false;
      swipeHandledAt = 0;
      const pt = extractCoords(event);
      if (pt) {
        startX = pt.x;
        startY = pt.y;
        lastX = pt.x;
        lastY = pt.y;
        hasStart = true;
      } else {
        hasStart = false;
      }
      getConfig().onTouchStart?.(event);
    },
    onTouchMove: (event) => {
      updateRawCoords(event);
    },
    onTouchEnd: (event) => {
      finishSwipe(0, 0, event, true);
    },
    onTouchCancel: () => {
      hasStart = false;
      granted = false;
      getConfig().onGestureEnd?.();
    },
  };

  const wasSwipeHandled = (): boolean => {
    return swipeHandled && Date.now() - swipeHandledAt < SWIPE_HANDLED_TTL_MS;
  };

  return {
    panResponder,
    touchHandlers,
    wasSwipeHandled,
  };
}
