import {
  GestureResponderEvent,
  PanResponder,
  PanResponderGestureState,
  PanResponderInstance,
} from 'react-native';

export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

export interface SwipeThresholds {
  hThreshold?: number;              // default 34
  vThreshold?: number;              // fallback for up/down if specific not set (default 54)
  upThreshold?: number;             // default 68 (deliberate upward swipe!)
  downThreshold?: number;           // default 50 (comfortable downward close!)
  dominanceRatio?: number;          // default 1.25 (horizontal dominance)
  vDominanceRatio?: number;         // default 1.65 (vertical must be clearly vertical!)
  maxCrossAxisForVertical?: number; // default 48 (arcing thumb swipe with |dx|>48 NEVER triggers up/down!)
}

export interface SwipeTouchHandlers {
  onTouchStart: (event: GestureResponderEvent) => void;
  onTouchMove: (event: GestureResponderEvent) => void;
  onTouchEnd: (event: GestureResponderEvent) => void;
  onTouchCancel: (event: GestureResponderEvent) => void;
}

export interface SwipeControllerConfig {
  enabled?: boolean;
  thresholds?: SwipeThresholds;
  cooldownMs?: number;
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
  reset: () => void;
}

const SWIPE_HANDLED_TTL_MS = 350;
const DEFAULT_COOLDOWN_MS = 140;
const MAX_GESTURE_DURATION_MS = 1200;

const DEFAULT_H_THRESHOLD = 34;
const DEFAULT_V_THRESHOLD = 54;
const DEFAULT_UP_THRESHOLD = 68;
const DEFAULT_DOWN_THRESHOLD = 50;
const DEFAULT_H_DOMINANCE_RATIO = 1.25;
const DEFAULT_V_DOMINANCE_RATIO = 1.65;
const DEFAULT_MAX_CROSS_AXIS_FOR_VERTICAL = 48;

