import type {
  GestureResponderEvent,
  PanResponderGestureState,
} from 'react-native';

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
  SwipeThresholds,
} from '../../ui/gestures/swipeGesture';
import {
  beginDrag,
  createScrollHeaderState,
  endDrag,
  freezeLayout,
  stepScrollHeader,
} from '../../ui/gestures/scrollHeader';
import { buildTitleSentence } from '../analysis/titleTokenizer';
import {
  findAdjacentInteractiveToken,
  isTokenHighlighted,
} from '../analysis/tokenNavigation';
import {
  buildTitleSentence as buildTitleSentenceFromIndex,
  DEFAULT_STUDY_TAP_CONFIG,
  findAdjacentInteractiveToken as findAdjacentInteractiveTokenFromIndex,
  isTokenHighlighted as isTokenHighlightedFromIndex,
} from '../index';
import { InMemoryDatabaseAdapter } from '../db/inMemoryAdapter';
import { AppRepository } from '../db/repository';
import type {
  Article,
  BookPack,
  ContentPack,
  Paragraph,
  Sentence,
  StudyTapConfig,
  VocabEntry,
} from '../types';

const SENTENCE_MODAL_THRESHOLDS: SwipeThresholds = {
  hThreshold: 34,
  downThreshold: 48,
  upThreshold: 72,
  dominanceRatio: 1.25,
  vDominanceRatio: 1.75,
  maxCrossAxisForVertical: 46,
};

function makeTouchEvent(
  pageX: number,
  pageY: number,
  options?: { identifier?: number | string; touchCount?: number }
): GestureResponderEvent {
  const touchCount = options?.touchCount ?? 1;
  const touches = Array.from({ length: touchCount }, (_, idx) => ({
    pageX: pageX + idx * 40,
    pageY: pageY + idx * 10,
    identifier:
      typeof options?.identifier === 'number'
        ? options.identifier + idx
        : (options?.identifier ?? idx + 1),
  }));
  return {
    nativeEvent: {
      pageX,
      pageY,
      identifier: options?.identifier,
      touches,
    },
  } as unknown as GestureResponderEvent;
}

function makeGestureState(
  dx: number,
  dy: number,
  extra?: Partial<PanResponderGestureState>
): PanResponderGestureState {
  return {
    dx,
    dy,
    vx: 0,
    vy: 0,
    x0: 0,
    y0: 0,
    moveX: 0,
    moveY: 0,
    numberActiveTouches: 1,
    stateID: 1,
    _accountsForMovesUpTo: 0,
    ...extra,
  } as PanResponderGestureState;
}

