import {
  clampTtsRate,
  getVoiceLanguage,
  SentenceTTSPlayer,
} from '../tts/ttsService';

describe('TTS Service', () => {
  test('maps scripts and languages to native TTS locale tags', () => {
    expect(getVoiceLanguage('ja')).toBe('ja-JP');
    expect(getVoiceLanguage('zh')).toBe('zh-CN');
    expect(getVoiceLanguage('zh-Hans')).toBe('zh-CN');
    expect(getVoiceLanguage('zh-Hant')).toBe('zh-TW');
  });

  test('clamps speech rate to [0.5, 1.5]', () => {
    expect(clampTtsRate(0.1)).toBe(0.5);
    expect(clampTtsRate(1.0)).toBe(1.0);
    expect(clampTtsRate(2.5)).toBe(1.5);
    expect(clampTtsRate(Number.NaN)).toBe(0.9);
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
});
