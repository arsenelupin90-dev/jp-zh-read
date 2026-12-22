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
});