function getPanHandlers(
  controller: ReturnType<typeof createFullScreenSwipeController>
) {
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
    onPanResponderMove: (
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

function makeSampleArticle(overrides?: Partial<Article>): Article {
  return {
    id: 'art_default',
    source_id: 'asahi',
    source_name: '朝日新聞',
    language: 'ja',
    script: 'ja',
    url: 'https://example.com/a',
    published_at: '2026-12-20T09:00:00Z',
    title: 'Sample Title',
    title_vi: 'Tiêu đề mẫu',
    level_summary: { dominant: 'N3', counts: { N3: 2 } },
    paragraphs: [],
    ...overrides,
  };
}

function makeParagraphs(count: number, lang: 'ja' | 'zh' = 'ja') {
  return Array.from({ length: count }, (_, idx) => ({
    index: idx,
    text: lang === 'ja' ? `第${idx + 1}段落です。` : `第${idx + 1}段内容。`,
    translation_vi: `Đoạn số ${idx + 1}.`,
    sentences: [
      {
        index: 0,
        text: lang === 'ja' ? `第${idx + 1}段落です。` : `第${idx + 1}段内容。`,
        translation_vi: `Đoạn số ${idx + 1}.`,
        tokens: [],
      },
    ],
  }));
}

// ============================================================
// A. Swipe Gesture Adversarial Suite
// ============================================================

describe('A. Swipe Gesture Adversarial Suite', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('natural upward thumb arcs on SentenceAnalysisModal thresholds NEVER return up', () => {
    expect(classifySwipe(-50, -38, SENTENCE_MODAL_THRESHOLDS)).toBe('left');
    expect(classifySwipe(-40, -44, SENTENCE_MODAL_THRESHOLDS)).toBeNull();
    expect(classifySwipe(45, -48, SENTENCE_MODAL_THRESHOLDS)).toBeNull();

    const nowSpy = jest.spyOn(Date, 'now');
    let now = 1000;
    nowSpy.mockImplementation(() => now);

    const fired: Array<{ dir: SwipeDirection; dx: number; dy: number }> = [];
    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      cooldownMs: 140,
      onSwipe: (dir, dx, dy) => fired.push({ dir, dx, dy }),
    });
    const h = getPanHandlers(ctrl);

    const performSwipe = (dx: number, dy: number) => {
      ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 400, { identifier: 1 }));
      ctrl.touchHandlers.onTouchMove(
        makeTouchEvent(200 + dx, 400 + dy, { identifier: 1 })
      );
      h.onPanResponderGrant(
        makeTouchEvent(200 + dx * 0.3, 400 + dy * 0.3, { identifier: 1 }),
        makeGestureState(dx * 0.3, dy * 0.3)
      );
      h.onPanResponderRelease(
        makeTouchEvent(200 + dx, 400 + dy, { identifier: 1 }),
        makeGestureState(dx, dy)
      );
      now += 20;
    };

    // Rapid double & triple horizontal swipes with upward thumb arcs
    performSwipe(-50, -38); // left
    performSwipe(-65, -42); // left
    performSwipe(68, -46); // right
    // Borderline upward arcs that must stay null (never up)
    performSwipe(-40, -44);
    performSwipe(45, -48);

    expect(fired.map((f) => f.dir)).toEqual(['left', 'left', 'right']);
    expect(fired.some((f) => f.dir === 'up')).toBe(false);
  });

  test('extreme diagonal accidental flick (-55, -110) returns null and never triggers AI', () => {
    expect(classifySwipe(-55, -110, SENTENCE_MODAL_THRESHOLDS)).toBeNull();

    const onSwipe = jest.fn();
    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      onSwipe,
    });
    const h = getPanHandlers(ctrl);

    ctrl.touchHandlers.onTouchStart(makeTouchEvent(220, 500));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(165, 390));
    h.onPanResponderGrant(makeTouchEvent(200, 460), makeGestureState(-20, -40));
    h.onPanResponderRelease(makeTouchEvent(165, 390), makeGestureState(-55, -110));

    expect(onSwipe).not.toHaveBeenCalled();
  });

  test('deliberate swipe UP (8, -85) and swipe DOWN (10, 60) classify accurately', () => {
    expect(classifySwipe(8, -85, SENTENCE_MODAL_THRESHOLDS)).toBe('up');
    expect(classifySwipe(10, 60, SENTENCE_MODAL_THRESHOLDS)).toBe('down');
  });

  test('mixed-origin delta regression uses ONE coherent single-origin vector (larger Math.hypot)', () => {
    const calls: Array<{ dir: SwipeDirection; dx: number; dy: number }> = [];
    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      onSwipe: (dir, dx, dy) => calls.push({ dir, dx, dy }),
    });
    const h = getPanHandlers(ctrl);

    // Raw vector is (+60, +5) (hypot ~60.2); gestureState is (10, -90) (hypot ~90.6) -> picks coherent gestureState
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(100, 200));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(160, 205));
    h.onPanResponderRelease(makeTouchEvent(160, 205), makeGestureState(10, -90));

    expect(calls).toEqual([{ dir: 'up', dx: 10, dy: -90 }]);

    // Reverse case: raw vector is (-50, -10) (hypot ~51.0); gestureState is (0, -100) (hypot 100) -> picks coherent gestureState
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 300));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(150, 290));
    h.onPanResponderRelease(makeTouchEvent(150, 290), makeGestureState(0, -100));

    expect(calls[1]).toEqual({ dir: 'up', dx: 0, dy: -100 });
  });

  test('stale gesture (> 1200ms) is safely ignored', () => {
    const nowSpy = jest.spyOn(Date, 'now');
    let now = 10_000;
    nowSpy.mockImplementation(() => now);

    const onSwipe = jest.fn();
    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      onSwipe,
    });
    const h = getPanHandlers(ctrl);

    ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 300));
    now += 1201;
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(100, 300));

    expect(
      h.onMoveShouldSetPanResponder(
        makeTouchEvent(100, 300),
        makeGestureState(-100, 0)
      )
    ).toBe(false);

    ctrl.touchHandlers.onTouchEnd(makeTouchEvent(100, 300));
    h.onPanResponderRelease(makeTouchEvent(100, 300), makeGestureState(-100, 0));
    expect(onSwipe).not.toHaveBeenCalled();
  });

  test('multi-touch (2 fingers) is safely ignored at start, move, grant, and end', () => {
    const onSwipe = jest.fn();
    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      onSwipe,
    });
    const h = getPanHandlers(ctrl);

    // 2 fingers on start
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(100, 200, { touchCount: 2 }));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(20, 200, { touchCount: 2 }));
    ctrl.touchHandlers.onTouchEnd(makeTouchEvent(20, 200, { touchCount: 2 }));
    expect(onSwipe).not.toHaveBeenCalled();

    // 1 finger starts, second finger lands mid-swipe
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 300, { touchCount: 1 }));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(160, 300, { touchCount: 2 }));
    expect(
      h.onMoveShouldSetPanResponder(
        makeTouchEvent(160, 300, { touchCount: 2 }),
        makeGestureState(-40, 0)
      )
    ).toBe(false);
    h.onPanResponderGrant(
      makeTouchEvent(160, 300, { touchCount: 2 }),
      makeGestureState(-40, 0)
    );
    h.onPanResponderRelease(
      makeTouchEvent(100, 300, { touchCount: 2 }),
      makeGestureState(-100, 0)
    );
    expect(onSwipe).not.toHaveBeenCalled();
  });

  test('mid-flight controller.reset() blocks residual onTouchEnd and onPanResponderRelease', () => {
    const onSwipe = jest.fn();
    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      onSwipe,
    });
    const h = getPanHandlers(ctrl);

    // Case 1: backup onTouchEnd after reset
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 300));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(120, 300));
    ctrl.reset();
    ctrl.touchHandlers.onTouchEnd(makeTouchEvent(120, 300));
    expect(onSwipe).not.toHaveBeenCalled();

    // Case 2: onPanResponderRelease after grant + reset (e.g. sentence switched mid-lift)
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 300));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(120, 300));
    h.onPanResponderGrant(makeTouchEvent(180, 300), makeGestureState(-20, 0));
    ctrl.reset();
    h.onPanResponderRelease(makeTouchEvent(120, 300), makeGestureState(-80, 0));
    expect(onSwipe).not.toHaveBeenCalled();
  });

  test('onTouchCancel mid-swipe cleanly resets so the very next swipe works on first try', () => {
    const calls: SwipeDirection[] = [];
    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      onSwipe: (dir) => calls.push(dir),
    });

    ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 300));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(150, 300));
    ctrl.touchHandlers.onTouchCancel(makeTouchEvent(150, 300));

    expect(calls).toEqual([]);
    expect(ctrl.wasSwipeHandled()).toBe(false);

    // Very next swipe works immediately on the first try
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(100, 300));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(175, 302));
    ctrl.touchHandlers.onTouchEnd(makeTouchEvent(175, 302));
    expect(calls).toEqual(['right']);
  });

  test('6px capture threshold captures swipe-down (dy = 8) before Android 8dp ScrollView touch slop', () => {
    const modalShouldCapture = (dx: number, dy: number) => {
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      if (absDx > 6 && absDx > absDy * 1.15) return true;
      if (dy > 6 && absDy > absDx * 1.25) return true;
      if (dy < -10 && absDy > absDx * 1.5 && absDx <= 40) return true;
      return false;
    };

    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      shouldCapture: modalShouldCapture,
      onSwipe: jest.fn(),
    });
    const h = getPanHandlers(ctrl);

    ctrl.touchHandlers.onTouchStart(makeTouchEvent(180, 200));
    expect(
      h.onMoveShouldSetPanResponderCapture(
        makeTouchEvent(180, 205),
        makeGestureState(0, 5)
      )
    ).toBe(false);

    expect(
      h.onMoveShouldSetPanResponderCapture(
        makeTouchEvent(180, 208),
        makeGestureState(0, 8)
      )
    ).toBe(true);
    expect(
      h.onMoveShouldSetPanResponderCapture(
        makeTouchEvent(181, 208),
        makeGestureState(1, 8)
      )
    ).toBe(true);

    // Horizontal capture below 8dp slop as well
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(180, 200));
    expect(
      h.onMoveShouldSetPanResponderCapture(
        makeTouchEvent(187, 200),
        makeGestureState(7, 0)
      )
    ).toBe(true);
  });

  test('mismatched touch identifier during active swipe is ignored without corrupting active swipe', () => {
    const calls: Array<{ dir: SwipeDirection; dx: number; dy: number }> = [];
    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      onSwipe: (dir, dx, dy) => calls.push({ dir, dx, dy }),
    });
    const h = getPanHandlers(ctrl);

    ctrl.touchHandlers.onTouchStart(makeTouchEvent(100, 200, { identifier: 1 }));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(140, 202, { identifier: 1 }));

    // Stray second identifier tries to hijack the gesture
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(140, 450, { identifier: 2 }));
    expect(
      h.onMoveShouldSetPanResponder(
        makeTouchEvent(140, 450, { identifier: 2 }),
        makeGestureState(0, 250)
      )
    ).toBe(false);
    ctrl.touchHandlers.onTouchEnd(makeTouchEvent(140, 450, { identifier: 2 }));
    h.onPanResponderRelease(
      makeTouchEvent(140, 450, { identifier: 2 }),
      makeGestureState(0, 250)
    );
    expect(calls).toEqual([]);

    // Original finger completes swipe cleanly
    ctrl.touchHandlers.onTouchEnd(makeTouchEvent(170, 202, { identifier: 1 }));
    expect(calls).toEqual([{ dir: 'right', dx: 70, dy: 2 }]);
  });

  test('rapid post-swipe residual onTouchEnd within 140ms cooldown is ignored, fresh onTouchStart works immediately', () => {
    const nowSpy = jest.spyOn(Date, 'now');
    let now = 5000;
    nowSpy.mockImplementation(() => now);

    const calls: SwipeDirection[] = [];
    const ctrl = createFullScreenSwipeController({
      thresholds: SENTENCE_MODAL_THRESHOLDS,
      cooldownMs: 140,
      onSwipe: (dir) => calls.push(dir),
    });

    // Swipe 1
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 300));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(130, 300));
    ctrl.touchHandlers.onTouchEnd(makeTouchEvent(130, 300));
    expect(calls).toEqual(['left']);

    // Residual onTouchEnd 50ms later within cooldown
    now += 50;
    ctrl.touchHandlers.onTouchEnd(makeTouchEvent(130, 300));
    expect(calls).toEqual(['left']);

    // Fresh onTouchStart 60ms after swipe (still inside 140ms) clears cooldown and fires
    now += 10;
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(100, 300));
    ctrl.touchHandlers.onTouchMove(makeTouchEvent(180, 300));
    ctrl.touchHandlers.onTouchEnd(makeTouchEvent(180, 300));
    expect(calls).toEqual(['left', 'right']);
  });

  test('SentenceAnalysisModal 3-way thresholds disable swipe-up AI completely and sharpen left/right/down', () => {
    const threeWayThresholds: SwipeThresholds = {
      hThreshold: 26,
      downThreshold: 44,
      upThreshold: Number.POSITIVE_INFINITY,
      dominanceRatio: 1.0,
      vDominanceRatio: 1.35,
      maxCrossAxisForVertical: 70,
    };

    // Straight-up swipe never returns 'up'
    expect(classifySwipe(0, -180, threeWayThresholds)).toBeNull();
    expect(classifySwipe(-10, -250, threeWayThresholds)).toBeNull();

    // Angled horizontal swipes cleanly resolve to left/right
    expect(classifySwipe(-42, -38, threeWayThresholds)).toBe('left');
    expect(classifySwipe(35, 30, threeWayThresholds)).toBe('right');
    expect(classifySwipe(-30, -26, threeWayThresholds)).toBe('left');

    // Downward swipe cleanly resolves to down
    expect(classifySwipe(15, 52, threeWayThresholds)).toBe('down');
  });

  test('onPanResponderMove updates raw coords and resolveDelta picks larger coherent vector by Math.hypot without axis mixing', () => {
    const calls: Array<{ dir: SwipeDirection; dx: number; dy: number }> = [];
    const ctrl = createFullScreenSwipeController({
      thresholds: {
        hThreshold: 28,
        upThreshold: 40,
        downThreshold: 40,
        dominanceRatio: 1.05,
        vDominanceRatio: 1.15,
        maxCrossAxisForVertical: 80,
      },
      onSwipe: (dir, dx, dy) => calls.push({ dir, dx, dy }),
    });
    const h = getPanHandlers(ctrl);
    const noCoordsEvent = { nativeEvent: {} } as unknown as GestureResponderEvent;

    // Case 1: onTouchMove stops bubbling after capture; onPanResponderMove updates raw to (8, 50) (hypot ~50.6)
    // gestureState is (-40, 5) (hypot ~40.3). Must pick coherent raw (8, 50) -> 'down', NEVER mix axes.
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 300, { identifier: 1 }));
    h.onPanResponderGrant(
      makeTouchEvent(200, 300, { identifier: 1 }),
      makeGestureState(0, 0)
    );
    h.onPanResponderMove(
      makeTouchEvent(208, 350, { identifier: 1 }),
      makeGestureState(-10, 5)
    );
    h.onPanResponderRelease(noCoordsEvent, makeGestureState(-40, 5));
    expect(calls[0]).toEqual({ dir: 'down', dx: 8, dy: 50 });

    // Case 2: gestureState vector (-5, 60) (hypot ~60.2) is larger than raw (10, 5) (hypot ~11.2)
    // Must pick coherent gestureState (-5, 60) -> 'down', NEVER mix rawDx=10 with gdy=60.
    ctrl.touchHandlers.onTouchStart(makeTouchEvent(200, 300, { identifier: 2 }));
    h.onPanResponderGrant(
      makeTouchEvent(200, 300, { identifier: 2 }),
      makeGestureState(0, 0)
    );
    h.onPanResponderMove(
      makeTouchEvent(210, 305, { identifier: 2 }),
      makeGestureState(10, 5)
    );
    h.onPanResponderRelease(noCoordsEvent, makeGestureState(-5, 60));
    expect(calls[1]).toEqual({ dir: 'down', dx: -5, dy: 60 });
  });

  test('WordPopupModal relaxed thresholds classify arcs cleanly', () => {
    const wordPopupThresholds: SwipeThresholds = {
      hThreshold: 28,
      upThreshold: 40,
      downThreshold: 40,
      dominanceRatio: 1.05,
      vDominanceRatio: 1.15,
      maxCrossAxisForVertical: 80,
    };

    expect(classifySwipe(15, -45, wordPopupThresholds)).toBe('up');
    expect(classifySwipe(12, 44, wordPopupThresholds)).toBe('down');
    expect(classifySwipe(-32, -20, wordPopupThresholds)).toBe('left');
    expect(classifySwipe(32, -20, wordPopupThresholds)).toBe('right');
  });

  test('SentenceAnalysisModal relaxed thresholds allow easy downward close and disable swipe-up', () => {
    const sentenceRelaxedThresholds: SwipeThresholds = {
      hThreshold: 26,
      downThreshold: 38,
      upThreshold: Number.POSITIVE_INFINITY,
      dominanceRatio: 1.0,
      vDominanceRatio: 1.15,
      maxCrossAxisForVertical: 85,
    };

    expect(classifySwipe(18, 42, sentenceRelaxedThresholds)).toBe('down');
    expect(classifySwipe(0, -180, sentenceRelaxedThresholds)).toBeNull();
  });
});

