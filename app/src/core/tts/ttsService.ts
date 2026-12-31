import {
  Language,
  ScriptType,
  TTSLanguageTag,
  TTSPlayerOptions,
  TTSPlayerState,
} from '../types';
import {
  ensureTtsNotificationPermission,
  hasNativeTtsPlayer,
  nativeJumpTo,
  nativePausePlayback,
  nativeRefreshNotification,
  nativeSetRate,
  nativeSetRepeatAll,
  nativeStartPlayback,
  nativeStopPlayback,
  startBackgroundTts,
  stopBackgroundTts,
  subscribeBackgroundTtsStop,
  subscribeNativeTtsState,
  updateBackgroundTts,
} from './backgroundTts';

type VoiceLike = {
  language?: string;
  identifier?: string;
};

type SpeechModuleLike = {
  speak: (
    text: string,
    options?: {
      language?: string;
      rate?: number;
      pitch?: number;
      onStart?: () => void;
      onDone?: () => void;
      onStopped?: () => void;
      onError?: (error: unknown) => void;
    }
  ) => void;
  stop: () => Promise<void> | void;
  isSpeakingAsync?: () => Promise<boolean>;
  getAvailableVoicesAsync?: () => Promise<VoiceLike[]>;
};

const COLD_START_WATCHDOG_MS = 1200;
const STOP_SETTLE_MS = 35;

let cachedSpeech: SpeechModuleLike | null | undefined;
let cachedVoices: VoiceLike[] = [];
let warmUpPromise: Promise<void> | null = null;
let hasSpokenOnce = false;

function unrefTimer(
  timer: ReturnType<typeof setTimeout>
): ReturnType<typeof setTimeout> {
  (timer as { unref?: () => void }).unref?.();
  return timer;
}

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
  return Math.max(0.5, Math.min(2.0, Math.round(rate * 100) / 100));
}

function normalizeTag(tag: string): string {
  return tag.trim().replace(/_/g, '-');
}

export async function warmUpTts(): Promise<void> {
  const speech = getSpeech();
  if (!speech || typeof speech.getAvailableVoicesAsync !== 'function') return;
  if (warmUpPromise) return warmUpPromise;

  warmUpPromise = (async () => {
    try {
      const voices = await speech.getAvailableVoicesAsync!();
      if (Array.isArray(voices) && voices.length > 0) {
        cachedVoices = voices;
      }
    } catch {
      // Ignore cold-start voice discovery errors
    } finally {
      warmUpPromise = null;
    }
  })();

  return warmUpPromise;
}

export function resolveBestVoiceLanguage(
  requestedTag: TTSLanguageTag,
  availableVoices: Array<{ language?: string }>
): string {
  if (!Array.isArray(availableVoices) || availableVoices.length === 0) {
    return requestedTag;
  }

  const reqNorm = normalizeTag(requestedTag);
  const reqLower = reqNorm.toLowerCase();
  const reqBase = reqLower.split('-')[0];

  const normalizedVoices: string[] = [];
  for (const voice of availableVoices) {
    if (typeof voice?.language === 'string' && voice.language.trim().length > 0) {
      normalizedVoices.push(normalizeTag(voice.language));
    }
  }
  if (normalizedVoices.length === 0) return requestedTag;

  // 1. Exact tag match (case-insensitive, '_' normalized to '-')
  const exact = normalizedVoices.find((v) => v.toLowerCase() === reqLower);
  if (exact) return requestedTag;

  // 2. Same base language fallback (e.g. zh-TW -> zh-CN -> zh, ja-JP -> ja)
  if (reqLower === 'zh-tw') {
    const zhCn = normalizedVoices.find((v) => v.toLowerCase() === 'zh-cn');
    if (zhCn) return zhCn;
  } else if (reqLower === 'zh-cn') {
    const zhTw = normalizedVoices.find((v) => v.toLowerCase() === 'zh-tw');
    if (zhTw) return zhTw;
  }

  const regionalFallback = normalizedVoices.find((v) =>
    v.toLowerCase().startsWith(`${reqBase}-`)
  );
  if (regionalFallback) return regionalFallback;

  const baseFallback = normalizedVoices.find(
    (v) => v.toLowerCase() === reqBase
  );
  if (baseFallback) return baseFallback;

  return requestedTag;
}