export function classifySwipe(
  dx: number,
  dy: number,
  thresholds?: SwipeThresholds
): SwipeDirection | null;
export function classifySwipe(
  dx: number,
  dy: number,
  hThreshold?: number,
  vThreshold?: number,
  dominanceRatio?: number
): SwipeDirection | null;
export function classifySwipe(
  dx: number,
  dy: number,
  hThresholdOrThresholds?: number | SwipeThresholds,
  vThresholdArg?: number,
  dominanceRatioArg?: number
): SwipeDirection | null {
  const isObj =
    typeof hThresholdOrThresholds === 'object' &&
    hThresholdOrThresholds !== null;

  const hThreshold = isObj
    ? (hThresholdOrThresholds.hThreshold ?? DEFAULT_H_THRESHOLD)
    : (hThresholdOrThresholds ?? DEFAULT_H_THRESHOLD);

  const vFallback = isObj
    ? hThresholdOrThresholds.vThreshold
    : (vThresholdArg ?? DEFAULT_V_THRESHOLD);

  const upThreshold = isObj
    ? (hThresholdOrThresholds.upThreshold ?? vFallback ?? DEFAULT_UP_THRESHOLD)
    : (vFallback ?? DEFAULT_V_THRESHOLD);

  const downThreshold = isObj
    ? (hThresholdOrThresholds.downThreshold ??
        vFallback ??
        DEFAULT_DOWN_THRESHOLD)
    : (vFallback ?? DEFAULT_V_THRESHOLD);

  const hDominanceRatio = isObj
    ? (hThresholdOrThresholds.dominanceRatio ?? DEFAULT_H_DOMINANCE_RATIO)
    : (dominanceRatioArg ?? DEFAULT_H_DOMINANCE_RATIO);

  const vDominanceRatio = isObj
    ? (hThresholdOrThresholds.vDominanceRatio ?? DEFAULT_V_DOMINANCE_RATIO)
    : (dominanceRatioArg ?? DEFAULT_V_DOMINANCE_RATIO);

  const maxCrossAxisForVertical = isObj
    ? (hThresholdOrThresholds.maxCrossAxisForVertical ??
        DEFAULT_MAX_CROSS_AXIS_FOR_VERTICAL)
    : DEFAULT_MAX_CROSS_AXIS_FOR_VERTICAL;

  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  if (absDx >= hThreshold && absDx >= absDy * hDominanceRatio) {
    return dx < 0 ? 'left' : 'right';
  }
  if (
    dy < 0 &&
    absDy >= upThreshold &&
    absDy >= absDx * vDominanceRatio &&
    absDx <= maxCrossAxisForVertical
  ) {
    return 'up';
  }
  if (
    dy > 0 &&
    absDy >= downThreshold &&
    absDy >= absDx * vDominanceRatio &&
    absDx <= maxCrossAxisForVertical
  ) {
    return 'down';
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

function extractTouchId(event?: GestureResponderEvent): string | number | null {
  const id = event?.nativeEvent?.identifier;
  if (typeof id === 'string' || typeof id === 'number') {
    return id;
  }
  return null;
}

function isMultiTouch(event?: GestureResponderEvent): boolean {
  const touches = event?.nativeEvent?.touches;
  return Array.isArray(touches) && touches.length > 1;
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
  let hasMoved = false;
  let handled = false;
  let granted = false;
  let activeTouchId: string | number | null = null;
  let startTime = 0;
  let cooldownUntil = 0;
  let swipeHandled = false;
  let swipeHandledAt = 0;

  const clearGestureState = () => {
    hasStart = false;
    hasMoved = false;
    handled = false;
    granted = false;
    activeTouchId = null;
    startX = 0;
    startY = 0;
    lastX = 0;
    lastY = 0;
    startTime = 0;
  };

  const reset = () => {
    clearGestureState();
    swipeHandled = false;
    swipeHandledAt = 0;
  };

  const isStaleGesture = (): boolean => {
    return startTime > 0 && Date.now() - startTime > MAX_GESTURE_DURATION_MS;
  };

  const isMismatchedTouch = (event?: GestureResponderEvent): boolean => {
    const id = extractTouchId(event);
    return activeTouchId !== null && id !== null && id !== activeTouchId;
  };

  const updateRawCoords = (event?: GestureResponderEvent): boolean => {
    if (!hasStart) return false;
    if (isMultiTouch(event)) {
      clearGestureState();
      getConfig().onGestureEnd?.();
      return false;
    }
    if (isMismatchedTouch(event)) {
      return false;
    }
    const pt = extractCoords(event);
    if (!pt) return false;
    lastX = pt.x;
    lastY = pt.y;
    hasMoved = true;
    return true;
  };

  // Pick ONE coherent vector pair; NEVER mix raw and gestureState axes.
  const resolveDelta = (
    gdx: number,
    gdy: number
  ): { dx: number; dy: number } => {
    const raw =
      hasStart && hasMoved ? { dx: lastX - startX, dy: lastY - startY } : null;
    if (raw) {
      return Math.hypot(raw.dx, raw.dy) >= Math.hypot(gdx, gdy)
        ? raw
        : { dx: gdx, dy: gdy };
    }
    return { dx: gdx, dy: gdy };
  };

  const checkShouldCapture = (
    event: GestureResponderEvent,
    gestureState: PanResponderGestureState
  ): boolean => {
    const cfg = getConfig();
    if (cfg.enabled === false) return false;
    if (Date.now() < cooldownUntil) return false;
    if (handled) return false;
    if (isMultiTouch(event)) {
      clearGestureState();
      handled = true;
      cfg.onGestureEnd?.();
      return false;
    }
    if (isStaleGesture()) {
      clearGestureState();
      handled = true;
      cfg.onGestureEnd?.();
      return false;
    }
    if (hasStart) {
      if (isMismatchedTouch(event)) return false;
      updateRawCoords(event);
    }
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
    if (Date.now() < cooldownUntil) return;
    if (handled) return;
    if (isMismatchedTouch(event)) return;

    const cfg = getConfig();

    if (event) {
      if (isMultiTouch(event)) {
        clearGestureState();
        handled = true;
        cfg.onGestureEnd?.();
        return;
      }
      if (hasStart) {
        updateRawCoords(event);
      }
    }

    if (isStaleGesture()) {
      clearGestureState();
      handled = true;
      cfg.onGestureEnd?.();
      return;
    }

    if (!granted && !hasStart) {
      clearGestureState();
      cfg.onGestureEnd?.();
      return;
    }

    const { dx, dy } = resolveDelta(gdx, gdy);

    if (fromBackup && !granted) {
      if (cfg.enabled === false) {
        clearGestureState();
        handled = true;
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
        clearGestureState();
        handled = true;
        cfg.onGestureEnd?.();
        return;
      }
    }

    clearGestureState();
    handled = true;

    if (cfg.enabled === false) {
      cfg.onGestureEnd?.();
      return;
    }

    const direction = cfg.thresholds
      ? classifySwipe(dx, dy, {
          hThreshold: cfg.thresholds.hThreshold ?? cfg.hThreshold,
          vThreshold: cfg.thresholds.vThreshold ?? cfg.vThreshold,
          upThreshold: cfg.thresholds.upThreshold,
          downThreshold: cfg.thresholds.downThreshold,
          dominanceRatio: cfg.thresholds.dominanceRatio ?? cfg.dominanceRatio,
          vDominanceRatio: cfg.thresholds.vDominanceRatio,
          maxCrossAxisForVertical: cfg.thresholds.maxCrossAxisForVertical,
        })
      : classifySwipe(
          dx,
          dy,
          cfg.hThreshold,
          cfg.vThreshold,
          cfg.dominanceRatio
        );

    if (direction) {
      const cooldownMs = cfg.cooldownMs ?? DEFAULT_COOLDOWN_MS;
      cooldownUntil = cooldownMs > 0 ? Date.now() + cooldownMs : 0;
      swipeHandled = true;
      swipeHandledAt = Date.now();
      cfg.onGestureEnd?.();
      cfg.onSwipe(direction, dx, dy);
    } else {
      cfg.onGestureEnd?.();
    }
  };

  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onStartShouldSetPanResponderCapture: () => false,
    onMoveShouldSetPanResponder: checkShouldCapture,
    onMoveShouldSetPanResponderCapture: checkShouldCapture,
    onPanResponderGrant: (event, gestureState) => {
      if (isMultiTouch(event)) {
        clearGestureState();
        handled = true;
        getConfig().onGestureEnd?.();
        return;
      }
      if (!hasStart) {
        if (
          typeof gestureState.x0 === 'number' &&
          typeof gestureState.y0 === 'number' &&
          (gestureState.x0 !== 0 || gestureState.y0 !== 0)
        ) {
          startX = gestureState.x0;
          startY = gestureState.y0;
          lastX =
            typeof gestureState.moveX === 'number' && gestureState.moveX !== 0
              ? gestureState.moveX
              : gestureState.x0;
          lastY =
            typeof gestureState.moveY === 'number' && gestureState.moveY !== 0
              ? gestureState.moveY
              : gestureState.y0;
          hasStart = true;
          hasMoved =
            (typeof gestureState.dx === 'number' && gestureState.dx !== 0) ||
            (typeof gestureState.dy === 'number' && gestureState.dy !== 0);
          startTime = Date.now();
          activeTouchId = extractTouchId(event);
        }
      }
      handled = false;
      granted = true;
    },
    onPanResponderMove: (event) => {
      updateRawCoords(event);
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
      if (isMultiTouch(event)) {
        clearGestureState();
        handled = true;
        getConfig().onGestureEnd?.();
        return;
      }
      clearGestureState();
      cooldownUntil = 0;
      swipeHandled = false;
      swipeHandledAt = 0;
      const pt = extractCoords(event);
      if (pt) {
        startX = pt.x;
        startY = pt.y;
        lastX = pt.x;
        lastY = pt.y;
        hasStart = true;
        startTime = Date.now();
        activeTouchId = extractTouchId(event);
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
      reset();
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
    reset,
  };
}