// ============================================================
// B. Reader Scroll-Header Anti-Oscillation Suite
// ============================================================

describe('B. Reader Scroll-Header Anti-Oscillation Suite', () => {
  test('font-size change reflow storm causes 0 oscillations with non-drag and during freezeLayout', () => {
    const stormYs = [1200, 1350, 1180, 1310];
    let state = createScrollHeaderState(true, 1200);
    let flips = 0;

    // 50 rapid alternating events with isUserDragging = false
    for (let i = 0; i < 50; i++) {
      const prev = state.visible;
      state = stepScrollHeader(state, {
        y: stormYs[i % stormYs.length],
        now: 1000 + i * 16,
      });
      if (state.visible !== prev) flips++;
    }
    expect(flips).toBe(0);
    expect(state.visible).toBe(true);

    // Same storm during freezeLayout(now, 650), even with dragging true
    state = freezeLayout(state, 2000, 650);
    state = beginDrag(state, 2010);
    for (let i = 0; i < 50; i++) {
      const now = 2010 + i * 10; // spans 2010..2500 (< 2650 freezeUntil)
      const prev = state.visible;
      state = stepScrollHeader(state, {
        y: stormYs[i % stormYs.length],
        now,
      });
      if (state.visible !== prev) flips++;
    }
    expect(flips).toBe(0);
    expect(state.visible).toBe(true);
  });

  test('touch-tap synthetic bounce (non-drag dy = -25 then +35) produces 0 flips', () => {
    let state = createScrollHeaderState(true, 500);
    state = stepScrollHeader(state, { y: 475, now: 1000 });
    expect(state.visible).toBe(true);
    state = stepScrollHeader(state, { y: 510, now: 1020 });
    expect(state.visible).toBe(true);
    expect(state.accumDelta).toBe(0);

    // Same when header starts hidden
    let hidden = createScrollHeaderState(false, 500);
    hidden = stepScrollHeader(hidden, { y: 475, now: 1000 });
    expect(hidden.visible).toBe(false);
    hidden = stepScrollHeader(hidden, { y: 510, now: 1020 });
    expect(hidden.visible).toBe(false);
  });

  test('huge single-frame layout jump while dragging (+300 or -400) is ignored', () => {
    let state = beginDrag(createScrollHeaderState(true, 500));
    state = stepScrollHeader(state, { y: 800, now: 1000 }); // +300
    expect(state.visible).toBe(true);
    expect(state.accumDelta).toBe(0);

    state = { ...state, visible: false, lastY: 800 };
    state = stepScrollHeader(state, { y: 400, now: 1016 }); // -400
    expect(state.visible).toBe(false);
    expect(state.accumDelta).toBe(0);
  });

  test('dragging while frozen produces 0 flips until now >= freezeUntil', () => {
    let state = createScrollHeaderState(true, 100);
    state = freezeLayout(state, 1000, 650); // freezeUntil = 1650
    state = beginDrag(state, 1000);

    for (let i = 1; i <= 6; i++) {
      state = stepScrollHeader(state, { y: 100 + i * 20, now: 1000 + i * 100 }); // max now = 1600
      expect(state.visible).toBe(true);
    }

    // At now = 1650 (freeze ended), smooth scroll down hides header
    state = stepScrollHeader(state, { y: 240, now: 1650 });
    state = stepScrollHeader(state, { y: 260, now: 1666 });
    expect(state.visible).toBe(false);
  });

  test('normal drag down hides once, drag up shows once, drag to top (y <= 24) shows header', () => {
    let state = createScrollHeaderState(true, 50);
    state = beginDrag(state, 1000);

    let hides = 0;
    let shows = 0;
    // Smooth dy = +10 x 5 past y > 64 (60, 70, 80, 90, 100)
    for (let i = 1; i <= 5; i++) {
      const prev = state.visible;
      state = stepScrollHeader(state, { y: 50 + i * 10, now: 1000 + i * 16 });
      if (prev && !state.visible) hides++;
      if (!prev && state.visible) shows++;
    }
    expect(hides).toBe(1);
    expect(shows).toBe(0);
    expect(state.visible).toBe(false);

    // Smooth dy = -10 x 3 (90, 80, 70) -> total -30 >= 24 shows header once
    for (let i = 1; i <= 3; i++) {
      const prev = state.visible;
      state = stepScrollHeader(state, { y: 100 - i * 10, now: 1100 + i * 16 });
      if (prev && !state.visible) hides++;
      if (!prev && state.visible) shows++;
    }
    expect(hides).toBe(1);
    expect(shows).toBe(1);
    expect(state.visible).toBe(true);

    // Force hidden at y = 30 and drag back to y <= 24 -> shows immediately
    state = { ...endDrag(state), visible: false, lastY: 30 };
    state = beginDrag(state, 1300);
    state = stepScrollHeader(state, { y: 20, now: 1316 });
    expect(state.visible).toBe(true);
  });

  test('direction reversal mid-drag resets accumulator (+25, -10, +25 does NOT hide prematurely)', () => {
    let state = beginDrag(createScrollHeaderState(true, 100));
    state = stepScrollHeader(state, { y: 125, now: 1000 }); // +25
    expect(state.visible).toBe(true);
    expect(state.accumDelta).toBe(25);

    state = stepScrollHeader(state, { y: 115, now: 1016 }); // -10 resets accum to -10
    expect(state.visible).toBe(true);
    expect(state.accumDelta).toBe(-10);

    state = stepScrollHeader(state, { y: 140, now: 1032 }); // +25 resets accum to +25 (< 36)
    expect(state.visible).toBe(true);
    expect(state.accumDelta).toBe(25);

    // One more +15 crosses threshold (25 + 15 = 40 >= 36)
    state = stepScrollHeader(state, { y: 155, now: 1048 });
    expect(state.visible).toBe(false);
  });
});

