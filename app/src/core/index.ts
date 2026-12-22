// ============================================================
// Public API barrel for app/src/core
// ============================================================

export * from './types';

// Database & Repository
export { SCHEMA_SQL, DEFAULT_DECK_IDS, DEFAULT_SETTINGS } from './db/schema';
export { AppRepository } from './db/repository';
export { InMemoryDatabaseAdapter } from './db/inMemoryAdapter';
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

// TTS Service
export {
  getVoiceLanguage,
  clampTtsRate,
  speakWord,
  stopSpeech,
  SentenceTTSPlayer,
  ttsService,
} from './tts/ttsService';
