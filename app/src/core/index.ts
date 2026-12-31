// ============================================================
// Public API barrel for app/src/core
// ============================================================

export * from './types';

// Database & Repository
export {
  SCHEMA_SQL,
  DEFAULT_DECK_IDS,
  DEFAULT_SETTINGS,
  DEFAULT_STUDY_SWIPE_CONFIG,
  DEFAULT_STUDY_TAP_CONFIG,
} from './db/schema';
export { AppRepository } from './db/repository';
export { createExpoSqliteAdapter, initializeAppDatabase } from './db/expoAdapter';

// SRS Engine (SM-2, FSRS-4.5/5, Unified Scheduler, .apkg)
export {
  DEFAULT_DECK_CONFIG,
  reviewCardSM2,
  formatInterval,
  formatIntervalFromMinutes,
} from './srs/sm2';
export {
  DEFAULT_FSRS_WEIGHTS,
  computeRetrievability,
  initialStability,
  initialDifficulty,
  nextIntervalFromStability,
  reviewCardFSRS,
} from './srs/fsrs';
export {
  getStartOfLocalDay,
  countTodayReviews,
  getStudyQueueStats,
  buildStudyQueue,
  reviewCard,
  previewIntervals,
  createEmptyCard,
  parseStepsString,
  formatStepsString,
} from './srs/scheduler';
export {
  exportDeckToApkgBytes,
  importApkgBytes,
  buildAnkiPackageJson,
  type ApkgImportResult,
} from './srs/apkg';
export {
  createExpoSqliteFileCodec,
  shareDeckAsApkg,
  pickAndImportApkg,
} from './srs/apkgDevice';

// Sync Service
export {
  validateManifest,
  validateContentPack,
  decompressPackBytes,
  resolvePackUrl,
  syncFromFeed,
  importPackFromJson,
  importPackFromGzip,
  pickAndImportLocalPack,
} from './sync/syncService';

// Book Sync Service
export {
  normalizeBookServerUrl,
  resolveBookAssetUrl,
  validateBooksManifest,
  validateBookPack,
  importBookPackFromBytes,
  pickAndImportLocalBook,
  fetchBooksManifest,
  downloadAndImportBookFromServer,
} from './sync/bookSyncService';

// Hybrid Sentence Analysis
export {
  GEMINI_MODEL_OPTIONS,
  discoverAvailableGeminiModels,
  clearGeminiModelCache,
  makeSentenceAnalysisKey,
  buildOfflineSentenceAnalysis,
  analyzeSentenceWithGemini,
  isGeminiQuotaError,
  resolveGeminiKeyList,
  analyzeSentenceWithKeyRotation,
  analyzeArticleBatchWithAi,
  type GeminiAnalyzeParams,
  type GeminiKeyRotationParams,
  type GeminiKeyRotationResult,
  type BatchAiSentenceInput,
  type BatchAiStatus,
  type BatchAiProgress,
  type BatchAiRepository,
  type BatchAiAnalyzeParams,
} from './analysis/sentenceAnalysisService';
export { buildTitleSentence } from './analysis/titleTokenizer';
export {
  isTokenHighlighted,
  findAdjacentInteractiveToken,
  type SelectedTokenPos,
} from './analysis/tokenNavigation';

// TTS Service
export {
  getVoiceLanguage,
  clampTtsRate,
  resolveBestVoiceLanguage,
  warmUpTts,
  speakWord,
  stopSpeech,
  SentenceTTSPlayer,
  ttsService,
} from './tts/ttsService';
export {
  hasNativeTtsPlayer,
  nativeStartPlayback,
  nativePausePlayback,
  nativeStopPlayback,
  nativeJumpTo,
  nativeSetRate,
  nativeSetRepeatAll,
  nativeRefreshNotification,
  subscribeNativeTtsState,
  startBackgroundTts,
  updateBackgroundTts,
  stopBackgroundTts,
  subscribeBackgroundTtsStop,
  ensureTtsNotificationPermission,
  type NativeTtsStateEvent,
} from './tts/backgroundTts';