// ============================================================
// C. Interactive Title Tokenizer Suite
// ============================================================

describe('C. Interactive Title Tokenizer Suite', () => {
  test('buildTitleSentence is exported from core barrel index.ts', () => {
    expect(buildTitleSentenceFromIndex).toBe(buildTitleSentence);
  });

  test('Japanese title with Kanji + Kana + Katakana + punctuation + numbers preserves vocab metadata', () => {
    const vocabLookup = new Map<string, VocabEntry>([
      [
        'ja:東京',
        {
          lemma: '東京',
          language: 'ja',
          reading: 'とうきょう',
          simplified: null,
          traditional: null,
          han_viet: 'Đông Kinh',
          level: 'N5',
          pos: 'noun',
          meanings_vi: ['Tokyo'],
          meanings_en: ['Tokyo'],
        },
      ],
      [
        'ja:技術',
        {
          lemma: '技術',
          language: 'ja',
          reading: 'ぎじゅつ',
          simplified: null,
          traditional: null,
          han_viet: 'kỹ thuật',
          level: 'N3',
          pos: 'noun',
          meanings_vi: ['kỹ thuật', 'công nghệ'],
          meanings_en: ['technology'],
        },
      ],
    ]);

    const article = makeSampleArticle({
      title: '東京で新しいAI技術が2026年に発表。',
      paragraphs: [
        {
          index: 0,
          text: '発表を行う。',
          translation_vi: 'Thực hiện công bố.',
          sentences: [
            {
              index: 0,
              text: '発表を行う。',
              translation_vi: 'Thực hiện công bố.',
              tokens: [
                {
                  s: '発表',
                  l: '発表',
                  r: 'はっぴょう',
                  p: false,
                  lvl: 'N3',
                  vid: 'ja:発表',
                },
              ],
            },
          ],
        },
      ],
    });

    const sent = buildTitleSentence(article, vocabLookup);
    expect(sent.index).toBe(-1);
    expect(sent.tokens.map((t) => t.s).join('')).toBe(article.title);

    const tokyo = sent.tokens.find((t) => t.s === '東京');
    expect(tokyo).toMatchObject({ vid: 'ja:東京', r: 'とうきょう', lvl: 'N5', p: false });

    const tech = sent.tokens.find((t) => t.s === '技術');
    expect(tech).toMatchObject({ vid: 'ja:技術', r: 'ぎじゅつ', lvl: 'N3', p: false });

    const announce = sent.tokens.find((t) => t.s === '発表');
    expect(announce).toMatchObject({ vid: 'ja:発表', r: 'はっぴょう', lvl: 'N3', p: false });

    const ai = sent.tokens.find((t) => t.s === 'AI');
    expect(ai?.p).toBe(true);
    const year = sent.tokens.find((t) => t.s === '2026');
    expect(year?.p).toBe(true);
    const period = sent.tokens.find((t) => t.s === '。');
    expect(period?.p).toBe(true);
  });

  test('Japanese greedy lookahead stops so known compounds are not swallowed into preceding runs', () => {
    const vocabLookup = new Map<string, VocabEntry>([
      [
        'ja:経済対策',
        {
          lemma: '経済対策',
          language: 'ja',
          reading: 'けいざいたいさく',
          simplified: null,
          traditional: null,
          han_viet: 'kinh tế đối sách',
          level: 'N2',
          pos: 'noun',
          meanings_vi: ['chính sách kinh tế'],
          meanings_en: ['economic measures'],
        },
      ],
      [
        'ja:発表',
        {
          lemma: '発表',
          language: 'ja',
          reading: 'はっぴょう',
          simplified: null,
          traditional: null,
          han_viet: 'phát biểu',
          level: 'N3',
          pos: 'noun',
          meanings_vi: ['công bố'],
          meanings_en: ['announcement'],
        },
      ],
    ]);

    const article = makeSampleArticle({
      title: '新経済対策をすみやかに発表',
    });

    const sent = buildTitleSentence(article, vocabLookup);
    const compound = sent.tokens.find((t) => t.s === '経済対策');
    expect(compound).toMatchObject({
      vid: 'ja:経済対策',
      r: 'けいざいたいさく',
      lvl: 'N2',
      p: false,
    });
    expect(sent.tokens.some((t) => t.s === '新')).toBe(true);
    expect(sent.tokens.find((t) => t.s === '発表')).toMatchObject({
      vid: 'ja:発表',
      lvl: 'N3',
    });
    expect(sent.tokens.map((t) => t.s).join('')).toBe(article.title);
  });

  test('Chinese Simplified & Traditional titles use longest-match vocab before single-char fallback', () => {
    const vocabLookup = new Map<string, VocabEntry>([
      [
        'zh:人工智能',
        {
          lemma: '人工智能',
          language: 'zh',
          reading: 'rén gōng zhì néng',
          simplified: '人工智能',
          traditional: '人工智能',
          han_viet: 'nhân công trí năng',
          level: 'HSK5',
          pos: 'noun',
          meanings_vi: ['trí tuệ nhân tạo'],
          meanings_en: ['artificial intelligence'],
        },
      ],
      [
        'zh:发展',
        {
          lemma: '发展',
          language: 'zh',
          reading: 'fā zhǎn',
          simplified: '发展',
          traditional: '發展',
          han_viet: 'phát triển',
          level: 'HSK3',
          pos: 'verb',
          meanings_vi: ['phát triển'],
          meanings_en: ['develop'],
        },
      ],
      [
        'zh:人',
        {
          lemma: '人',
          language: 'zh',
          reading: 'rén',
          simplified: '人',
          traditional: '人',
          han_viet: 'nhân',
          level: 'HSK1',
          pos: 'noun',
          meanings_vi: ['người'],
          meanings_en: ['person'],
        },
      ],
    ]);

    const hansArticle = makeSampleArticle({
      language: 'zh',
      script: 'zh-Hans',
      title: '人工智能发展迅速！',
    });
    const hansSent = buildTitleSentence(hansArticle, vocabLookup);
    expect(hansSent.tokens.map((t) => t.s)).toEqual([
      '人工智能',
      '发展',
      '迅',
      '速',
      '！',
    ]);
    expect(hansSent.tokens[0]).toMatchObject({ vid: 'zh:人工智能', lvl: 'HSK5' });
    expect(hansSent.tokens[1]).toMatchObject({ vid: 'zh:发展', lvl: 'HSK3' });
    expect(hansSent.tokens[2]).toMatchObject({ vid: 'zh:迅', p: false });
    expect(hansSent.tokens[4].p).toBe(true);

    const hantArticle = makeSampleArticle({
      language: 'zh',
      script: 'zh-Hant',
      title: '人工智能發展迅速！',
    });
    const hantSent = buildTitleSentence(hantArticle, vocabLookup);
    expect(hantSent.tokens.map((t) => t.s)).toEqual([
      '人工智能',
      '發展',
      '迅',
      '速',
      '！',
    ]);
    expect(hantSent.tokens[1]).toMatchObject({
      vid: 'zh:发展',
      r: 'fā zhǎn',
      lvl: 'HSK3',
    });
    expect(hantSent.tokens[4].p).toBe(true);
  });

  test('empty and whitespace-only titles return empty token arrays safely', () => {
    for (const title of ['', '   \t\n  ']) {
      const sent = buildTitleSentence(makeSampleArticle({ title }));
      expect(sent).toEqual({
        index: -1,
        text: title,
        translation_vi: 'Tiêu đề mẫu',
        tokens: [],
      });
    }
  });
});

