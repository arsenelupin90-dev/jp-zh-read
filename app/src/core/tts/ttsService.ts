import {
  Language,
  ScriptType,
  TTSLanguageTag,
  TTSPlayerOptions,
  TTSPlayerState,
} from '../types';

type SpeechModuleLike = {
  speak: (
    text: string,
    options?: {
      language?: string;
      rate?: number;
      pitch?: number;
      onDone?: () => void;
      onStopped?: () => void;
      onError?: (error: unknown) => void;
    }
  ) => void;
  stop: () => Promise<void> | void;
};

let cachedSpeech: SpeechModuleLike | null | undefined;

function getSpeech(): SpeechModuleLike | null {
  if (cachedSpeech !== undefined) return cachedSpeech;
  try {
    // Lazy require keeps Jest Node tests independent of native React Native modules
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    cachedSpeech = require('expo-speech') as SpeechModuleLike;
  } catch {
    cachedSpeech = null;
  }
  return cachedSpeech;
}

export function clampTtsRate(rate: number): number {
  if (!Number.isFinite(rate)) return 0.9;
  return Math.max(0.5, Math.min(1.5, Math.round(rate * 100) / 100));
}

export function getVoiceLanguage(
  scriptOrLang: ScriptType | Language
): TTSLanguageTag {
  switch (scriptOrLang) {
    case 'ja':
      return 'ja-JP';
    case 'zh-Hant':
      return 'zh-TW';
    case 'zh':
    case 'zh-Hans':
    default:
      return 'zh-CN';
  }
}

export async function stopSpeech(): Promise<void> {
  const speech = getSpeech();
  if (!speech) return;
  try {
    await speech.stop();
  } catch {
    // Ignore stop errors when nothing is speaking
  }
}

export async function speakWord(
  text: string,
  scriptOrLang: ScriptType | Language,
  rate: number = 0.9
): Promise<void> {
  const cleaned = text.trim();
  if (!cleaned) return;
  const speech = getSpeech();
  if (!speech) return;

  await stopSpeech();
  const language = getVoiceLanguage(scriptOrLang);
  const clampedRate = clampTtsRate(rate);

  return new Promise<void>((resolve) => {
    speech.speak(cleaned, {
      language,
      rate: clampedRate,
      pitch: 1.0,
      onDone: () => resolve(),
      onStopped: () => resolve(),
      onError: () => resolve(),
    });
  });
}

/**
 * Sentence-by-sentence offline TTS player with play/pause/stop/next/prev
 * and active sentence index callback.
 */
export class SentenceTTSPlayer {
  private sentences: string[] = [];
  private language: TTSLanguageTag = 'ja-JP';
  private rate: number = 0.9;
  private currentIndex: number = 0;
  private isPlaying: boolean = false;
  private isPaused: boolean = false;
  private sessionToken: number = 0;
  private options: TTSPlayerOptions = {};

  configure(
    sentences: string[],
    scriptOrLang: ScriptType | Language,
    options: TTSPlayerOptions = {}
  ): void {
    this.stop();
    this.sentences = sentences.map((s) => s.trim());
    this.language = getVoiceLanguage(scriptOrLang);
    this.rate = clampTtsRate(options.rate ?? this.rate);
    this.currentIndex = Math.max(
      0,
      Math.min(options.startIndex ?? 0, Math.max(0, this.sentences.length - 1))
    );
    this.options = options;
    this.emitState();
  }

  getState(): TTSPlayerState {
    return {
      isPlaying: this.isPlaying,
      isPaused: this.isPaused,
      currentIndex: this.currentIndex,
      totalSentences: this.sentences.length,
      rate: this.rate,
    };
  }

  setRate(rate: number): void {
    this.rate = clampTtsRate(rate);
    this.emitState();
    if (this.isPlaying && !this.isPaused) {
      this.speakCurrent();
    }
  }

