// ============================================================
// Pure scroll-header anti-oscillation state machine
// ============================================================

export const HEADER_HIDE_THRESHOLD = 36;
export const HEADER_SHOW_THRESHOLD = 24;
export const MAX_SANE_SCROLL_DELTA = 220;
export const TOP_SNAP_Y = 24;
export const MIN_HIDE_Y = 64;

export interface ScrollHeaderState {
  visible: boolean;
  lastY: number;
  accumDelta: number;
  isUserDragging: boolean;
  freezeUntil: number;
}

export interface ScrollHeaderInput {
  y: number;
  now: number;
}

export function createScrollHeaderState(
  initialVisible = true,
  initialY = 0
): ScrollHeaderState {
  return {
    visible: initialVisible,
    lastY: initialY,
    accumDelta: 0,
    isUserDragging: false,
    freezeUntil: 0,
  };
}

export function beginDrag(
  state: ScrollHeaderState,
  _now?: number
): ScrollHeaderState {
  return {
    ...state,
    isUserDragging: true,
    accumDelta: 0,
  };
}

export function endDrag(state: ScrollHeaderState): ScrollHeaderState {
  return {
    ...state,
    isUserDragging: false,
    accumDelta: 0,
  };
}

export function freezeLayout(
  state: ScrollHeaderState,
  now: number,
  durationMs = 650
): ScrollHeaderState {
  return {
    ...state,
    freezeUntil: Math.max(state.freezeUntil, now + durationMs),
    accumDelta: 0,
  };
}

export function stepScrollHeader(
  state: ScrollHeaderState,
  input: ScrollHeaderInput
): ScrollHeaderState {
  const { y, now } = input;
  const dy = y - state.lastY;

  // Always freeze header flips during layout reflow, chapter load, or restore
  if (now < state.freezeUntil) {
    return {
      ...state,
      lastY: y,
      accumDelta: 0,
    };
  }

  // Always reveal header when the user drags back near the top
  if (y <= TOP_SNAP_Y && state.isUserDragging) {
    return {
      ...state,
      visible: true,
      lastY: y,
      accumDelta: 0,
    };
  }

  // CRITICAL: synthetic/momentum/layout/tap onScroll events NEVER flip the header
  if (!state.isUserDragging) {
    return {
      ...state,
      lastY: y,
      accumDelta: 0,
    };
  }

  // Ignore implausible single-frame scroll jumps (e.g. reflow or content-size clamp)
  if (Math.abs(dy) > MAX_SANE_SCROLL_DELTA) {
    return {
      ...state,
      lastY: y,
      accumDelta: 0,
    };
  }

  // Accumulate same-direction scroll delta; reset accumulator on direction reversal
  const nextAccum =
    dy === 0
      ? state.accumDelta
      : (dy > 0 && state.accumDelta < 0) || (dy < 0 && state.accumDelta > 0)
        ? dy
        : state.accumDelta + dy;

  if (dy > 0 && nextAccum >= HEADER_HIDE_THRESHOLD && y > MIN_HIDE_Y) {
    return {
      ...state,
      visible: false,
      lastY: y,
      accumDelta: 0,
    };
  }

  if (dy < 0 && nextAccum <= -HEADER_SHOW_THRESHOLD) {
    return {
      ...state,
      visible: true,
      lastY: y,
      accumDelta: 0,
    };
  }

  return {
    ...state,
    lastY: y,
    accumDelta: nextAccum,
  };
}