// ============================================================
// D. Repository paragraph_count + 120-Date News Filtering Suite
// ============================================================

describe('D. Repository paragraph_count + 120-Date News Filtering Suite', () => {
  let db: InMemoryDatabaseAdapter;
  let repo: AppRepository;

  beforeEach(async () => {
    db = await InMemoryDatabaseAdapter.create();
    repo = new AppRepository(db);
    await repo.initialize();
  });

  afterEach(() => {
    db.close();
  });

  test('getArticleSummaries returns empty paragraphs and accurate paragraph_count for 0, 1, and 12 paragraphs', async () => {
    const pack: ContentPack = {
      schema_version: 1,
      pack_id: 'pack_para_counts',
      generated_at: '2026-12-20T00:00:00Z',
      articles: [
        makeSampleArticle({
          id: 'p0',
          published_at: '2026-12-20T10:00:00Z',
          paragraphs: makeParagraphs(0),
        }),
        makeSampleArticle({
          id: 'p1',
          published_at: '2026-12-20T11:00:00Z',
          paragraphs: makeParagraphs(1),
        }),
        makeSampleArticle({
          id: 'p12',
          published_at: '2026-12-20T12:00:00Z',
          paragraphs: makeParagraphs(12),
        }),
      ],
      vocab: {},
    };

    await repo.upsertContentPack(pack);
    const summaries = await repo.getArticleSummaries();
    const byId = new Map(summaries.map((a) => [a.id, a]));

    expect(byId.get('p0')?.paragraphs).toEqual([]);
    expect(byId.get('p0')?.paragraph_count).toBe(0);

    expect(byId.get('p1')?.paragraphs).toEqual([]);
    expect(byId.get('p1')?.paragraph_count).toBe(1);

    expect(byId.get('p12')?.paragraphs).toEqual([]);
    expect(byId.get('p12')?.paragraph_count).toBe(12);
  });

  test('backfill migration restores paragraph_count from paragraphs_json when stale row has 0', async () => {
    await repo.upsertContentPack({
      schema_version: 1,
      pack_id: 'pack_backfill',
      generated_at: '2026-12-20T00:00:00Z',
      articles: [
        makeSampleArticle({
          id: 'stale_5',
          paragraphs: makeParagraphs(5),
        }),
      ],
      vocab: {},
    });

    await db.runAsync('UPDATE articles SET paragraph_count = 0 WHERE id = ?', [
      'stale_5',
    ]);
    const before = await repo.getArticleSummaries();
    expect(before[0].paragraph_count).toBe(0);

    await repo.initialize();

    const after = await repo.getArticleSummaries();
    expect(after[0].paragraphs).toEqual([]);
    expect(after[0].paragraph_count).toBe(5);
  });

  test('120 distinct news dates are returned sorted DESC with exact combined filters', async () => {
    const baseUtc = Date.UTC(2026, 11, 24); // 2026-12-24
    const expectedDates: string[] = [];
    const articles: Article[] = [];
    const configs = [
      { lang: 'ja' as const, script: 'ja' as const, sourceId: 'asahi' },
      { lang: 'zh' as const, script: 'zh-Hans' as const, sourceId: 'thepaper' },
      { lang: 'zh' as const, script: 'zh-Hant' as const, sourceId: 'udn' },
    ];

    for (let i = 0; i < 120; i++) {
      const dateStr = new Date(baseUtc - i * 86_400_000)
        .toISOString()
        .slice(0, 10);
      expectedDates.push(dateStr);
      const cfg = configs[i % configs.length];
      articles.push(
        makeSampleArticle({
          id: `news_${i}`,
          language: cfg.lang,
          script: cfg.script,
          source_id: cfg.sourceId,
          source_name: cfg.sourceId,
          published_at: `${dateStr}T08:00:00Z`,
          paragraphs: makeParagraphs(2, cfg.lang),
        })
      );
    }

    // Add a second article on date index 42 with a different script/source for combined filter precision
    const targetDate = expectedDates[42]; // 42 % 3 === 0 -> asahi/ja
    articles.push(
      makeSampleArticle({
        id: 'news_42_udn_read',
        language: 'zh',
        script: 'zh-Hant',
        source_id: 'udn',
        source_name: 'udn',
        published_at: `${targetDate}T12:00:00Z`,
        paragraphs: makeParagraphs(3, 'zh'),
      })
    );
    articles.push(
      makeSampleArticle({
        id: 'news_42_udn_unread',
        language: 'zh',
        script: 'zh-Hant',
        source_id: 'udn',
        source_name: 'udn',
        published_at: `${targetDate}T13:00:00Z`,
        paragraphs: makeParagraphs(1, 'zh'),
      })
    );

    await repo.upsertContentPack({
      schema_version: 1,
      pack_id: 'pack_120_dates',
      generated_at: '2026-12-24T00:00:00Z',
      articles,
      vocab: {},
    });

    await repo.setArticleRead('news_42_udn_read', true);

    const availableDates = await repo.getAvailableArticleDates();
    expect(availableDates).toHaveLength(120);
    expect(availableDates).toEqual(expectedDates);

    const filteredRead = await repo.getArticleSummaries({
      script: 'zh-Hant',
      sourceId: 'udn',
      date: targetDate,
      readStatus: 'read',
    });
    expect(filteredRead.map((a) => a.id)).toEqual(['news_42_udn_read']);
    expect(filteredRead[0].paragraph_count).toBe(3);
    expect(filteredRead[0].paragraphs).toEqual([]);

    const filteredUnread = await repo.getArticleSummaries({
      script: 'zh-Hant',
      sourceId: 'udn',
      date: targetDate,
      readStatus: 'unread',
    });
    expect(filteredUnread.map((a) => a.id)).toEqual(['news_42_udn_unread']);
    expect(filteredUnread[0].paragraph_count).toBe(1);
  });

  test('book chapter upsert persists accurate paragraph_count and excludes chapters from news queries', async () => {
    await repo.upsertContentPack({
      schema_version: 1,
      pack_id: 'pack_news_only',
      generated_at: '2026-12-20T00:00:00Z',
      articles: [
        makeSampleArticle({
          id: 'news_1',
          published_at: '2026-12-20T09:00:00Z',
          paragraphs: makeParagraphs(2),
        }),
      ],
      vocab: {},
    });

    const bookPack: BookPack = {
      schema_version: 1,
      pack_type: 'book',
      generated_at: '2026-12-21T00:00:00Z',
      book: {
        id: 'book_test',
        title: 'Test Book',
        author: 'Author',
        language: 'ja',
        script: 'ja',
        description: 'Desc',
        chapter_count: 2,
        created_at: '2026-12-21T00:00:00Z',
      },
      chapters: [
        makeSampleArticle({
          id: 'ch_1',
          published_at: '2026-12-21T09:00:00Z',
          chapter_index: 1,
          paragraphs: makeParagraphs(7),
        }),
        makeSampleArticle({
          id: 'ch_2',
          published_at: '2026-12-22T09:00:00Z',
          chapter_index: 2,
          paragraphs: makeParagraphs(0),
        }),
      ],
      vocab: {},
    };

    await repo.upsertBookPack(bookPack);

    const chapterSummaries = await repo.getBookChapterSummaries('book_test');
    expect(chapterSummaries.map((c) => c.id)).toEqual(['ch_1', 'ch_2']);
    expect(chapterSummaries[0].paragraphs).toEqual([]);
    expect(chapterSummaries[0].paragraph_count).toBe(7);
    expect(chapterSummaries[1].paragraphs).toEqual([]);
    expect(chapterSummaries[1].paragraph_count).toBe(0);

    // Excluded from news summaries & available dates
    const newsSummaries = await repo.getArticleSummaries();
    expect(newsSummaries.map((a) => a.id)).toEqual(['news_1']);

    const newsDates = await repo.getAvailableArticleDates();
    expect(newsDates).toEqual(['2026-12-20']);
  });
});