  play(fromIndex?: number): void {
    if (this.sentences.length === 0) return;
    if (typeof fromIndex === 'number') {
      this.currentIndex = Math.max(
        0,
        Math.min(fromIndex, this.sentences.length - 1)
      );
    }
    this.isPlaying = true;
    this.isPaused = false;
    this.emitState();
    this.speakCurrent();
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.sessionToken += 1;
    this.isPlaying = false;
    this.isPaused = true;
    void stopSpeech();
    this.emitState();
  }

  stop(): void {
    this.sessionToken += 1;
    this.isPlaying = false;
    this.isPaused = false;
    this.currentIndex = 0;
    void stopSpeech();
    this.emitState();
  }

  next(): void {
    if (this.sentences.length === 0) return;
    if (this.currentIndex < this.sentences.length - 1) {
      this.currentIndex += 1;
      this.options.onSentenceChange?.(this.currentIndex);
      this.emitState();
      if (this.isPlaying && !this.isPaused) {
        this.speakCurrent();
      }
    } else {
      this.stop();
      this.options.onComplete?.();
    }
  }

  prev(): void {
    if (this.sentences.length === 0) return;
    this.currentIndex = Math.max(0, this.currentIndex - 1);
    this.options.onSentenceChange?.(this.currentIndex);
    this.emitState();
    if (this.isPlaying && !this.isPaused) {
      this.speakCurrent();
    }
  }

  jumpTo(index: number, autoPlay: boolean = this.isPlaying): void {
    if (this.sentences.length === 0) return;
    this.currentIndex = Math.max(
      0,
      Math.min(index, this.sentences.length - 1)
    );
    this.options.onSentenceChange?.(this.currentIndex);
    if (autoPlay) {
      this.isPlaying = true;
      this.isPaused = false;
      this.emitState();
      this.speakCurrent();
    } else {
      this.emitState();
    }
  }

  /**
   * Synchronize player cursor to the sentence currently visible on screen
   * while idle/paused without stopping audio or firing onSentenceChange
   * (prevents scroll <-> TTS auto-scroll feedback loops).
   */
  syncVisibleIndex(index: number): void {
    if (this.sentences.length === 0 || this.isPlaying) return;
    const clamped = Math.max(0, Math.min(index, this.sentences.length - 1));
    if (clamped === this.currentIndex && !this.isPaused) return;
    this.currentIndex = clamped;
    this.isPaused = false;
    this.emitState();
  }

  private emitState(): void {
    this.options.onStateChange?.(this.getState());
  }

  private speakCurrent(): void {
    const token = ++this.sessionToken;
    const text = this.sentences[this.currentIndex];
    this.options.onSentenceChange?.(this.currentIndex);

    if (!text) {
      this.advance(token);
      return;
    }

    const speech = getSpeech();
    if (!speech) {
      this.isPlaying = false;
      this.isPaused = false;
      this.emitState();
      return;
    }

    void stopSpeech().then(() => {
      if (token !== this.sessionToken || !this.isPlaying) return;
      speech.speak(text, {
        language: this.language,
        rate: this.rate,
        pitch: 1.0,
        onDone: () => {
          if (token !== this.sessionToken || !this.isPlaying) return;
          this.advance(token);
        },
        onStopped: () => {
          // Handled by pause/stop/jump
        },
        onError: (err) => {
          if (token !== this.sessionToken) return;
          this.options.onError?.(err);
          this.isPlaying = false;
          this.isPaused = false;
          this.emitState();
        },
      });
    });
  }

  private advance(token: number): void {
    if (token !== this.sessionToken || !this.isPlaying) return;
    if (this.currentIndex < this.sentences.length - 1) {
      this.currentIndex += 1;
      this.emitState();
      this.speakCurrent();
    } else {
      this.isPlaying = false;
      this.isPaused = false;
      this.emitState();
      this.options.onComplete?.();
    }
  }
}

export const ttsService = {
  getVoiceLanguage,
  clampTtsRate,
  speakWord,
  stop: stopSpeech,
  createPlayer: () => new SentenceTTSPlayer(),
};