export function getVoiceLanguage(
  scriptOrLang: ScriptType | Language
): TTSLanguageTag {
  switch (scriptOrLang) {
    case 'ja':
      return 'ja-JP';
    case 'zh-Hant':
      return 'zh-TW';
    case 'de':
      return 'de-DE';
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
    if (typeof speech.isSpeakingAsync === 'function') {
      const speaking = await speech.isSpeakingAsync();
      if (!speaking) return;
      await speech.stop();
      await new Promise<void>((resolve) => {
        unrefTimer(setTimeout(resolve, STOP_SETTLE_MS));
      });
      return;
    }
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
  if (cachedVoices.length === 0) {
    await warmUpTts();
  }
  const requestedTag = getVoiceLanguage(scriptOrLang);
  const language = resolveBestVoiceLanguage(requestedTag, cachedVoices);
  const clampedRate = clampTtsRate(rate);

  return new Promise<void>((resolve) => {
    let settled = false;
    let started = false;
    let retried = false;
    let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;

    const clearWatchdog = () => {
      if (watchdogTimer !== null) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
    };

    const clearAllTimers = () => {
      clearWatchdog();
      if (safetyTimer !== null) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      clearAllTimers();
      resolve();
    };

    const attemptSpeak = (lang: string) => {
      if (settled) return;
      try {
        speech.speak(cleaned, {
          language: lang,
          rate: clampedRate,
          pitch: 1.0,
          onStart: () => {
            if (settled) return;
            started = true;
            hasSpokenOnce = true;
            clearWatchdog();
          },
          onDone: finish,
          onStopped: finish,
          onError: finish,
        });
      } catch {
        finish();
      }
    };

    const safetyTimeoutMs = Math.max(8000, cleaned.length * 450);
    safetyTimer = unrefTimer(setTimeout(finish, safetyTimeoutMs));

    if (!hasSpokenOnce) {
      watchdogTimer = unrefTimer(
        setTimeout(() => {
          if (settled || started || retried) return;
          retried = true;
          void warmUpTts().then(() => {
            if (settled || started) return;
            const retryLanguage = resolveBestVoiceLanguage(
              requestedTag,
              cachedVoices
            );
            attemptSpeak(retryLanguage);
          });
        }, COLD_START_WATCHDOG_MS)
      );
    }

    attemptSpeak(language);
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
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private stopSub: (() => void) | null = null;
  private nativeStateSub: (() => void) | null = null;
  private usingNativePlayer: boolean = false;
  private repeatAll: boolean = false;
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
    this.repeatAll = options.repeatAll ?? this.repeatAll;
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
      repeatAll: this.repeatAll,
    };
  }

  setRepeatAll(enabled: boolean): void {
    this.repeatAll = Boolean(enabled);
    if (this.usingNativePlayer && (this.isPlaying || this.isPaused)) {
      nativeSetRepeatAll(this.repeatAll);
    }
    this.emitState();
  }

  toggleRepeatAll(): boolean {
    this.setRepeatAll(!this.repeatAll);
    return this.repeatAll;
  }

  setRate(rate: number): void {
    this.rate = clampTtsRate(rate);
    this.emitState();
    if (this.isPlaying && !this.isPaused) {
      if (this.usingNativePlayer) {
        nativeSetRate(this.rate);
      } else {
        this.speakCurrent();
      }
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

    if (hasNativeTtsPlayer()) {
      this.nativeStateSub?.();
      this.nativeStateSub = subscribeNativeTtsState((event) => {
        if (!this.usingNativePlayer) return;
        const prevIdx = this.currentIndex;
        if (event.totalSentences > 0) {
          this.currentIndex = Math.max(
            0,
            Math.min(event.currentIndex, this.sentences.length - 1)
          );
        }
        this.isPlaying = event.isPlaying;
        this.isPaused = event.isPaused;
        this.repeatAll = event.repeatAll;

        if (event.isPlaying && this.currentIndex !== prevIdx) {
          this.options.onSentenceChange?.(this.currentIndex);
        }
        this.emitState();

        if (!event.isPlaying) {
          this.cleanupNativeSubscriptions();
          this.usingNativePlayer = false;
          if (event.reason === 'complete') {
            this.currentIndex = 0;
            this.options.onComplete?.();
          } else if (event.reason === 'error') {
            this.options.onError?.(new Error('Native TTS playback error'));
          }
        }
      });

      const resolvedLang = resolveBestVoiceLanguage(this.language, cachedVoices);
      const started = nativeStartPlayback(
        this.sentences,
        this.currentIndex,
        resolvedLang,
        this.rate,
        this.getTitle(),
        this.repeatAll
      );

      if (started) {
        this.usingNativePlayer = true;
        this.options.onSentenceChange?.(this.currentIndex);
        this.emitState();
        void ensureTtsNotificationPermission().then((granted) => {
          if (granted && this.isPlaying && this.usingNativePlayer) {
            nativeRefreshNotification();
          }
        });
        return;
      }

      this.cleanupNativeSubscriptions();
      this.usingNativePlayer = false;
    }

    this.usingNativePlayer = false;
    this.beginBackgroundTts();
    this.emitState();
    this.speakCurrent();
  }

  pause(): void {
    if (!this.isPlaying) return;
    this.sessionToken += 1;
    this.clearWatchdog();
    this.isPlaying = false;
    this.isPaused = true;
    if (this.usingNativePlayer) {
      nativePausePlayback();
      this.cleanupNativeSubscriptions();
      this.usingNativePlayer = false;
    } else {
      this.cleanupBackgroundTts();
      void stopSpeech();
    }
    this.emitState();
  }

  stop(): void {
    this.sessionToken += 1;
    this.clearWatchdog();
    this.isPlaying = false;
    this.isPaused = false;
    this.currentIndex = 0;
    if (this.usingNativePlayer) {
      nativeStopPlayback();
      this.cleanupNativeSubscriptions();
      this.usingNativePlayer = false;
    } else {
      this.cleanupBackgroundTts();
      void stopSpeech();
    }
    this.emitState();
  }

  next(): void {
    if (this.sentences.length === 0) return;
    if (this.currentIndex < this.sentences.length - 1) {
      this.currentIndex += 1;
      this.options.onSentenceChange?.(this.currentIndex);
      this.emitState();
      if (this.isPlaying && !this.isPaused) {
        if (this.usingNativePlayer) {
          nativeJumpTo(this.currentIndex, true);
        } else {
          updateBackgroundTts(this.getTitle(), this.formatSubtitle());
          this.speakCurrent();
        }
      }
    } else if (this.repeatAll) {
      this.currentIndex = 0;
      this.options.onSentenceChange?.(this.currentIndex);
      this.emitState();
      if (this.isPlaying && !this.isPaused) {
        if (this.usingNativePlayer) {
          nativeJumpTo(0, true);
        } else {
          updateBackgroundTts(this.getTitle(), this.formatSubtitle());
          this.speakCurrent();
        }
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
      if (this.usingNativePlayer) {
        nativeJumpTo(this.currentIndex, true);
      } else {
        updateBackgroundTts(this.getTitle(), this.formatSubtitle());
        this.speakCurrent();
      }
    }
  }

  jumpTo(index: number, autoPlay: boolean = this.isPlaying): void {
    if (this.sentences.length === 0) return;
    const wasPlaying = this.isPlaying;
    this.currentIndex = Math.max(
      0,
      Math.min(index, this.sentences.length - 1)
    );
    this.options.onSentenceChange?.(this.currentIndex);
    if (autoPlay) {
      if (this.usingNativePlayer && wasPlaying) {
        this.isPlaying = true;
        this.isPaused = false;
        nativeJumpTo(this.currentIndex, true);
        this.emitState();
        return;
      }
      if (!wasPlaying && hasNativeTtsPlayer()) {
        this.play(this.currentIndex);
        return;
      }
      this.isPlaying = true;
      this.isPaused = false;
      if (wasPlaying) {
        updateBackgroundTts(this.getTitle(), this.formatSubtitle());
      } else {
        this.beginBackgroundTts();
      }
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

  private getTitle(): string {
    return this.options.title?.trim() || 'Đang đọc ngoại ngữ';
  }

  private formatSubtitle(): string {
    return `Câu ${this.currentIndex + 1}/${this.sentences.length}`;
  }

  private beginBackgroundTts(): void {
    void ensureTtsNotificationPermission();
    this.stopSub?.();
    this.stopSub = subscribeBackgroundTtsStop(() => this.pause());
    startBackgroundTts(this.getTitle(), this.formatSubtitle());
  }

  private cleanupNativeSubscriptions(): void {
    this.nativeStateSub?.();
    this.nativeStateSub = null;
  }

  private cleanupBackgroundTts(): void {
    this.stopSub?.();
    this.stopSub = null;
    stopBackgroundTts();
  }

  private emitState(): void {
    this.options.onStateChange?.(this.getState());
  }

  private clearWatchdog(): void {
    if (this.watchdogTimer !== null) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private speakCurrent(): void {
    const token = ++this.sessionToken;
    this.clearWatchdog();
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
      this.cleanupBackgroundTts();
      this.emitState();
      return;
    }

    let started = false;
    let retried = false;

    const startUtterance = (isRetry: boolean) => {
      if (token !== this.sessionToken || !this.isPlaying) return;
      const language = resolveBestVoiceLanguage(this.language, cachedVoices);
      try {
        speech.speak(text, {
          language,
          rate: this.rate,
          pitch: 1.0,
          onStart: () => {
            if (token !== this.sessionToken) return;
            started = true;
            hasSpokenOnce = true;
            this.clearWatchdog();
          },
          onDone: () => {
            if (token !== this.sessionToken || !this.isPlaying) return;
            this.clearWatchdog();
            this.advance(token);
          },
          onStopped: () => {
            if (token !== this.sessionToken) return;
            this.clearWatchdog();
            // Handled by pause/stop/jump
          },
          onError: (err) => {
            if (token !== this.sessionToken) return;
            this.clearWatchdog();
            this.options.onError?.(err);
            this.isPlaying = false;
            this.isPaused = false;
            this.cleanupBackgroundTts();
            this.emitState();
          },
        });
      } catch (err) {
        this.clearWatchdog();
        this.options.onError?.(err);
        this.isPlaying = false;
        this.isPaused = false;
        this.cleanupBackgroundTts();
        this.emitState();
        return;
      }

      if (
        !isRetry &&
        !hasSpokenOnce &&
        !started &&
        token === this.sessionToken &&
        this.isPlaying
      ) {
        this.clearWatchdog();
        this.watchdogTimer = unrefTimer(
          setTimeout(() => {
            if (
              token !== this.sessionToken ||
              !this.isPlaying ||
              started ||
              retried
            ) {
              return;
            }
            retried = true;
            void warmUpTts().then(() => {
              if (token !== this.sessionToken || !this.isPlaying || started) {
                return;
              }
              startUtterance(true);
            });
          }, COLD_START_WATCHDOG_MS)
        );
      }
    };

    void (async () => {
      await stopSpeech();
      if (token !== this.sessionToken || !this.isPlaying) return;
      if (cachedVoices.length === 0) {
        await warmUpTts();
        if (token !== this.sessionToken || !this.isPlaying) return;
      }
      startUtterance(false);
    })();
  }

  private advance(token: number): void {
    if (token !== this.sessionToken || !this.isPlaying) return;
    if (this.currentIndex < this.sentences.length - 1) {
      this.currentIndex += 1;
      updateBackgroundTts(this.getTitle(), this.formatSubtitle());
      this.emitState();
      this.speakCurrent();
    } else if (this.repeatAll) {
      this.currentIndex = 0;
      updateBackgroundTts(this.getTitle(), this.formatSubtitle());
      this.emitState();
      this.speakCurrent();
    } else {
      this.isPlaying = false;
      this.isPaused = false;
      this.currentIndex = 0;
      this.cleanupBackgroundTts();
      this.emitState();
      this.options.onComplete?.();
    }
  }
}

export const ttsService = {
  getVoiceLanguage,
  clampTtsRate,
  warmUpTts,
  resolveBestVoiceLanguage,
  speakWord,
  stop: stopSpeech,
  createPlayer: () => new SentenceTTSPlayer(),
};