// ============================================================
// E. Token Navigation Highlight Filtering Suite
// ============================================================

describe('E. Token Navigation Highlight Filtering Suite', () => {
  test('isTokenHighlighted and findAdjacentInteractiveToken are exported from core barrel index.ts', () => {
    expect(isTokenHighlightedFromIndex).toBe(isTokenHighlighted);
    expect(findAdjacentInteractiveTokenFromIndex).toBe(
      findAdjacentInteractiveToken
    );
  });

  test('highlightMode = level with only HSK3 + HSK4 enabled skips all other words across title and body', () => {
    const hiddenLevels = new Set([
      'HSK1',
      'HSK2',
      'HSK5',
      'HSK6',
      'HSK7-9',
      'other',
    ]);

    const titleSentence: Sentence = {
      index: -1,
      text: '我们发展人工智能。',
      translation_vi: 'Chúng tôi phát triển AI.',
      tokens: [
        { s: '我们', l: '我们', r: 'wǒ men', p: false, lvl: 'HSK1', vid: 'zh:我们' },
        { s: '发展', l: '发展', r: 'fā zhǎn', p: false, lvl: 'HSK3', vid: 'zh:发展' },
        { s: '人工智能', l: '人工智能', r: 'rén gōng zhì néng', p: false, lvl: 'HSK5', vid: 'zh:人工智能' },
        { s: '。', l: '。', r: '', p: true, lvl: null, vid: null },
      ],
    };

    const paragraphs: Paragraph[] = [
      {
        index: 0,
        text: '经济变化很快。',
        translation_vi: 'Kinh tế thay đổi rất nhanh.',
        sentences: [
          {
            index: 0,
            text: '经济变化很快。',
            translation_vi: 'Kinh tế thay đổi rất nhanh.',
            tokens: [
              { s: '经济', l: '经济', r: 'jīng jì', p: false, lvl: 'HSK4', vid: 'zh:经济' },
              { s: '很', l: '很', r: 'hěn', p: false, lvl: 'HSK1', vid: 'zh:很' },
              { s: '。', l: '。', r: '', p: true, lvl: null, vid: null },
              { s: '专有名词', l: '专有名词', r: '', p: false, lvl: null, vid: null },
              { s: '变化', l: '变化', r: 'biàn huà', p: false, lvl: 'HSK3', vid: 'zh:变化' },
            ],
          },
        ],
      },
      {
        index: 1,
        text: '专家研究。',
        translation_vi: 'Chuyên gia nghiên cứu.',
        sentences: [
          {
            index: 0,
            text: '专家研究。',
            translation_vi: 'Chuyên gia nghiên cứu.',
            tokens: [
              { s: '专家', l: '专家', r: 'zhuān jiā', p: false, lvl: 'HSK6', vid: 'zh:专家' },
              { s: '研究', l: '研究', r: 'yán jiū', p: false, lvl: 'HSK4', vid: 'zh:研究' },
              { s: '。', l: '。', r: '', p: true, lvl: null, vid: null },
            ],
          },
        ],
      },
    ];

    const filter = (tok: Sentence['tokens'][number]) =>
      isTokenHighlighted(tok, 'level', hiddenLevels);

    // Direct isTokenHighlighted checks
    expect(filter(titleSentence.tokens[0])).toBe(false); // HSK1
    expect(filter(titleSentence.tokens[1])).toBe(true); // HSK3
    expect(filter(titleSentence.tokens[2])).toBe(false); // HSK5
    expect(filter(titleSentence.tokens[3])).toBe(false); // punctuation
    expect(filter(paragraphs[0].sentences[0].tokens[3])).toBe(false); // non-level CJK ('other')

    // Forward walk from start of title: 发展 (title) -> 经济 (p0) -> 变化 (p0) -> 研究 (p1) -> null
    const visitedForward: string[] = [];
    let cur = findAdjacentInteractiveToken(
      paragraphs,
      { paraListIdx: -1, sentIdx: 0, tokIdx: 0, tokenKey: 'title:0' },
      1,
      titleSentence,
      filter
    );
    expect(cur?.pos.tokenKey).toBe('title:1');
    while (cur) {
      visitedForward.push(cur.token.s);
      cur = findAdjacentInteractiveToken(
        paragraphs,
        cur.pos,
        1,
        titleSentence,
        filter
      );
    }
    expect(visitedForward).toEqual(['发展', '经济', '变化', '研究']);

    // Backward walk from 研究 (p1:0:1) crosses back into body and title
    const visitedBackward: string[] = [];
    let prev = findAdjacentInteractiveToken(
      paragraphs,
      { paraListIdx: 1, sentIdx: 0, tokIdx: 1, tokenKey: '1:0:1' },
      -1,
      titleSentence,
      filter
    );
    while (prev) {
      visitedBackward.push(prev.token.s);
      prev = findAdjacentInteractiveToken(
        paragraphs,
        prev.pos,
        -1,
        titleSentence,
        filter
      );
    }
    expect(visitedBackward).toEqual(['变化', '经济', '发展']);
  });

  test('highlightMode = off visits all interactive words and skips punctuation', () => {
    const hiddenLevels = new Set(['HSK1', 'HSK2', 'HSK3', 'HSK4', 'HSK5', 'HSK6', 'HSK7-9', 'other']);
    const titleSentence: Sentence = {
      index: -1,
      text: '你好，世界！',
      translation_vi: 'Xin chào thế giới!',
      tokens: [
        { s: '你好', l: '你好', r: 'nǐ hǎo', p: false, lvl: 'HSK1', vid: null },
        { s: '，', l: '，', r: '', p: true, lvl: null, vid: null },
        { s: '世界', l: '世界', r: 'shì jiè', p: false, lvl: 'HSK2', vid: null },
        { s: '！', l: '！', r: '', p: true, lvl: null, vid: null },
      ],
    };
    const paragraphs: Paragraph[] = [
      {
        index: 0,
        text: '测试。',
        translation_vi: 'Kiểm tra.',
        sentences: [
          {
            index: 0,
            text: '测试。',
            translation_vi: 'Kiểm tra.',
            tokens: [
              { s: ' ', l: ' ', r: '', p: false, lvl: null, vid: null },
              { s: '测试', l: '测试', r: 'cè shì', p: false, lvl: 'HSK5', vid: null },
              { s: '。', l: '。', r: '', p: true, lvl: null, vid: null },
            ],
          },
        ],
      },
    ];

    const filter = (tok: Sentence['tokens'][number]) =>
      isTokenHighlighted(tok, 'off', hiddenLevels);

    const forward: string[] = [];
    let cur = findAdjacentInteractiveToken(
      paragraphs,
      { paraListIdx: -1, sentIdx: 0, tokIdx: -1, tokenKey: 'title:-1' },
      1,
      titleSentence,
      filter
    );
    while (cur) {
      forward.push(cur.token.s);
      cur = findAdjacentInteractiveToken(
        paragraphs,
        cur.pos,
        1,
        titleSentence,
        filter
      );
    }
    expect(forward).toEqual(['你好', '世界', '测试']);
  });
});

