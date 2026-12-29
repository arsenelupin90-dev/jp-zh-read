import {
  clampTtsRate,
  getVoiceLanguage,
  resolveBestVoiceLanguage,
  SentenceTTSPlayer,
} from '../tts/ttsService';

describe('TTS Service', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.dontMock('expo-speech');
    jest.resetModules();
    jest.restoreAllMocks();
  });

  test('maps scripts and languages to native TTS locale tags', () => {
    expect(getVoiceLanguage('ja')).toBe('ja-JP');
    expect(getVoiceLanguage('zh')).toBe('zh-CN');
    expect(getVoiceLanguage('zh-Hans')).toBe('zh-CN');
    expect(getVoiceLanguage('zh-Hant')).toBe('zh-TW');
  });

  test('clamps speech rate to [0.5, 2.0]', () => {
    expect(clampTtsRate(0.1)).toBe(0.5);
    expect(clampTtsRate(1.0)).toBe(1.0);
    expect(clampTtsRate(2.0)).toBe(2.0);
    expect(clampTtsRate(2.5)).toBe(2.0);
    expect(clampTtsRate(Number.NaN)).toBe(0.9);
  });

  test('resolveBestVoiceLanguage handles exact match, underscore normalization, regional fallback, base fallback, and empty list', () => {
    // Exact match
    expect(
      resolveBestVoiceLanguage('zh-TW', [
        { language: 'zh-CN' },
        { language: 'zh-TW' },
      ])
    ).toBe('zh-TW');

    // Underscore normalization (exact & fallback)
    expect(
      resolveBestVoiceLanguage('ja-JP', [{ language: 'ja_JP' }])
    ).toBe('ja-JP');
    expect(
      resolveBestVoiceLanguage('zh-TW', [{ language: 'zh_CN' }])
    ).toBe('zh-CN');

    // Regional fallback
    expect(
      resolveBestVoiceLanguage('zh-TW', [{ language: 'zh-CN' }])
    ).toBe('zh-CN');

    // Base language fallback
    expect(
      resolveBestVoiceLanguage('ja-JP', [{ language: 'ja' }])
    ).toBe('ja');

    // Empty list returns requestedTag
    expect(resolveBestVoiceLanguage('zh-TW', [])).toBe('zh-TW');
    expect(resolveBestVoiceLanguage('ja-JP', [])).toBe('ja-JP');
  });

  test('warmUpTts is a safe no-op when expo-speech is missing or throws, and caches non-empty voice list when available', async () => {
    // Case 1: expo-speech missing
    jest.resetModules();
    jest.doMock('expo-speech', () => {
      throw new Error('Cannot find module expo-speech');
    });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const missingMod = require('../tts/ttsService') as typeof import('../tts/ttsService');
    await expect(missingMod.warmUpTts()).resolves.toBeUndefined();

    // Case 2: getAvailableVoicesAsync throws/rejects
    jest.resetModules();
    jest.doMock('expo-speech', () => ({
      speak: jest.fn(),
      stop: jest.fn(() => Promise.resolve()),
      getAvailableVoicesAsync: jest.fn(() =>
        Promise.reject(new Error('TTS engine unavailable'))
      ),
    }));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const throwingMod = require('../tts/ttsService') as typeof import('../tts/ttsService');
    await expect(throwingMod.warmUpTts()).resolves.toBeUndefined();

    // Case 3: caches non-empty voice list and reuses it in speakWord
    const getVoicesMock = jest.fn(() =>
      Promise.resolve([{ language: 'zh_CN', identifier: 'zh-cn-1' }])
    );
    const speakMock = jest.fn((_text: string, opts?: { onDone?: () => void }) => {
      opts?.onDone?.();
    });
    const isSpeakingMock = jest.fn(() => Promise.resolve(false));
    jest.resetModules();
    jest.doMock('expo-speech', () => ({
      speak: speakMock,
      stop: jest.fn(() => Promise.resolve()),
      isSpeakingAsync: isSpeakingMock,
      getAvailableVoicesAsync: getVoicesMock,
    }));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const cachedMod = require('../tts/ttsService') as typeof import('../tts/ttsService');

    await cachedMod.warmUpTts();
    expect(getVoicesMock).toHaveBeenCalledTimes(1);

    await cachedMod.speakWord('你好', 'zh-Hant', 1.0);
    // Reused cached voice list (did not re-fetch) and resolved zh-TW -> zh-CN
    expect(getVoicesMock).toHaveBeenCalledTimes(1);
    expect(speakMock).toHaveBeenCalledWith(
      '你好',
      expect.objectContaining({ language: 'zh-CN', rate: 1.0 })
    );
  });

  test('speakWord performs cold-start 1x retry when onStart does not fire within 1200ms', async () => {
    jest.useFakeTimers();
    try {
      const capturedOpts: Array<{
        onStart?: () => void;
        onDone?: () => void;
      }> = [];
      const speakMock = jest.fn(
        (
          _text: string,
          opts?: { onStart?: () => void; onDone?: () => void }
        ) => {
          capturedOpts.push(opts ?? {});
        }
      );
      const getVoicesMock = jest.fn(() =>
        Promise.resolve([{ language: 'ja-JP' }])
      );
      const isSpeakingMock = jest.fn(() => Promise.resolve(false));
      const stopMock = jest.fn(() => Promise.resolve());

      jest.resetModules();
      jest.doMock('expo-speech', () => ({
        speak: speakMock,
        stop: stopMock,
        isSpeakingAsync: isSpeakingMock,
        getAvailableVoicesAsync: getVoicesMock,
      }));
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const iso = require('../tts/ttsService') as typeof import('../tts/ttsService');

      const flushMicrotasks = async (count = 8) => {
        for (let i = 0; i < count; i++) {
          await Promise.resolve();
        }
      };

      const speakPromise = iso.speakWord('東京', 'ja', 1.0);
      await flushMicrotasks();

      expect(speakMock).toHaveBeenCalledTimes(1);

      // Still before 1200ms watchdog -> no retry yet
      jest.advanceTimersByTime(1199);
      await flushMicrotasks();
      expect(speakMock).toHaveBeenCalledTimes(1);

      // At 1200ms -> 1x retry fires
      jest.advanceTimersByTime(1);
      await flushMicrotasks();
      expect(speakMock).toHaveBeenCalledTimes(2);

      // Further time before safety timeout does NOT trigger a 2nd retry
      jest.advanceTimersByTime(4000);
      await flushMicrotasks();
      expect(speakMock).toHaveBeenCalledTimes(2);

      // Completing the retried utterance resolves cleanly with zero open timers
      capturedOpts[1].onStart?.();
      capturedOpts[1].onDone?.();
      await speakPromise;
    } finally {
      jest.useRealTimers();
    }
  });

  test('stopSpeech only calls speech.stop() when isSpeakingAsync() resolves true', async () => {
    jest.useFakeTimers();
    try {
      const stopMock = jest.fn(() => Promise.resolve());
      const isSpeakingMock = jest.fn(() => Promise.resolve(false));

      jest.resetModules();
      jest.doMock('expo-speech', () => ({
        speak: jest.fn(),
        stop: stopMock,
        isSpeakingAsync: isSpeakingMock,
      }));
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const iso = require('../tts/ttsService') as typeof import('../tts/ttsService');

      // Not speaking -> stop() must NOT be called
      await iso.stopSpeech();
      expect(isSpeakingMock).toHaveBeenCalledTimes(1);
      expect(stopMock).not.toHaveBeenCalled();

      // Speaking -> stop() IS called and settles cleanly
      isSpeakingMock.mockResolvedValueOnce(true);
      const stopPromise = iso.stopSpeech();
      await Promise.resolve();
      await Promise.resolve();
      jest.advanceTimersByTime(50);
      await stopPromise;
      expect(isSpeakingMock).toHaveBeenCalledTimes(2);
      expect(stopMock).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  test('SentenceTTSPlayer tracks sentence index on next/prev/jumpTo/stop', () => {
    const player = new SentenceTTSPlayer();
    const seenIndices: number[] = [];

    player.configure(['一文目。', '二文目。', '三文目。'], 'ja', {
      rate: 0.8,
      onSentenceChange: (idx) => seenIndices.push(idx),
    });

    expect(player.getState().totalSentences).toBe(3);
    expect(player.getState().currentIndex).toBe(0);
    expect(player.getState().rate).toBe(0.8);

    player.next();
    expect(player.getState().currentIndex).toBe(1);

    player.next();
    expect(player.getState().currentIndex).toBe(2);

    player.prev();
    expect(player.getState().currentIndex).toBe(1);

    player.jumpTo(0, false);
    expect(player.getState().currentIndex).toBe(0);

    player.setRate(1.25);
    expect(player.getState().rate).toBe(1.25);

    player.stop();
    expect(player.getState().isPlaying).toBe(false);
    expect(player.getState().currentIndex).toBe(0);
    expect(seenIndices).toEqual([1, 2, 1, 0]);
  });

  test('SentenceTTSPlayer.syncVisibleIndex updates index when idle/paused without firing onSentenceChange or interrupting playback', () => {
    const speakMock = jest.fn();
    const stopMock = jest.fn(() => Promise.resolve());

    jest.isolateModules(() => {
      jest.doMock('expo-speech', () => ({
        speak: speakMock,
        stop: stopMock,
      }));
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { SentenceTTSPlayer: IsolatedPlayer } = require('../tts/ttsService') as typeof import('../tts/ttsService');

      const player = new IsolatedPlayer();
      const sentenceChanges: number[] = [];
      const stateChanges: Array<{ currentIndex: number; isPaused: boolean; isPlaying: boolean }> = [];

      // Empty player no-ops
      player.syncVisibleIndex(2);
      expect(player.getState().currentIndex).toBe(0);

      player.configure(['一文目。', '二文目。', '三文目。', '四文目。'], 'ja', {
        onSentenceChange: (idx) => sentenceChanges.push(idx),
        onStateChange: (st) =>
          stateChanges.push({
            currentIndex: st.currentIndex,
            isPaused: st.isPaused,
            isPlaying: st.isPlaying,
          }),
      });
      stopMock.mockClear();
      stateChanges.length = 0;

      // Idle sync updates currentIndex and emits state, no onSentenceChange, no stopSpeech
      player.syncVisibleIndex(2);
      expect(player.getState().currentIndex).toBe(2);
      expect(player.getState().isPaused).toBe(false);
      expect(sentenceChanges).toEqual([]);
      expect(stopMock).not.toHaveBeenCalled();
      expect(stateChanges.length).toBe(1);

      // Same index while not paused -> no-op
      player.syncVisibleIndex(2);
      expect(stateChanges.length).toBe(1);

      // Clamps out-of-range indices
      player.syncVisibleIndex(99);
      expect(player.getState().currentIndex).toBe(3);
      player.syncVisibleIndex(-5);
      expect(player.getState().currentIndex).toBe(0);

      // Sync to 2 then play() starts from 2
      player.syncVisibleIndex(2);
      player.play();
      expect(player.getState().isPlaying).toBe(true);
      expect(player.getState().currentIndex).toBe(2);
      expect(sentenceChanges).toEqual([2]);

      // While playing, syncVisibleIndex is ignored
      const stateCountWhilePlaying = stateChanges.length;
      player.syncVisibleIndex(0);
      expect(player.getState().currentIndex).toBe(2);
      expect(stateChanges.length).toBe(stateCountWhilePlaying);

      // Pause then sync resets isPaused = false and updates index
      player.pause();
      expect(player.getState().isPaused).toBe(true);
      stopMock.mockClear();
      player.syncVisibleIndex(1);
      expect(player.getState().currentIndex).toBe(1);
      expect(player.getState().isPaused).toBe(false);
      expect(sentenceChanges).toEqual([2]);
      expect(stopMock).not.toHaveBeenCalled();
    });
  });

  test('SentenceTTSPlayer repeatAll defaults to false, loops when enabled, and stops when disabled', async () => {
    const speakCalls: Array<{
      text: string;
      opts?: { onStart?: () => void; onDone?: () => void };
    }> = [];

    let IsolatedPlayer!: typeof import('../tts/ttsService').SentenceTTSPlayer;
    jest.isolateModules(() => {
      jest.doMock('expo-speech', () => ({
        speak: jest.fn((text: string, opts?: { onStart?: () => void; onDone?: () => void }) => {
          speakCalls.push({ text, opts });
        }),
        stop: jest.fn(() => Promise.resolve()),
        isSpeakingAsync: jest.fn(() => Promise.resolve(false)),
        getAvailableVoicesAsync: jest.fn(() => Promise.resolve([{ language: 'ja-JP' }])),
      }));
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      IsolatedPlayer = (require('../tts/ttsService') as typeof import('../tts/ttsService')).SentenceTTSPlayer;
    });

    const flush = async (n = 8) => {
      for (let i = 0; i < n; i += 1) await Promise.resolve();
    };

    const player = new IsolatedPlayer();
    const onComplete = jest.fn();
    player.configure(['一。', '二。'], 'ja', { onComplete });

    expect(player.getState().repeatAll).toBe(false);

    // Enable repeatAll via toggleRepeatAll()
    expect(player.toggleRepeatAll()).toBe(true);
    expect(player.getState().repeatAll).toBe(true);

    player.play();
    await flush();
    expect(speakCalls[speakCalls.length - 1].text).toBe('一。');
    speakCalls[speakCalls.length - 1].opts?.onStart?.();
    speakCalls[speakCalls.length - 1].opts?.onDone?.();
    await flush();
    expect(player.getState().currentIndex).toBe(1);
    expect(speakCalls[speakCalls.length - 1].text).toBe('二。');

    // Finishing last sentence loops back to sentence 0 without calling onComplete
    speakCalls[speakCalls.length - 1].opts?.onDone?.();
    await flush();
    expect(player.getState().isPlaying).toBe(true);
    expect(player.getState().currentIndex).toBe(0);
    expect(speakCalls[speakCalls.length - 1].text).toBe('一。');
    expect(onComplete).not.toHaveBeenCalled();

    // Disable repeatAll -> finishing last sentence stops and fires onComplete
    player.setRepeatAll(false);
    expect(player.getState().repeatAll).toBe(false);
    speakCalls[speakCalls.length - 1].opts?.onDone?.();
    await flush();
    expect(player.getState().currentIndex).toBe(1);
    speakCalls[speakCalls.length - 1].opts?.onDone?.();
    expect(player.getState().isPlaying).toBe(false);
    expect(player.getState().currentIndex).toBe(0);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