// ============================================================
// F. StudyTapConfig Persistence Suite
// ============================================================

describe('F. StudyTapConfig Persistence Suite', () => {
  let db: InMemoryDatabaseAdapter;
  let repo: AppRepository;

  beforeEach(async () => {
    db = await InMemoryDatabaseAdapter.create();
    repo = new AppRepository(db);
    await repo.initialize();
  });

  afterEach(() => {
    db.close();
  });

  test('getSettings() defaults match DEFAULT_STUDY_TAP_CONFIG', async () => {
    const settings = await repo.getSettings();
    expect(settings.studyTapConfig).toEqual(DEFAULT_STUDY_TAP_CONFIG);
  });

  test('updateSettings() roundtrips custom StudyTapConfig', async () => {
    const custom: StudyTapConfig = {
      tapFrontToReveal: false,
      tapBackEnabled: true,
      backTapLeft: 'hard',
      backTapCenter: 'speak',
      backTapRight: 'good',
    };
    const updated = await repo.updateSettings({ studyTapConfig: custom });
    expect(updated.studyTapConfig).toEqual(custom);

    const reloaded = await repo.getSettings();
    expect(reloaded.studyTapConfig).toEqual(custom);
  });

  test('corrupt, non-object, and partial JSON fall back safely to DEFAULT_STUDY_TAP_CONFIG', async () => {
    // Corrupt JSON
    await db.runAsync(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      ['studyTapConfig', '{corrupt-json']
    );
    expect((await repo.getSettings()).studyTapConfig).toEqual(
      DEFAULT_STUDY_TAP_CONFIG
    );

    // Array / non-object JSON
    await db.runAsync(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      ['studyTapConfig', '["reveal","good"]']
    );
    expect((await repo.getSettings()).studyTapConfig).toEqual(
      DEFAULT_STUDY_TAP_CONFIG
    );

    // Partial + invalid action + wrong types
    await db.runAsync(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      [
        'studyTapConfig',
        JSON.stringify({
          tapFrontToReveal: false,
          tapBackEnabled: 'yes',
          backTapLeft: 'invalid_action',
          backTapCenter: 'hard',
        }),
      ]
    );
    expect((await repo.getSettings()).studyTapConfig).toEqual({
      tapFrontToReveal: false,
      tapBackEnabled: DEFAULT_STUDY_TAP_CONFIG.tapBackEnabled,
      backTapLeft: DEFAULT_STUDY_TAP_CONFIG.backTapLeft,
      backTapCenter: 'hard',
      backTapRight: DEFAULT_STUDY_TAP_CONFIG.backTapRight,
    });
  });
});
